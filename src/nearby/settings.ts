import type { Kind } from "./media";

export interface NearbySettings {
	/** Cards shown for a paragraph. */
	cards: number;
	/** Seconds to wait after you stop typing. */
	wait: number;
	/** Folders never shown, one per line. */
	skip: string[];
	/** The kinds shown; empty for all. Set from the filter button. */
	kinds: Kind[];
	/** Show your own notes that fit. */
	notes: boolean;
	/** Show the Words list. */
	words: boolean;
	/** Notes with one of these tags (or a "word" property) are words: the name is the word, the first lines its meaning. */
	wordTag: string;
	/** Also read the word lists the Obsi apps keep in the vault. */
	obsiWords: boolean;
	/** Also words marked Known in the Obsi apps. */
	knownWords: boolean;
	/** Use the small meaning model when it is on this device. */
	meaning: boolean;
	/** How close in meaning a note must be: lower shows more. */
	near: "close" | "some" | "loose";
}

export const DEFAULTS: NearbySettings = {
	cards: 6,
	wait: 1.5,
	skip: [],
	kinds: [],
	notes: true,
	words: true,
	wordTag: "word, vocab",
	obsiWords: true,
	knownWords: false,
	meaning: true,
	near: "some",
};

/** Measured on the potion model: unrelated pieces score about 0.2, the same idea in other words 0.45 and up. */
export const NEAR_NOTE: Record<NearbySettings["near"], number> = { close: 0.5, some: 0.44, loose: 0.38 };
export const NEAR_WORD: Record<NearbySettings["near"], number> = { close: 0.36, some: 0.3, loose: 0.25 };

/** Settings as saved, with anything missing or wrong put back to its default. */
export function cleanSettings(raw: unknown): NearbySettings {
	const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof NearbySettings, unknown>>;
	const num = (v: unknown, d: number, lo: number, hi: number) => (typeof v === "number" && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
	const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
	const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
	return {
		cards: Math.round(num(r.cards, DEFAULTS.cards, 3, 12)),
		wait: num(r.wait, DEFAULTS.wait, 0.5, 5),
		skip: strs(r.skip).map((s) => s.trim().replace(/^\/+|\/+$/g, "")).filter(Boolean),
		kinds: strs(r.kinds) as Kind[],
		notes: bool(r.notes, DEFAULTS.notes),
		words: bool(r.words, DEFAULTS.words),
		wordTag: typeof r.wordTag === "string" ? r.wordTag.trim().replace(/(^|[\s,])#/g, "$1") : DEFAULTS.wordTag,
		obsiWords: bool(r.obsiWords, DEFAULTS.obsiWords),
		knownWords: bool(r.knownWords, DEFAULTS.knownWords),
		meaning: bool(r.meaning, DEFAULTS.meaning),
		near: r.near === "close" || r.near === "loose" || r.near === "some" ? r.near : DEFAULTS.near,
	};
}
