// The vault as pieces, and the pieces that fit a paragraph best. Shared words count (rare words count more, as in
// a search engine: BM25), a note named or linked in the paragraph comes first, and, when the small meaning model is
// on, pieces close in meaning count too. One card per note. No Obsidian parts, so it can be tested on its own.
import type { Block, BlockKind } from "./blocks";
import { sameWorkKey, type Kind } from "./media";
import { plain, surfaces, terms, words } from "./text";

export interface NoteInfo {
	path: string;
	/** The note's name, without ".md". */
	title: string;
	/** The name to show: its title property, or the file name made readable. Defaults to [title]. */
	name?: string;
	kind: Kind;
	/** The picture its properties or text name, as written. */
	picture: string;
	aliases: string[];
	tags: string[];
	/** A word kept as a note: it shows in Words, never as a card. */
	word?: boolean;
}

interface Doc {
	key: number;
	path: string;
	block: Block;
	tf: Map<string, number>;
	len: number;
}

export interface Hit {
	note: NoteInfo;
	/** The piece that fits best. Null for a note found by its name only, with no piece of its own. */
	block: Block | null;
	/** More pieces of the same note that fit, best first. */
	more: Block[];
	score: number;
	/** Why it shows: the shared words, or "You named it". */
	why: string[];
	/** Named or linked in the paragraph. */
	named: boolean;
	/** Other notes about the same film or book, merged into this one. */
	also: NoteInfo[];
}

export interface Query {
	text: string;
	/** The note you write in: never shown. */
	from?: string;
	/** Notes linked in the paragraph. */
	linked?: string[];
	limit?: number;
	/** Only these kinds. Empty or missing: all. */
	kinds?: Set<Kind>;
	/** The paragraph's meaning, when the model is on. */
	meaning?: Float32Array | null;
	/** How close in meaning a piece must be. */
	near?: number;
	/** A search: notes whose name holds the words come first. */
	search?: boolean;
}

const K1 = 1.2;
const B = 0.75;
const KIND_WEIGHT: Record<BlockKind, number> = { quote: 1.15, text: 1, item: 0.95, callout: 0.85 };

/** A name worth looking for in a paragraph: not a date, not a small common word. */
function nameKey(name: string): string {
	const n = name.replace(/\s*\((?:19|20)\d\d\)\s*$/, "").trim();
	if (n.length < 4 || /^\d{4}-\d{2}(-\d{2})?/.test(n) || /^untitled\b/i.test(n)) return "";
	const w = words(n);
	if (!w.length || !terms(n).length) return "";
	return " " + w.join(" ").toLowerCase() + " ";
}

/**
 * A one-word name like "People" or "Death" is also a common word. It counts as named only when written with its
 * capital inside a sentence, not at the start of one: "a talk with Plato", not "People say".
 */
function namedOnce(raw: string, name: string): boolean {
	const n = name.replace(/\s*\((?:19|20)\d\d\)\s*$/, "").trim();
	if (!/^\p{Lu}/u.test(n)) return false;
	const esc = n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	const re = new RegExp(`(?<![.!?:]\\s*|^\\s*|\\n\\s*)(?<![\\p{L}\\p{N}])${esc}(?![\\p{L}\\p{N}])`, "u");
	return re.test(raw);
}

export class NearIndex {
	readonly notes = new Map<string, NoteInfo>();
	private docs = new Map<number, Doc>();
	private byPath = new Map<string, number[]>();
	private post = new Map<string, Set<number>>();
	private names = new Map<string, string[]>();
	private vecs = new Map<number, Int8Array>();
	private totalLen = 0;
	private next = 1;

	get size(): number {
		return this.docs.size;
	}

	set(info: NoteInfo, blocks: Block[]): void {
		this.remove(info.path);
		this.notes.set(info.path, info);
		const keys: number[] = [];
		for (const block of blocks) {
			const t = terms(block.text);
			if (!t.length) continue;
			const tf = new Map<string, number>();
			for (const x of t) tf.set(x, (tf.get(x) ?? 0) + 1);
			const key = this.next++;
			this.docs.set(key, { key, path: info.path, block, tf, len: t.length });
			this.totalLen += t.length;
			for (const x of tf.keys()) {
				let s = this.post.get(x);
				if (!s) this.post.set(x, (s = new Set()));
				s.add(key);
			}
			keys.push(key);
		}
		this.byPath.set(info.path, keys);
		const n = [...new Set([info.title, info.name ?? info.title, ...info.aliases])].map(nameKey).filter(Boolean);
		if (n.length) this.names.set(info.path, n);
	}

	remove(path: string): void {
		for (const key of this.byPath.get(path) ?? []) {
			const d = this.docs.get(key);
			if (!d) continue;
			this.totalLen -= d.len;
			for (const x of d.tf.keys()) {
				const s = this.post.get(x);
				s?.delete(key);
				if (s && !s.size) this.post.delete(x);
			}
			this.docs.delete(key);
			this.vecs.delete(key);
		}
		this.byPath.delete(path);
		this.notes.delete(path);
		this.names.delete(path);
	}

	clear(): void {
		this.notes.clear();
		this.docs.clear();
		this.byPath.clear();
		this.post.clear();
		this.names.clear();
		this.vecs.clear();
		this.totalLen = 0;
	}

	/** Pieces with no meaning yet, for the model to fill in small steps. */
	*missingMeaning(): Generator<{ key: number; text: string }> {
		for (const d of this.docs.values()) if (!this.vecs.has(d.key)) yield { key: d.key, text: (d.block.heading ? d.block.heading + ". " : "") + d.block.text };
	}

	setMeaning(key: number, v: Int8Array): void {
		if (this.docs.has(key)) this.vecs.set(key, v);
	}

	get meaningCount(): number {
		return this.vecs.size;
	}

	clearMeaning(): void {
		this.vecs.clear();
	}

	private idf(t: string): number {
		const df = this.post.get(t)?.size ?? 0;
		const n = this.docs.size;
		return Math.log(1 + (n - df + 0.5) / (df + 0.5));
	}

	query(q: Query): Hit[] {
		const limit = q.limit ?? 6;
		const text = plain(q.text);
		const qt = terms(text);
		const shown = surfaces(text);
		const want = (path: string) => {
			if (path === q.from) return false;
			const n = this.notes.get(path);
			return !!n && !n.word && (!q.kinds?.size || q.kinds.has(n.kind));
		};

		// Named or linked in the paragraph: these come first, in the order they are written.
		const named: string[] = [];
		const padded = " " + words(text).join(" ").toLowerCase() + " ";
		const firstAt = new Map<string, number>();
		for (const [path, keys] of this.names) {
			if (!want(path)) continue;
			let at = -1;
			const note = this.notes.get(path);
			for (const k of keys) {
				const i = padded.indexOf(k);
				if (i < 0 || (at >= 0 && i >= at)) continue;
				// One word: only with its capital, inside a sentence.
				if (k.trim().split(" ").length === 1 && !(note && [note.title, ...note.aliases].some((nm) => namedOnce(text, nm)))) continue;
				at = i;
			}
			if (at >= 0) firstAt.set(path, at);
		}
		for (const p of q.linked ?? []) if (want(p) && !firstAt.has(p)) firstAt.set(p, -1);
		named.push(...[...firstAt.entries()].sort((a, b) => a[1] - b[1]).map(([p]) => p));

		// Shared words.
		const qtf = new Map<string, number>();
		for (const t of qt) qtf.set(t, Math.min(3, (qtf.get(t) ?? 0) + 1));
		const avg = this.docs.size ? this.totalLen / this.docs.size : 1;
		const lex = new Map<number, { score: number; shared: string[] }>();
		for (const [t, w] of qtf) {
			const posting = this.post.get(t);
			if (!posting) continue;
			// A word in most of the vault says nothing.
			if (posting.size > this.docs.size * 0.25 && this.docs.size > 40) continue;
			const idf = this.idf(t);
			for (const key of posting) {
				const d = this.docs.get(key);
				if (!d || !want(d.path)) continue;
				const tf = d.tf.get(t) ?? 0;
				const s = idf * ((tf * (K1 + 1)) / (tf + K1 * (1 - B + (B * d.len) / avg))) * (1 + 0.15 * (w - 1));
				const had = lex.get(key);
				if (had) {
					had.score += s;
					had.shared.push(t);
				} else lex.set(key, { score: s, shared: [t] });
			}
		}
		// Words in a note's name count once more, for every piece of it.
		const titleTerms = new Map<string, Set<string>>();
		const titleOf = (path: string) => {
			let s = titleTerms.get(path);
			if (!s) {
				const n = this.notes.get(path);
				s = new Set(terms(n ? [n.title, ...n.aliases].join(" ") : ""));
				titleTerms.set(path, s);
			}
			return s;
		};
		for (const [key, v] of lex) {
			const d = this.docs.get(key);
			if (!d) continue;
			const tt = titleOf(d.path);
			let bonus = 0;
			for (const t of qtf.keys()) if (tt.has(t)) bonus += this.idf(t) * 0.6;
			v.score = (v.score + bonus) * KIND_WEIGHT[d.block.kind];
		}
		// Search: words of the search in a note's name.
		const searchTitle = new Map<string, number>();
		if (q.search && qt.length) {
			const ql = text.toLowerCase();
			for (const n of this.notes.values()) {
				if (!want(n.path)) continue;
				const name = [n.title, ...n.aliases].join(" ").toLowerCase();
				const tt = titleOf(n.path);
				const hit = qt.filter((t) => tt.has(t)).length;
				if (name.includes(ql)) searchTitle.set(n.path, 2 + hit);
				else if (hit) searchTitle.set(n.path, hit / qt.length);
			}
		}

		// A piece must share two words to count, or one word it is about (said twice or more). One word in common
		// is chance, however rare: "houses" in a paragraph about travel does not make a film about a house fit.
		const minShared = qtf.size <= 2 ? 1 : 2;
		const counts = ([key, v]: [number, { shared: string[] }]) => {
			if (new Set(v.shared).size >= minShared) return true;
			const d = this.docs.get(key);
			return v.shared.some((t) => (d?.tf.get(t) ?? 0) >= 2);
		};
		const lexRank = [...lex.entries()]
			.filter(counts)
			.sort((a, b) => b[1].score - a[1].score)
			.slice(0, 300);

		// Close in meaning.
		const semRank: [number, number][] = [];
		if (q.meaning && this.vecs.size) {
			const near = q.near ?? 0.42;
			const m = q.meaning;
			for (const [key, v] of this.vecs) {
				const d = this.docs.get(key);
				if (!d || !want(d.path)) continue;
				let s = 0;
				for (let i = 0; i < v.length; i++) s += m[i] * v[i];
				const sim = s / 127;
				if (sim >= near) semRank.push([key, sim * KIND_WEIGHT[d.block.kind]]);
			}
			semRank.sort((a, b) => b[1] - a[1]);
			semRank.length = Math.min(semRank.length, 300);
		}

		// Both lists into one, by place (reciprocal rank): a piece high in either list is a good piece.
		const fused = new Map<number, number>();
		lexRank.forEach(([key], i) => fused.set(key, (fused.get(key) ?? 0) + 1 / (12 + i)));
		semRank.forEach(([key], i) => fused.set(key, (fused.get(key) ?? 0) + 1 / (12 + i)));
		const perNote = new Map<string, { key: number; score: number }[]>();
		for (const [key, score] of fused) {
			const d = this.docs.get(key);
			if (!d) continue;
			let l = perNote.get(d.path);
			if (!l) perNote.set(d.path, (l = []));
			l.push({ key, score });
		}

		const semOf = new Map(semRank);
		const hitFor = (path: string, isNamed: boolean): Hit | null => {
			const note = this.notes.get(path);
			if (!note) return null;
			const pieces = (perNote.get(path) ?? []).sort((a, b) => b.score - a.score);
			const top = pieces[0];
			const blocks = pieces.slice(0, 4).map((p) => this.docs.get(p.key)?.block).filter((b): b is Block => !!b);
			// Named, but no piece fits: its first piece, so the card still says what the note is.
			if (!blocks.length) {
				const first = this.byPath.get(path)?.[0];
				const b = first ? this.docs.get(first)?.block : undefined;
				if (b) blocks.push(b);
			}
			let score = top ? top.score + 0.35 * (pieces[1]?.score ?? 0) : 0;
			const st = searchTitle.get(path);
			if (st) score += st * 0.2;
			const why: string[] = [];
			if (isNamed) why.push("You named it");
			const shared = new Set<string>();
			for (const p of pieces.slice(0, 3)) for (const t of lex.get(p.key)?.shared ?? []) shared.add(t);
			const ranked = [...shared].sort((a, b) => this.idf(b) - this.idf(a)).slice(0, 3).map((t) => shown.get(t) ?? t);
			why.push(...ranked);
			if (!isNamed && !ranked.length && top && semOf.has(top.key)) why.push("close in meaning");
			return { note, block: blocks[0] ?? null, more: blocks.slice(1), score, why, named: isNamed, also: [] };
		};

		const out: Hit[] = [];
		const used = new Set<string>();
		// Two notes about one film (a tracker's and a clipping app's) are one row, with the pieces of both.
		const byWork = new Map<string, Hit>();
		const merged = (h: Hit) => {
			const key = sameWorkKey(h.note.name ?? h.note.title);
			const had = key ? byWork.get(key) : undefined;
			if (!had) {
				if (key) byWork.set(key, h);
				return false;
			}
			if (had.note.path === h.note.path || had.also.some((n) => n.path === h.note.path)) return true;
			had.also.push(h.note);
			used.add(h.note.path);
			const pieces = [had.block, ...had.more, h.block, ...h.more].filter((b): b is Block => !!b);
			const seen = new Set<string>();
			const uniq = pieces.filter((b) => !seen.has(b.text) && !!seen.add(b.text));
			had.block = uniq[0] ?? null;
			had.more = uniq.slice(1, 6);
			for (const w of h.why) if (!had.why.includes(w) && had.why.length < 4) had.why.push(w);
			if (!had.note.picture && h.note.picture) had.note = { ...had.note, picture: h.note.picture };
			return true;
		};
		// Copies of one note (v1, v2, v3) show once: the same best piece is the same card.
		const seenText = new Set<string>();
		const fresh = (h: Hit) => {
			const k = (h.block?.text ?? "").slice(0, 160);
			if (k && seenText.has(k)) return false;
			if (k) seenText.add(k);
			return true;
		};
		for (const p of named.slice(0, Math.max(1, Math.ceil(limit / 2)))) {
			const h = hitFor(p, true);
			if (h && !merged(h) && fresh(h)) {
				out.push(h);
				used.add(p);
			}
		}
		for (const p of searchTitle.keys()) if (!perNote.has(p)) perNote.set(p, []);
		const rest = [...perNote.keys()]
			.filter((p) => !used.has(p))
			.map((p) => hitFor(p, false))
			.filter((h): h is Hit => !!h && h.score > 0)
			.sort((a, b) => b.score - a.score);
		for (const h of rest) {
			if (out.length >= limit) break;
			if (!merged(h) && fresh(h)) out.push(h);
		}
		return out;
	}

	/** For tests and Settings: the keys of a text, as the index sees them. */
	static keys(text: string): string[] {
		return terms(plain(text));
	}
}
