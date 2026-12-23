// Highlight colours and the words you gave them. No Obsidian parts, so it can be tested on its own.
//
// The Obsi apps share six colours, in this order, each with a job from their colour guide (obsi-core
// data/SharedModels.kt HighlightColors, ai/ColourCoach.kt jobs). You can give a colour your own word in an app
// ("idea" for Yellow); the app then writes a key note, "Highlight colours.md", into its vault folder
// (obsi-core obsidian/ColourKey.kt), one line a colour: "- 🟡 Yellow: Idea". Highlight lines never change for it.
// Clips reads those key notes, and words you give a colour here win over them.

export interface AppColour {
	id: string;
	name: string;
	emoji: string;
	/** The colour guide's job, like "Point". "" for a colour the apps do not use. */
	job: string;
}

export const APP_COLOURS: AppColour[] = [
	{ id: "yellow", name: "Yellow", emoji: "🟡", job: "Point" },
	{ id: "red", name: "Red", emoji: "🔴", job: "Peril" },
	{ id: "green", name: "Green", emoji: "🟢", job: "Proof" },
	{ id: "blue", name: "Blue", emoji: "🔵", job: "Precise" },
	{ id: "purple", name: "Purple", emoji: "🟣", job: "Path" },
	{ id: "orange", name: "Orange", emoji: "🟠", job: "Ponder" },
];
const BY_ID = new Map(APP_COLOURS.map((c) => [c.id, c]));
const BY_EMOJI = new Map(APP_COLOURS.map((c) => [c.emoji, c.id]));

/** Your word for each colour id, like { yellow: "Idea" }. Only words you chose: never the job or the colour's name. */
export type ColourWords = Record<string, string>;

/** The name of the key note the apps write. */
export const KEY_NOTE = "Highlight colours.md";

/** The longest word a colour can have, as in the apps. */
export const MAX_WORD = 24;

/** A word made safe for a menu and for Markdown: one line, no marks Obsidian reads, at most MAX_WORD letters (as obsi-core ColourNames.clean). */
export function cleanWord(s: string): string {
	return s
		.replace(/[\r\n\t=#|[\]^]/g, " ")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, MAX_WORD)
		.trim();
}

/** "yellow" as "Yellow"; any other colour word with its first letter big. */
export function colourName(id: string): string {
	return BY_ID.get(id)?.name ?? (id ? id[0].toUpperCase() + id.slice(1) : "");
}

/** True when this note is a colour key: its name, or a frontmatter type like "obsiread-colours". */
export function isKeyNote(path: string, type = ""): boolean {
	return path === KEY_NOTE || path.endsWith("/" + KEY_NOTE) || /^[\w-]+-colours$/i.test(type.trim());
}

/**
 * The words in a key note, by colour id. A word that is only the colour's job or name is not yours and is left
 * out, so a key note written before you named anything adds nothing. Null when the text is no key note.
 */
export function parseKeyNote(text: string): ColourWords | null {
	const out: ColourWords = {};
	let lines = 0;
	for (const raw of text.split(/\r?\n/)) {
		const m = /^\s*[-*]\s+(\S+?)\uFE0F?\s+([A-Za-z]+)\s*(?::\s*(.*))?$/u.exec(raw);
		if (!m) continue;
		const id = BY_EMOJI.get(m[1]) ?? (BY_ID.has(m[2].toLowerCase()) ? m[2].toLowerCase() : "");
		const c = BY_ID.get(id);
		if (!c || c.name.toLowerCase() !== m[2].toLowerCase()) continue;
		lines++;
		const w = cleanWord(m[3] ?? "");
		if (w && w.toLowerCase() !== c.job.toLowerCase() && w.toLowerCase() !== c.name.toLowerCase()) out[id] = w;
	}
	return lines ? out : null;
}

/**
 * The words to use: key notes first, the newest last so it wins, then words you gave here, which win over all.
 * A blank word here takes a key note's word away only when `own` says so with an empty string.
 */
export function mergeWords(keys: { at: number; words: ColourWords }[], own: ColourWords): ColourWords {
	const out: ColourWords = {};
	for (const k of [...keys].sort((a, b) => a.at - b.at)) Object.assign(out, k.words);
	for (const [id, w] of Object.entries(own)) {
		const c = cleanWord(w);
		if (c) out[id] = c;
		else delete out[id];
	}
	return out;
}

/** Your word for a colour, else its job, else "". */
export function colourWord(id: string, words: ColourWords): string {
	return words[id] || BY_ID.get(id)?.job || "";
}

/** "Yellow · Idea" when you named it, else "Yellow". With `jobs`, a colour you did not name shows its job: "Yellow · Point". */
export function colourLabel(id: string, words: ColourWords, jobs = false): string {
	const name = colourName(id);
	const w = words[id] || (jobs ? (BY_ID.get(id)?.job ?? "") : "");
	return w && w.toLowerCase() !== name.toLowerCase() ? `${name} · ${w}` : name;
}

/**
 * The colour a search word stands for: your word, then the colour's name, then its job, then its circle.
 * "idea", "red", "peril" and "🔴" all work. Null when none fits.
 */
export function findColour(q: string, words: ColourWords): string | null {
	const t = q.trim().toLowerCase().replace(/[-_]+/g, " ");
	if (!t) return null;
	for (const [id, w] of Object.entries(words)) if (w.toLowerCase() === t) return id;
	if (BY_ID.has(t) || t === "pink") return t;
	if (t === "violet") return "purple";
	for (const c of APP_COLOURS) if (c.job.toLowerCase() === t) return c.id;
	return BY_EMOJI.get(q.trim()) ?? null;
}

/** The circle for a colour id, "" for none. */
export function emojiOf(id: string): string {
	return BY_ID.get(id)?.emoji ?? "";
}

const CIRCLES = /(?:🟡|🔴|🟢|🔵|🟣|🟠|🟤|⚫|⚪)\uFE0F?/u;

/** Letters and numbers only, for finding the mark that holds a clip's words. */
function plain(s: string): string {
	return s
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim();
}

/**
 * The lines of a note with one clip given a new colour (`to`, a colour id, or "" for none). `from` and `to` are the
 * clip's first and last line; `text` is its words, to pick the right mark when a line has several.
 *
 * - `> [!readest-highlight|yellow]` gets the new colour after its bar.
 * - A `==mark==` gets the colour's circle after its opening marks, as the Obsi apps write it: `==🔴words==`.
 * - A `<mark>` becomes a ==mark== with the circle.
 * - A film quote with a circle and no marks (`> 🟡 words`) gets the new circle.
 *
 * Null when the clip has nothing to colour.
 */
export function recolourLines(lines: string[], from: number, to: number, text: string, colour: string): string[] | null {
	const emoji = emojiOf(colour);
	const want = plain(text).split(" ").slice(0, 6).join(" ");
	const out = [...lines];
	const end = Math.min(Math.max(from, to), lines.length - 1);
	for (let n = from; n <= end; n++) {
		const l = out[n];
		const callout = /^(>\s?\[!readest-highlight)(?:\|[\w-]*)?(\][+-]?)/i.exec(l);
		if (callout) {
			out[n] = callout[1] + (colour ? "|" + colour : "") + callout[2] + l.slice(callout[0].length);
			return out;
		}
	}
	// The ==mark== or <mark> that holds the clip's first words. A mark may hold a single "=" (x = y).
	type Hit = { line: number; start: number; len: number; inner: string; html: boolean };
	const hits: Hit[] = [];
	for (let n = from; n <= end; n++) {
		const l = out[n];
		const re = /==((?:[^=\n]|=(?!=))+?)==|<mark\b[^>]*>([^<\n]*)<\/mark>/gi;
		for (let m = re.exec(l); m; m = re.exec(l)) hits.push({ line: n, start: m.index, len: m[0].length, inner: m[1] ?? m[2] ?? "", html: m[2] !== undefined });
	}
	const hit = hits.find((h) => want && plain(h.inner).startsWith(want.slice(0, Math.max(8, Math.min(want.length, 30))))) ?? hits.find((h) => want && plain(h.inner) && want.startsWith(plain(h.inner).slice(0, 20)));
	if (hit) {
		const words = hit.inner.replace(new RegExp("^\\s*" + CIRCLES.source + "\\s*", "u"), "");
		const l = out[hit.line];
		out[hit.line] = l.slice(0, hit.start) + "==" + emoji + words + "==" + l.slice(hit.start + hit.len);
		return out;
	}
	// Marks, but none holds the clip's words: colouring another one would be wrong, so nothing is written.
	if (hits.length) return null;
	// A film quote: "> 🟡 words" with no marks.
	for (let n = from; n <= end; n++) {
		const m = new RegExp("^(>\\s?)" + CIRCLES.source + "\\s?", "u").exec(out[n]);
		if (m) {
			out[n] = m[1] + (emoji ? emoji + " " : "") + out[n].slice(m[0].length);
			return out;
		}
	}
	return null;
}

/**
 * A colour for a CSS colour on a `<mark>`, like `background: #ff6b6b` or `class="red"`: the app colour nearest
 * in hue. "" when there is none or it is grey.
 */
export function colourOfMarkTag(tag: string): string {
	const named = /\b(yellow|red|green|blue|purple|violet|orange|pink)\b/i.exec(tag);
	if (named) return named[1].toLowerCase() === "violet" ? "purple" : named[1].toLowerCase();
	const hex = /#([0-9a-f]{6}|[0-9a-f]{3})\b/i.exec(tag)?.[1];
	const rgb = /rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(tag);
	let r: number, g: number, b: number;
	if (hex) {
		const h = hex.length === 3 ? hex.split("").map((x) => x + x).join("") : hex;
		[r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
	} else if (rgb) [r, g, b] = [rgb[1], rgb[2], rgb[3]].map(Number);
	else return "";
	const max = Math.max(r, g, b);
	const min = Math.min(r, g, b);
	if (max - min < 30) return "";
	const d = max - min;
	let hue = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
	hue = (hue * 60 + 360) % 360;
	if (hue < 15 || hue >= 330) return hue >= 330 && hue < 345 ? "pink" : "red";
	if (hue < 37) return "orange";
	if (hue < 70) return "yellow";
	if (hue < 170) return "green";
	if (hue < 255) return "blue";
	if (hue < 300) return "purple";
	return "pink";
}
