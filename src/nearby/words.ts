// Your saved words, ranked by how well they fit the paragraph you write: by their meaning, the sentence you found
// them in and where from. A word already in the paragraph is marked used. No Obsidian parts.
import { plain, stem, terms, words, words as wordsOf } from "./text";

export interface Word {
	/** Lower case, for keys. */
	id: string;
	word: string;
	meaning: string;
	/** The sentence it was found in. */
	context: string;
	/** The book, film or video it is from. */
	source: string;
	/** The note that holds it, for a word kept as a note. */
	path?: string;
}

export interface RankedWord {
	word: Word;
	score: number;
	/** Already in the paragraph, in any form. */
	used: boolean;
}

/** "carry" matches "carried", "carries": the word's own key, and the key of each word in a phrase. */
function formsOf(w: string): string[] {
	return wordsOf(w).map((x) => stem(x));
}

/** Is the word, or each word of a phrase, in the text? */
export function usedIn(word: string, textKeys: Set<string>): boolean {
	const f = formsOf(word);
	return f.length > 0 && f.every((k) => textKeys.has(k));
}

/** Below this a word is shown only when nothing better fits: one shared word in a long meaning is chance. */
const MIN_SCORE = 1;

export class WordIndex {
	private list: Word[] = [];
	private tf: Map<string, number>[] = [];
	private df = new Map<string, number>();
	private vecs: (Int8Array | null)[] = [];

	get size(): number {
		return this.list.length;
	}

	get all(): readonly Word[] {
		return this.list;
	}

	set(list: Word[]): void {
		// One per word: a word kept as a note and in the apps shows once, the one with a meaning wins.
		const by = new Map<string, Word>();
		for (const w of list) {
			const had = by.get(w.id);
			if (!had || (!had.meaning && w.meaning)) by.set(w.id, w);
		}
		this.list = [...by.values()];
		this.df.clear();
		this.tf = this.list.map((w) => {
			const m = new Map<string, number>();
			// Only the meaning: the sentence a word was found in shares common words with anything you write.
			for (const t of terms(plain(w.meaning))) m.set(t, (m.get(t) ?? 0) + 1);
			for (const t of m.keys()) this.df.set(t, (this.df.get(t) ?? 0) + 1);
			return m;
		});
		this.vecs = this.list.map(() => null);
		this.sources = this.list.map((w) => {
			const s = words(plain(w.source)).join(" ").toLowerCase();
			return terms(s).length && s.length >= 4 ? " " + s + " " : "";
		});
	}

	/** Each word's source as " the bourne identity ", to see if the paragraph names it. */
	private sources: string[] = [];

	/** Text for the meaning model: the word and what it means. */
	textFor(i: number): string {
		const w = this.list[i];
		return `${w.word}. ${w.meaning}`;
	}

	setMeaning(i: number, v: Int8Array | null): void {
		this.vecs[i] = v;
	}

	hasMeaning(i: number): boolean {
		return !!this.vecs[i];
	}

	/**
	 * The words that fit the text, best first, used ones last. With no meaning model, a word needs a shared word in
	 * its meaning or its sentence; with one, being close in meaning is enough.
	 */
	rank(text: string, meaning: Float32Array | null, limit = 12, near = 0.3): RankedWord[] {
		const p = plain(text);
		const keys = new Set(wordsOf(p).map((w) => stem(w)));
		const padded = " " + wordsOf(p).join(" ").toLowerCase() + " ";
		const qt = new Set(terms(p));
		const n = this.list.length || 1;
		const out: RankedWord[] = [];
		this.list.forEach((w, i) => {
			let lex = 0;
			const tf = this.tf[i];
			for (const t of qt) {
				const f = tf.get(t);
				if (f) lex += f * Math.log(1 + n / (this.df.get(t) ?? 1));
			}
			// A shared word counts for more in a short meaning: "self-control" in "patient self-control" is the point,
			// "control" in a long meaning about something else is not.
			lex = (lex / Math.sqrt(Math.max(4, tf.size))) * 2;
			let sem = 0;
			const v = this.vecs[i];
			if (meaning && v) {
				let s = 0;
				for (let d = 0; d < v.length; d++) s += meaning[d] * v[d];
				sem = s / 127;
			}
			// A word from the film or book you write about.
			const from = this.sources[i] && padded.includes(this.sources[i]) ? 2 : 0;
			// With the model, a word far in meaning does not count for a shared word: "body" in a frock's meaning.
			if (meaning && v && sem < near / 2) lex = 0;
			const score = (sem >= near ? (sem - near) * 10 : 0) + lex + from;
			const used = usedIn(w.word, keys);
			if (score >= MIN_SCORE || used) out.push({ word: w, score, used });
		});
		out.sort((a, b) => Number(a.used) - Number(b.used) || b.score - a.score);
		const fresh = out.filter((r) => !r.used).slice(0, limit);
		const used = out.filter((r) => r.used).slice(0, 5);
		return [...fresh, ...used];
	}
}

/** One word file from the Obsi apps (Obsi/<App>/Sync/vocabulary-<device>.json). Newest change wins, removed words go. */
export function parseObsiVocabulary(texts: string[], known: boolean): Word[] {
	const newest = new Map<string, { at: number; w: Record<string, unknown> | null }>();
	const num = (v: unknown) => (typeof v === "number" && isFinite(v) ? v : 0);
	for (const text of texts) {
		let j: unknown;
		try {
			j = JSON.parse(text);
		} catch {
			continue;
		}
		const file = j as { items?: Record<string, { at?: unknown; data?: Record<string, unknown> | null }>; gone?: Record<string, unknown> };
		for (const [id, e] of Object.entries(file.items ?? {})) {
			const w = e?.data ?? null;
			if (!w) continue;
			const key = id.toLowerCase();
			const at = num(e.at) || num(w.at) || num(w.addedAt);
			const had = newest.get(key);
			if (!had || at > had.at || (at === had.at && had.w)) newest.set(key, { at, w });
		}
		for (const [id, when] of Object.entries(file.gone ?? {})) {
			const key = id.toLowerCase();
			const at = num(when);
			const had = newest.get(key);
			if (!had || at >= had.at) newest.set(key, { at, w: null });
		}
	}
	const str = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
	const out: Word[] = [];
	for (const { w } of newest.values()) {
		if (!w || w.gone === true) continue;
		// Only words: cards and quotes are not words to use in a sentence.
		if (w.kind === "card" || w.kind === "quote") continue;
		if (!known && w.status === "mastered") continue;
		const word = str(w.word);
		if (!word || word.length > 40) continue;
		out.push({ id: word.toLowerCase(), word, meaning: str(w.meaning), context: str(w.context), source: str(w.source) });
	}
	return out;
}

/** A word kept as a note: the note's name is the word, its first lines are the meaning. */
export function wordFromNote(path: string, title: string, body: string, fm: Record<string, unknown> | undefined): Word {
	const pick = (k: string) => (typeof fm?.[k] === "string" ? (fm[k]) : "");
	const lines = body
		.replace(/^---[\s\S]*?\n---\s*\n?/, "")
		.split(/\r?\n/)
		.map((l) => l.trim())
		// Not headings, pictures or a callout's title line: "> [!abstract] The meaning you are learning".
		.filter((l) => l && l !== ">" && !l.startsWith("#") && !/^!\[/.test(l) && !/^>\s*\[!/.test(l));
	const meaning = pick("meaning") || pick("definition") || plain(lines.slice(0, 2).join(" ")).slice(0, 300);
	const word = pick("word").trim() || title;
	return { id: word.toLowerCase(), word, meaning, context: pick("context") || pick("example"), source: pick("source"), path };
}
