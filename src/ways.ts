// Ways to put a clip in: small templates you can edit, and the pure helpers that fill them.
// No Obsidian imports here, so the tests can run all of it.

/** One way to put a clip in a note. */
export interface Way {
	id: string;
	name: string;
	/** What goes at the cursor. Fields: {{text}}, {{link}}, {{source}}... Sections: {{#page}}, p. {{page}}{{/page}}. */
	template: string;
	/** For footnotes: the line that goes at the end of the note. {{fn}} is its number. */
	footnote?: string;
	/** Goes into the line you are writing, not on lines of its own. */
	inline?: boolean;
}

/** The ways Clips starts with. You can edit, add, remove and reorder them in Settings. */
export const PRESET_WAYS: Way[] = [
	{ id: "callout", name: "Quote callout", template: "> [!quote] {{link}}{{#where}} · {{wherelink}}{{/where}}{{^where}}{{#original}} · {{original}}{{/original}}{{/where}}\n> {{text}}" },
	{ id: "quote", name: "Quote", template: "> {{text}}\n>\n> {{link}}{{#where}}, {{wherelink}}{{/where}}{{^where}}{{#original}} {{original}}{{/original}}{{/where}}" },
	{ id: "inline", name: "Inline quote", template: "“{{text}}” ({{link}}{{#where}}, {{where}}{{/where}})", inline: true },
	{ id: "footnote", name: "Footnote", template: "“{{text}}”[^{{fn}}]", footnote: "[^{{fn}}]: {{link}}{{#where}}, {{where}}{{/where}}{{#author}}, {{author}}{{/author}}", inline: true },
	{ id: "embed", name: "Embed", template: "{{embed}}" },
	{ id: "link", name: "Link", template: "{{blocklink}}", inline: true },
	{ id: "plain", name: "Plain text", template: "{{text}} ({{link}})" },
];

/** The default text of a link to the clip's note. */
export const DEFAULT_LINK_TEXT = "{{source}}";

/** Every field a template can use, for Settings to list. */
export const WAY_FIELDS: [string, string][] = [
	["text", "The words you picked (all of the clip if you picked none)"],
	["link", "Link to the clip's note, to the highlight when it has an id"],
	["blocklink", "Link to the highlight itself (adds an id to the note if it has none)"],
	["embed", "Embed of the whole highlight"],
	["linktext", "The link text, from \"Link text\" below"],
	["source", "Book, video or page title"],
	["author", "Author or channel"],
	["where", "Chapter, page or time, as the note writes it"],
	["wherelink", "The same, linked to the moment in the video or the page"],
	["page", "Page number only"],
	["time", "Time in the video only"],
	["url", "Web address of the original"],
	["original", "A ↗ link to the original: the page at the words, the video at the second"],
	["note", "Your note on the clip"],
	["tags", "The clip's tags, as #tags"],
	["date", "Today, as YYYY-MM-DD"],
	["fn", "The next free footnote number"],
];

/**
 * Fills a template. {{name}} is a field. {{#name}}…{{/name}} shows only when the field has a value,
 * {{^name}}…{{/name}} only when it is empty. A value with line breaks keeps the "> " at the start of its line,
 * so "> {{text}}" quotes every line of a long clip.
 */
export function fillTemplate(template: string, fields: Record<string, string>): string {
	const val = (k: string) => (fields[k.trim().toLowerCase()] ?? "").trim();
	let t = template.replace(/\r\n/g, "\n");
	// Sections, inside first, so a section may hold another.
	for (let i = 0; i < 20; i++) {
		const next = t.replace(/\{\{([#^])\s*([\w-]+)\s*\}\}((?:(?!\{\{[#^])[\s\S])*?)\{\{\/\s*\2\s*\}\}/gi, (_m, kind: string, k: string, body: string) =>
			(kind === "#") === !!val(k) ? body : "",
		);
		if (next === t) break;
		t = next;
	}
	// A section left open or closed by mistake is dropped, never shown as {{#…}}.
	t = t.replace(/\{\{\s*[#^/]\s*[\w-]+\s*\}\}/g, "");
	return t
		.split("\n")
		.map((line) => {
			const lead = /^(\s*>[>\s]*)/.exec(line)?.[1] ?? "";
			return line.replace(/\{\{\s*([\w-]+)\s*\}\}/g, (_m, k: string) => val(k).replace(/\n/g, "\n" + lead));
		})
		.join("\n");
}

/** Which fields a template uses, so Clips adds a block id only when a way needs one. */
export function usesField(w: Way, field: string): boolean {
	const re = new RegExp("\\{\\{[#^]?\\s*" + field + "\\s*\\}\\}", "i");
	return re.test(w.template) || (!!w.footnote && re.test(w.footnote));
}

/** The page number in "Page 12", "p. 12" or "pp. 12-13"; "" when there is none. */
export function pageOf(where: string): string {
	const m = /\b(?:page|pages|pg\.?|pp?\.)\s*(\d+(?:\s*[-–]\s*\d+)?)/i.exec(where) ?? /^\s*(\d+)\s*$/.exec(where);
	return m ? m[1].replace(/\s+/g, "") : "";
}

/** The time in "15:35" or "1:02:03"; "" when there is none. */
export function timeOf(where: string): string {
	return /\b(\d{1,2}:\d{2}(?::\d{2})?)\b/.exec(where)?.[1] ?? "";
}

/**
 * How text goes in at the cursor. Inline: a space on each side where a word touches it. A block: on lines of its
 * own, a blank line above it when the line before has words, and a blank line after a quote (words typed right
 * under a quote would be part of it) or before the rest of the line. Reel and Spaced Writing place their citations
 * the same way. `before` and `after` are the cursor's line either side of it, `prev` the line above. Gives the
 * text to insert and how far into it the cursor goes.
 */
export function placeText(text: string, inline: boolean, before: string, after: string, prev: string): { text: string; cursor: number } {
	if (inline) {
		const out = (before && !/\s$/.test(before) ? " " : "") + text + (after && !/^[\s.,;:!?)\]]/.test(after) ? " " : "");
		return { text: out, cursor: out.length };
	}
	const pre = before.trim() ? "\n\n" : prev.trim() ? "\n" : "";
	const quote = /^\s*>/.test(text.split("\n").pop() ?? "");
	const out = pre + text + (after.trim() || quote ? "\n\n" : "\n");
	return { text: out, cursor: out.length };
}

/** The line ending a note uses: Windows notes keep \r\n. */
export function eolOf(body: string): string {
	return /\r\n/.test(body) ? "\r\n" : "\n";
}

/** The next free footnote number in a note. Footnotes inside code do not count. */
export function nextFootnote(body: string): number {
	let max = 0;
	const text = body.replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?^ {0,3}\1[^\n]*$/gm, "").replace(/`[^`\n]*`/g, "");
	for (const m of text.matchAll(/\[\^(\d+)\]/g)) max = Math.max(max, Number(m[1]));
	return max + 1;
}

/** The note with a footnote line added at its end, after the footnotes already there. */
export function addFootnote(body: string, line: string): string {
	const eol = eolOf(body);
	const trimmed = body.replace(/\s+$/, "");
	const last = trimmed.split(/\r?\n/).pop() ?? "";
	// A footnote that runs on over several lines ends with indented lines: those count as footnotes too.
	const lastIsFootnote = /^\[\^[^\]]+\]:/.test(last) || (/^ {4}\S/.test(last) && /\n\[\^[^\]]+\]:[^\n]*(\r?\n {4}[^\n]*)*$/.test(trimmed));
	const sep = lastIsFootnote ? eol : eol + eol;
	return (trimmed ? trimmed + sep : "") + line.replace(/\r?\n/g, eol) + eol;
}

/** A note with text added at its end, above any footnotes there; the footnote line, if any, goes with them. */
export function appendText(body: string, add: string, footnote?: string): string {
	const eol = eolOf(body);
	const lines = body.replace(/\s*$/, "").split(/\r?\n/);
	// Footnotes at the end of the note stay at the end: the clip goes in above them.
	let cut = lines.length;
	while (cut > 0 && (/^\[\^[^\]]+\]:/.test(lines[cut - 1]) || /^ {4}\S/.test(lines[cut - 1]) || (lines[cut - 1].trim() === "" && cut < lines.length))) cut--;
	while (cut < lines.length && !/^\[\^[^\]]+\]:/.test(lines[cut])) cut++;
	const head = lines.slice(0, cut).join(eol).replace(/\s*$/, "");
	const notes = lines.slice(cut).join(eol);
	const text = add.replace(/\r?\n/g, eol);
	const out = (head ? head + eol + eol : "") + text + eol + (notes ? eol + notes + eol : "");
	return footnote ? addFootnote(out, footnote) : out;
}

/** A clip cut into sentences for the part picker. Short pieces join the one before. */
export function sentences(text: string): string[] {
	const t = text.replace(/\s+/g, " ").trim();
	if (!t) return [];
	// Full stops of many scripts: Latin, Chinese and Japanese, Arabic, Hindi.
	const parts = t.match(/[^.!?…。！？．｡؟।]+(?:[.!?…。！？．｡؟।]+["'”’)\]」』]*|$)\s*/g) ?? [t];
	const spaced = /\s/.test(t);
	// A piece is short by words, or by characters in a script with no spaces.
	const short = (s: string) => (spaced ? s.split(" ").length < 3 : s.length < 6);
	const out: string[] = [];
	for (const raw of parts) {
		const s = raw.trim();
		if (!s) continue;
		if (out.length && short(s)) out[out.length - 1] += (spaced ? " " : "") + s;
		else out.push(s);
	}
	// A very long piece (a transcript with few full stops) is cut into pieces of about 25 words.
	return out.flatMap((s) => {
		if (spaced) {
			const w = s.split(" ");
			if (w.length <= 40) return [s];
			const chunks: string[] = [];
			for (let i = 0; i < w.length; i += 25) chunks.push(w.slice(i, i + 25).join(" "));
			return chunks;
		}
		if (s.length <= 120) return [s];
		const chunks: string[] = [];
		for (let i = 0; i < s.length; i += 80) chunks.push(s.slice(i, i + 80));
		return chunks;
	});
}

/** Ways from saved settings, read safely: a broken entry is dropped, an empty list gets the presets. */
export function waysFrom(raw: unknown): Way[] {
	if (!Array.isArray(raw)) return PRESET_WAYS.map((w) => ({ ...w }));
	const out: Way[] = [];
	for (const r of raw as Partial<Way>[]) {
		if (!r || typeof r.template !== "string" || typeof r.name !== "string") continue;
		let id = typeof r.id === "string" && r.id ? r.id : "way-" + out.length;
		// Two ways with one id would share a number key and a "Use for Enter".
		while (out.some((w) => w.id === id)) id += "-2";
		// A preset never changed by hand gets this version's template: its link to the original came in 1.3.0.
		const template = OLD_PRESETS[id] === r.template ? (PRESET_WAYS.find((w) => w.id === id)?.template ?? r.template) : r.template;
		out.push({ id, name: r.name, template, footnote: typeof r.footnote === "string" && r.footnote ? r.footnote : undefined, inline: !!r.inline });
	}
	return out.length ? out : PRESET_WAYS.map((w) => ({ ...w }));
}

/** The preset templates before 1.3.0, by id. */
const OLD_PRESETS: Record<string, string> = {
	callout: "> [!quote] {{link}}{{#where}} · {{wherelink}}{{/where}}\n> {{text}}",
	quote: "> {{text}}\n>\n> — {{link}}{{#where}}, {{wherelink}}{{/where}}",
};

/** The ways for someone who used Clips before ways existed: their callout type and switches carry over. */
export function waysFromOld(old: { calloutType?: string; insertWhere?: boolean; insertNote?: boolean }): Way[] {
	const ways = PRESET_WAYS.map((w) => ({ ...w }));
	const type = (old.calloutType || "quote").trim() || "quote";
	const where = old.insertWhere === false ? "" : "{{#where}} · {{wherelink}}{{/where}}";
	const note = old.insertNote ? "{{#note}}\n>\n> *{{note}}*{{/note}}" : "";
	ways[0].template = `> [!${type}] {{link}}${where}\n> {{text}}${note}`;
	return ways;
}
