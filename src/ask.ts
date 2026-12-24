// Ask: a question about what you read and watched, answered from the knowledge records the apps already wrote.
// 1. Local search first: BM25 over part digests, claims, quotes, about lines and highlight takes, with people and
//    titles named in the question counted extra (by name or alias).
// 2. A question like "who is X" or "which book mentions X" with a clear hit is answered with no AI at all.
// 3. Otherwise only the best few snippets (about 1,200 words at most) go to AI, which answers from them alone and
//    cites them [n]. Answers are kept, so the same question on the same records costs nothing again.
// No Obsidian parts, so it can be tested on its own.
import { entryOf, names, sourceLabel, titleOf, whereOf, type EntityHub, type KEntry, type KKind, type KRecord, type KRef } from "./knowledge";
import { hashId, keywords, normalize } from "./text";

/** Words a question uses that say nothing about what it is after. */
const ASK_STOP = new Set(["book", "books", "video", "videos", "lesson", "lessons", "item", "mention", "mentioned", "talk", "tell", "explain", "doe", "author", "wrote", "write", "written", "come", "appear", "discus", "discuss", "cover"]);

/** True when the text reads like a question: ends with "?", or starts with a question word, and has 3 words or more. */
export function looksLikeQuestion(text: string): boolean {
	const t = text.trim();
	if (/^\S+:/.test(t) || t.startsWith("#")) return false;
	const words = t.split(/\s+/).filter(Boolean);
	if (words.length < 3) return false;
	if (t.endsWith("?")) return true;
	return /^(who|whom|whose|what|when|where|why|how|which|is|are|was|were|does|do|did|can|could|should|would|will|has|have)\b/i.test(t);
}

/** One snippet search can find: a thing in a record, or a highlight's take from an analysis note. */
export interface Doc {
	ref: KRef;
	/** The words searched and sent. */
	text: string;
	/** The record's id; "" for a take from a note. */
	rec: string;
	/** Where from, in words, for the answer's sources. */
	label: string;
}

/** A highlight's take from an analysis note, for items with no record. */
export interface NoteTake {
	/** Clip id. */
	id: string;
	take: string;
	/** The clip's words, so the take has something to stand on. */
	text: string;
	label: string;
}

const SNIPPET_KINDS: KKind[] = ["summary", "part", "section", "claim", "quote", "entity", "take"];

/** Every snippet of the records, and the takes of clips whose item has no record. */
export function docsOf(records: KRecord[], takes: NoteTake[] = []): Doc[] {
	const out: Doc[] = [];
	for (const rec of records) {
		const push = (k: KKind, i: number | string) => {
			const e = entryOf(rec, { r: rec.id, k, i });
			if (!e) return;
			const text = k === "quote" && e.text ? `“${e.title}” ${e.text}` : k === "section" && e.text ? `${e.text}: ${e.title}` : e.title;
			out.push({ ref: e.ref, text, rec: rec.id, label: sourceLabel(rec, e.where) });
		};
		for (const k of SNIPPET_KINDS) {
			if (k === "summary") push(k, 0);
			else if (k === "take") for (const id of Object.keys(rec.hl)) push(k, id);
			else {
				const n = k === "part" ? rec.parts.length : k === "section" ? rec.sections.length : k === "claim" ? rec.claims.length : k === "quote" ? rec.quotes.length : rec.entities.length;
				for (let i = 0; i < n; i++) push(k, i);
			}
		}
	}
	for (const t of takes) out.push({ ref: { r: "clip:" + t.id, k: "take", i: t.id }, text: `${t.take} (on “${t.text.slice(0, 160)}”)`, rec: "", label: t.label });
	return out;
}

/** BM25 over the docs: a word rare across them counts more, and a long doc does not win by length alone. */
export class Bm25 {
	private postings = new Map<string, [number, number][]>();
	private lens: number[] = [];
	private avg = 1;

	constructor(
		readonly docs: Doc[],
		private k1 = 1.2,
		private b = 0.75,
	) {
		let total = 0;
		docs.forEach((d, n) => {
			const words = keywords(d.text);
			this.lens.push(words.length);
			total += words.length;
			const tf = new Map<string, number>();
			for (const w of words) tf.set(w, (tf.get(w) ?? 0) + 1);
			for (const [w, f] of tf) {
				let list = this.postings.get(w);
				if (!list) this.postings.set(w, (list = []));
				list.push([n, f]);
			}
		});
		this.avg = docs.length ? Math.max(1, total / docs.length) : 1;
	}

	/** Score of each doc that has any of the words, by doc number. */
	scores(words: string[]): Map<number, number> {
		const out = new Map<number, number>();
		const n = this.docs.length;
		for (const w of new Set(words)) {
			const list = this.postings.get(w);
			if (!list) continue;
			const idf = Math.log(1 + (n - list.length + 0.5) / (list.length + 0.5));
			for (const [d, f] of list) {
				const norm = f * (this.k1 + 1) / (f + this.k1 * (1 - this.b + this.b * this.lens[d] / this.avg));
				out.set(d, (out.get(d) ?? 0) + idf * norm);
			}
		}
		return out;
	}
}

/** The people and ideas a question names, by their name or an alias, longest name first. */
export function hubsIn(question: string, hubs: EntityHub[]): EntityHub[] {
	return hubs.filter((h) => names(h, question)).sort((a, b) => Math.max(...b.keys.map((k) => k.length)) - Math.max(...a.keys.map((k) => k.length)));
}

/** The items whose title the question names (4 letters or more, as whole words). */
export function titlesIn(question: string, records: KRecord[]): KRecord[] {
	const q = " " + normalize(question) + " ";
	return records.filter((r) => {
		const t = normalize(r.source.title);
		return t.length >= 4 && q.includes(" " + t + " ");
	});
}

export interface Hit {
	doc: Doc;
	score: number;
}

/**
 * The best snippets for a question. BM25 on its words, plus: a snippet of an item that names a person the question
 * names, more for one that names them itself, and most for that person's own about line; a snippet of an item
 * whose title the question names. At most `perItem` from one item, so one book does not crowd out the rest.
 */
export function retrieve(question: string, index: Bm25, hubs: EntityHub[], records: KRecord[], limit = 6, perItem = 3): Hit[] {
	const words = keywords(question).filter((w) => !ASK_STOP.has(w));
	const base = index.scores(words);
	const named = hubsIn(question, hubs);
	const titled = new Set(titlesIn(question, records).map((r) => r.id));
	const recsOf = new Map<EntityHub, Set<string>>(named.map((h) => [h, new Set(h.mentions.map((m) => m.rec.id))]));
	const aboutOf = new Set(named.flatMap((h) => h.mentions.map((m) => m.rec.id + "#" + m.i)));
	let top = 1;
	for (const v of base.values()) if (v > top) top = v;
	const scored: Hit[] = [];
	index.docs.forEach((doc, n) => {
		let s = base.get(n) ?? 0;
		if (named.length || titled.size) {
			for (const h of named) {
				if (!recsOf.get(h)?.has(doc.rec)) continue;
				s += top * 0.3;
				if (names(h, doc.text)) s += top * 0.6;
			}
			if (doc.ref.k === "entity" && aboutOf.has(doc.rec + "#" + String(doc.ref.i))) s += top * 1.5;
			if (titled.has(doc.rec)) s += top * (doc.ref.k === "summary" ? 1 : 0.4);
		}
		if (s > 0) scored.push({ doc, score: s });
	});
	scored.sort((a, b) => b.score - a.score);
	const out: Hit[] = [];
	const per = new Map<string, number>();
	for (const h of scored) {
		const k = h.doc.rec || h.doc.ref.r;
		if ((per.get(k) ?? 0) >= perItem) continue;
		per.set(k, (per.get(k) ?? 0) + 1);
		out.push(h);
		if (out.length >= limit) break;
	}
	return out;
}

/** An answer, with the snippets it stands on, numbered from 1 in order. */
export interface Answer {
	text: string;
	sources: KRef[];
	/** True when AI wrote it; false for a lookup. */
	ai: boolean;
}

const list = (xs: string[]) => (xs.length <= 1 ? xs.join("") : xs.slice(0, -1).join(", ") + " and " + xs[xs.length - 1]);

/**
 * Questions the records answer with no AI:
 * - "who wrote X", "who is the author of X": the item's author;
 * - "what is X about" for an item's title: its summary;
 * - "which book (video, lesson) mentions X", "where does X come up": every item that names X;
 * - "who is X", "what is X", "where is X" for a person, place or idea: its about line, and where it comes up.
 * Null when it is none of these, or the hit is not clear.
 */
export function lookup(question: string, hubs: EntityHub[], records: KRecord[]): Answer | null {
	const q = question.trim().replace(/[?.!]+$/, "").trim();
	const low = q.toLowerCase();
	const exactHub = (name: string) => {
		const n = normalize(name.replace(/^(the|a|an)\s+/i, ""));
		return n ? hubs.find((h) => h.keys.includes(n)) : undefined;
	};
	const exactTitle = (name: string) => {
		const n = normalize(name.replace(/^(the|a|an)\s+/i, ""));
		const all = records.filter((r) => normalize(r.source.title) === n || normalize(r.source.title.replace(/^(the|a|an)\s+/i, "")) === n);
		return all.length ? all : null;
	};
	const ref = (rec: KRecord, k: KKind, i: number | string): KRef => ({ r: rec.id, k, i });

	let m = /^who (?:wrote|made|directed|filmed|is the author of|was the author of|is behind) (.+)$/i.exec(q);
	if (m) {
		const recs = exactTitle(m[1]);
		const r = recs?.find((x) => x.source.author || x.source.channel);
		if (r) return { text: `${titleOf(r)} is by ${r.source.author || r.source.channel} [1].`, sources: [ref(r, "summary", 0)], ai: false };
	}
	m = /^what(?:'s| is| was) (.+?) about$/i.exec(q);
	if (m) {
		const r = exactTitle(m[1])?.find((x) => x.summary);
		if (r) return { text: `${r.summary} [1]`, sources: [ref(r, "summary", 0)], ai: false };
	}
	m = /^(?:which|what) (?:books?|videos?|lessons?|items?|articles?|films?|movies?|sources?)\b.*?\b(?:mentions?|about|talks? about|covers?|discuss(?:es)?|names?|features?|has|have|with) (.+)$/i.exec(q) ?? /^where (?:does|did|do|is|was|are|were) (.+?) (?:mentioned|come up|comes up|appear|appears|show up|shows up|named|discussed)$/i.exec(q);
	if (m) {
		const hub = exactHub(m[1]);
		if (hub?.mentions.length) {
			const ms = hub.mentions.slice(0, 8);
			const items = ms.map((x, n) => `${titleOf(x.rec)} [${n + 1}]`);
			const more = hub.mentions.length > ms.length ? ` and ${hub.mentions.length - ms.length} more` : "";
			return { text: `${hub.name} comes up in ${list(items)}${more}.`, sources: ms.map((x) => ref(x.rec, "entity", x.i)), ai: false };
		}
	}
	m = /^(?:who|what|where) (?:is|was|are|were) (.+)$/i.exec(q);
	if (m && !/\b(about|in|mentioned)$/.test(low)) {
		const hub = exactHub(m[1]);
		const best = hub?.mentions.find((x) => x.ent.about.length === hub.about.length && hub.about) ?? hub?.mentions.find((x) => x.ent.about);
		if (hub && best) {
			const others = hub.mentions.filter((x) => x !== best).slice(0, 5);
			const also = others.length ? ` Also in ${list(others.map((x, n) => `${titleOf(x.rec)} [${n + 2}]`))}.` : "";
			return { text: `${hub.name}: ${best.ent.about} [1]${also}`, sources: [best, ...others].map((x) => ref(x.rec, "entity", x.i)), ai: false };
		}
	}
	return null;
}

/** The most words of snippets sent with one question. */
export const ASK_WORDS = 1200;

export const ASK_SYSTEM =
	"Answer the question using only the numbered notes. Cite every fact with its note number in brackets, like [2]. " +
	"If the notes do not answer it, say so in one short sentence. Be brief: two to five sentences. Plain text, no headings.";

/** What is sent: the question and the snippets, numbered, each with where it is from. Stops at `maxWords`. */
export function askPrompt(question: string, hits: Hit[], maxWords = ASK_WORDS): { user: string; used: Hit[] } {
	const used: Hit[] = [];
	const lines: string[] = [];
	let words = 0;
	for (const h of hits) {
		const w = h.doc.text.split(/\s+/).length;
		if (used.length && words + w > maxWords) break;
		const text = w > maxWords ? h.doc.text.split(/\s+/).slice(0, maxWords).join(" ") : h.doc.text;
		used.push(h);
		words += Math.min(w, maxWords);
		lines.push(`[${used.length}] (${h.doc.label}) ${text}`);
	}
	return { user: `Question: ${question.trim()}\n\nNotes:\n${lines.join("\n")}`, used };
}

/** The [n] an answer cites that are real sources, in order of first use. */
export function citedNumbers(text: string, count: number): number[] {
	const out: number[] = [];
	const re = /\[(\d+)\]/g;
	let m: RegExpExecArray | null;
	while ((m = re.exec(text))) {
		const n = parseInt(m[1], 10);
		if (n >= 1 && n <= count && !out.includes(n)) out.push(n);
	}
	return out;
}

// ---------------------------------------------------------------------------
// Kept answers
// ---------------------------------------------------------------------------

/** A kept answer in data.json: short keys, refs only. */
export interface SavedAnswer {
	q: string;
	a: string;
	s: KRef[];
	/** When it was asked (ms). */
	t: number;
}

export const MAX_ANSWERS = 200;

/**
 * The key a kept answer is found by: the question (case, marks and punctuation aside), and the records its snippets
 * come from at the time each was last written. A record written again asks again.
 */
export function answerKey(question: string, hits: Hit[], recs: (id: string) => KRecord | undefined): string {
	const ids = [...new Set(hits.map((h) => h.doc.rec || h.doc.ref.r))].sort();
	return hashId("ask1|" + normalize(question) + "|" + ids.map((id) => id + "@" + (recs(id)?.updatedAt ?? 0)).join(","));
}

/** Keeps an answer, dropping the oldest past `max`. */
export function keepAnswer(store: Record<string, SavedAnswer>, key: string, a: SavedAnswer, max = MAX_ANSWERS): void {
	store[key] = a;
	const keys = Object.keys(store);
	if (keys.length <= max) return;
	keys.sort((x, y) => store[x].t - store[y].t);
	for (const k of keys.slice(0, keys.length - max)) delete store[k];
}

/** The questions you asked before, newest first, one per question (case and punctuation aside). */
export function recentAnswers(store: Record<string, SavedAnswer>, max = 6): SavedAnswer[] {
	const seen = new Set<string>();
	const out: SavedAnswer[] = [];
	for (const a of Object.values(store).sort((x, y) => y.t - x.t)) {
		const k = normalize(a.q);
		if (seen.has(k)) continue;
		seen.add(k);
		out.push(a);
		if (out.length >= max) break;
	}
	return out;
}

function isRef(v: unknown): v is KRef {
	const r = v as Partial<KRef> | null;
	return !!r && typeof r === "object" && typeof r.r === "string" && typeof r.k === "string" && (typeof r.i === "number" || typeof r.i === "string");
}

/** Kept answers from data.json, with anything of the wrong shape dropped. */
export function answersFrom(raw: unknown): Record<string, SavedAnswer> {
	const out: Record<string, SavedAnswer> = {};
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
	for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
		const o = v as Partial<SavedAnswer> | null;
		if (!o || typeof o.a !== "string" || typeof o.q !== "string" || typeof o.t !== "number" || !Array.isArray(o.s)) continue;
		const s = o.s.filter(isRef);
		out[k] = { q: o.q, a: o.a, s, t: o.t };
	}
	return out;
}

/** A source shown under an answer, as a ref resolves now. Null when its record or clip is gone. */
export function resolveRef(ref: KRef, rec: (id: string) => KRecord | undefined): { entry: KEntry; label: string } | null {
	const r = rec(ref.r);
	if (!r) return null;
	const e = entryOf(r, ref);
	return e ? { entry: e, label: sourceLabel(r, e.where || whereOf(r, e.at, e.part)) } : null;
}
