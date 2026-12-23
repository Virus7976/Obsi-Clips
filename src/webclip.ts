// "Make this a clip": a note saved by Obsidian Web Clipper, rewritten in the shape the Obsi apps write, so it reads
// and works like an ObsiRead article. No Obsidian parts, so it can be tested on its own.
//
// Each highlight becomes, under "## Highlights":
//   > ==🟡the words== [↗](https://page#:~:text=the%20words)
//   your note and #tags, when it had them
// Marks in the page's text lose their == (the words stay where they were), so a highlight is not in the note twice.
// The words of each highlight do not change, so its stars, tags and uses stay.

import { emojiOf } from "./colours";
import { textFragmentLink } from "./links";
import { parseClips, type ParsedClip } from "./parse";
import { normalize } from "./text";

export interface ClipNoteResult {
	text: string;
	/** How many highlights are under Highlights. */
	count: number;
}

/** The page's address from the frontmatter (source or url). "" when there is none. */
export function pageUrlOf(body: string): string {
	const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(body);
	return (m && /^(?:source|url):\s*["']?(https?:\/\/[^\s"']+)/im.exec(m[1])?.[1]) || "";
}

/** One highlight as the Obsi apps write it, with its note and tags after. */
export function clipEntry(c: Pick<ParsedClip, "text" | "color" | "link" | "note" | "tags" | "blockId">, url: string): string {
	const emoji = emojiOf(c.color) || "🟡";
	const link = c.link || (url ? textFragmentLink(url, c.text) : "");
	const tags = c.tags.length ? " " + c.tags.map((t) => "#" + t).join(" ") : "";
	const head = `> ==${emoji}${c.text.replace(/\s*\n\s*/g, " ").trim()}==${link ? ` [↗](${link})` : ""}`;
	const note = c.note.trim();
	const parts = [note ? head : head + tags];
	if (note) parts.push(note + tags);
	if (c.blockId) parts.push("^" + c.blockId);
	return parts.join("\n\n");
}

const CIRCLE = "(?:🟡|🔴|🟢|🔵|🟣|🟠|🟤|⚫|⚪)?\\uFE0F?";

/** ==words== and <mark>words</mark> as plain words, with any colour circle taken off. Inline code is left alone. */
export function unmark(line: string): string {
	return line
		.split(/(`+[^`]*`+)/)
		.map((p, i) => (i % 2 ? p : p.replace(new RegExp("==" + CIRCLE + "((?:[^=\\n]|=(?!=))+?)==", "gu"), "$1").replace(/<mark\b[^>]*>([^<\n]*)<\/mark>/gi, "$1")))
		.join("");
}

/**
 * True when the clip is a block of its own (a quote or a list item that is all highlight, apart from its link, tags
 * and id), not a mark in a paragraph.
 */
function isBlock(c: ParsedClip, lines: string[]): boolean {
	const first = lines[c.line] ?? "";
	if (!/^\s*(>|- )/.test(first)) return false;
	// The quote's own lines (a list item is one line). The note under it belongs to the clip but is not the quote.
	let last = c.line;
	if (/^\s*>/.test(first)) while (last < c.endLine && /^\s*>/.test(lines[last + 1] ?? "")) last++;
	const rest = unmark(lines.slice(c.line, last + 1).join(" "))
		.replace(/^\s*(>\s?|- )/gm, " ")
		.replace(/\[↗\]\([^)]*\)|\s\^[\w-]+\s*$/g, " ")
		.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/(\s+#[\p{L}\p{N}_/-]+)+\s*$/u, " ");
	// All of the line must be the highlight: "- ==Key point== about why it matters" is a mark in a list item, and
	// taking the line out would lose "about why it matters".
	return normalize(rest) === normalize(c.text);
}

/** The note in the Obsi apps' shape. Null when it has no web highlights to move, or they are in that shape already. */
export function toClipNote(body: string): ClipNoteResult | null {
	const url = pageUrlOf(body);
	if (!url) return null;
	const eol = /\r\n/.test(body) ? "\r\n" : "\n";
	const lines = body.split(/\r?\n/);
	const clips = parseClips(body, { marks: true, minWords: 1 }).filter((c) => c.format === "web" || c.format === "obsiread");
	const web = clips.filter((c) => c.format === "web");
	// Quotes already in the apps' shape with their link: nothing to do.
	if (!web.length || web.every((c) => isBlock(c, lines) && /\[↗\]\(/.test(lines.slice(c.line, c.endLine + 1).join(" ")))) return null;
	const blocks = clips.filter((c) => c.format === "obsiread" || isBlock(c, lines));
	const inline = web.filter((c) => !blocks.includes(c));

	const entries = [...clips]
		.sort((a, b) => a.line - b.line)
		.map((c) => (c.format === "obsiread" ? lines.slice(c.line, c.endLine + 1).join("\n").trim() : clipEntry({ ...c, blockId: blocks.includes(c) ? c.blockId : "" }, url)));
	const out = [...lines];
	for (const n of new Set(inline.map((c) => c.line))) out[n] = unmark(out[n]);
	// Blocks come out, last first so line numbers stay right; the section goes where the first one was.
	let at = -1;
	for (const c of [...blocks].sort((a, b) => b.line - a.line)) {
		out.splice(c.line, c.endLine - c.line + 1);
		at = c.line;
	}
	const section = entries.join("\n\n").split("\n");
	if (at >= 0) {
		while (at < out.length && out[at].trim() === "") out.splice(at, 1);
		while (at > 0 && out[at - 1].trim() === "") out.splice(--at, 1);
		const headed = at > 0 && /^#{1,6}\s+.*highlight/i.test(out[at - 1]);
		const add = headed ? ["", ...section] : [...(at > 0 ? [""] : []), "## Highlights", "", ...section];
		if (at < out.length) add.push("");
		out.splice(at, 0, ...add);
	} else {
		// After the frontmatter, and after the title when the note starts with one.
		let i = 0;
		if (out[0]?.trim() === "---") {
			i = 1;
			while (i < out.length && out[i].trim() !== "---") i++;
			i++;
		}
		let j = i;
		while (j < out.length && out[j].trim() === "") j++;
		if (/^#\s/.test(out[j] ?? "")) i = j + 1;
		const add = ["", "## Highlights", "", ...section, ""];
		while (i < out.length && out[i].trim() === "") out.splice(i, 1);
		if (i === 0) add.shift();
		out.splice(i, 0, ...add);
	}
	return { text: out.join(eol), count: entries.length };
}
