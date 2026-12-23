// Reads the clips (highlights) out of one note. No Obsidian parts, so it can be tested on its own.
//
// Formats it knows:
// - ObsiTube / ObsiLearn:  > ==🟡text==  then  > [15:35](link)   then an optional note paragraph and #tags
// - ObsiRead:              > ==🟡text== [↗](link)                 then an optional note paragraph and #tags
// - Obsi Bible:            ### Mark 4:3 · BSB · Yellow  > text  > [Open in Obsi Bible](obsibible://…)  then a note
// - Readest:               > [!readest-highlight|yellow] [Page 3](link)  with > [!readest-note] after, or a nested > > [!note]
// - Readest (older):       - text   *page 15*   **Note:** …        under a Highlights heading
// - Any note:              > [!quote] callouts, and ==marked text== (or <mark>text</mark>) inside a paragraph
// - Web Clipper:           a note with source: https://… in its frontmatter. Its ==marks== (the highlights Web Clipper
//                          writes into the page) are clips of any length, a mark split by bold or italics is one clip,
//                          each gets a link that opens the page at its words, and the heading it is under as its place.
//                          Its > ==quotes== (Clips' Obsi-style template) read like an Obsi app's, with your note after.
// - ObsiTube movie quote:  > 🟡 text  then  > — 1:23:45 (older notes), or the [1:23:45](<obsitube://movie/…>) time line
// - Obsi notes (obsi_id, or type obsitube-… / obsiread-… / obsilearn-… in the frontmatter): a note with no
//                          highlighted words, - [2:05](link) note #tags, or in ObsiRead - note #tags
//
// The Obsi apps can add a context to a quote, written by AI: a > [!context] callout (> [!info] Context in older
// versions) or a **Context:** line, then **Linked:** and a ^hl- id. It goes in `context`, never in `note`.

import { analysisRole } from "./analysis";
import { colourOfMarkTag } from "./colours";
import { textFragmentLink } from "./links";
import { wordCount } from "./text";

export type ClipFormat = "obsi" | "obsiread" | "bible" | "readest" | "readest-old" | "quote" | "mark" | "obsi-note" | "web";

export interface ParsedClip {
	text: string;
	color: string;
	where: string;
	link: string;
	note: string;
	/** What is going on around it, written by AI in an Obsi app, with its links. "" when it has none. */
	context: string;
	tags: string[];
	/** First and last line of the clip in the note, counted from 0. */
	line: number;
	endLine: number;
	/** The block id already on the clip (the part after ^), or "". */
	blockId: string;
	format: ClipFormat;
}

export interface ParseOptions {
	/** Keep ==marked text== found inside normal paragraphs. */
	marks?: boolean;
	/** Loose ==marks== and quotes with fewer words than this are not clips. A highlight an app wrote is kept at any length. */
	minWords?: number;
	/** Keep plain > quotes with no marks. Off by default: in a saved article they are the author's quotes. */
	plainQuotes?: boolean;
}

const COLORS: Record<string, string> = {
	"🟡": "yellow",
	"🔴": "red",
	"🟢": "green",
	"🔵": "blue",
	"🟣": "purple",
	"🟠": "orange",
	"🟤": "brown",
	"⚫": "black",
	"⚪": "white",
};
const COLOR_NAMES = new Set(["yellow", "red", "green", "blue", "purple", "orange", "pink", "brown", "gray", "grey", "violet"]);
const EMOJI_RE = /(🟡|🔴|🟢|🔵|🟣|🟠|🟤|⚫|⚪|⭐)️?/u;
// The link may be in <angle brackets>, as ObsiTube writes a movie's: [1:23:45](<obsitube://movie/…?t=5025>).
const TIME_LINE = /^\[(\d{1,2}:\d{2}(?::\d{2})?)\]\((?:<([^>\n]+)>|([^)\s]+))\)((?:\s+#[\p{L}\p{N}_/-]+)*)\s*$/u;
// An older ObsiTube movie quote ends with its time and no link: "> — 1:23:45".
const DASH_TIME_LINE = /^[—–]\s*(\d{1,2}:\d{2}(?::\d{2})?)\s*$/;
// A note with no highlighted words in an Obsi note: "- [2:05](link) note #tags". The place has a number in it
// (a time, "40% in"), so a list item that starts with an ordinary link is not one.
const NOTE_ITEM = /^- \[([^\]\n]{0,20}\d[^\]\n]{0,20})\]\((?:<([^>\n]+)>|([^)\s]+))\)(.*)$/;
// A line that is only pictures: ![](pic.jpg) or ![[pic.jpg]], one or more.
const EMBED_ONLY = /^\s*(?:!\[[^\]\n]*\]\([^)\n]*\)\s*|!\[\[[^\]\n]+\]\]\s*)+$/;
/** The shapes an app writes: kept whatever their length. */
const APP_FORMATS = new Set<ClipFormat>(["obsi", "obsiread", "bible", "readest", "obsi-note", "web"]);
const BIBLE_LINE = /^\[Open in Obsi Bible\]\(([^)\s]+)\)((?:\s+#[\p{L}\p{N}_/-]+)*)\s*$/iu;
// ObsiRead's link back: [↗](link), or [Chapter 7 ↗](link) on a book quote, which names where it is.
const ARROW_LINK = /\s*\[(?:([^\]\n]*?)\s+)?↗\]\(([^)\s]*)\)/;
const BLOCK_ID = /\s\^([A-Za-z0-9-]+)\s*$/;
const TRAILING_TAGS = /((?:\s+#[\p{L}\p{N}_/-]+)+)\s*$/u;

function cleanText(s: string): string {
	return s
		.replace(/==/g, "")
		.replace(/\[(?:[^\]\n]*?\s+)?↗\]\([^)]*\)/g, "")
		.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, "$2")
		.replace(/\*{1,3}([^*]+)\*{1,3}/g, "$1")
		.replace(/\\([*_[\]])/g, "$1")
		.replace(new RegExp(EMOJI_RE.source, "gu"), "")
		.replace(/\s+/g, " ")
		.replace(/^[.,;:\s]+/, "")
		.trim();
}

function colorOf(s: string): string {
	const m = EMOJI_RE.exec(s);
	return m ? (COLORS[m[1]] ?? "") : "";
}

/** Splits trailing #tags off a line. */
function takeTags(s: string): { rest: string; tags: string[] } {
	const m = TRAILING_TAGS.exec(s);
	if (!m) return { rest: s, tags: [] };
	const tags = m[1]
		.trim()
		.split(/\s+/)
		.map((t) => t.slice(1))
		.filter((t) => !/^\d+$/.test(t));
	return { rest: s.slice(0, m.index), tags };
}

function takeBlockId(s: string): { rest: string; id: string } {
	const m = BLOCK_ID.exec(s);
	return m ? { rest: s.slice(0, m.index), id: m[1] } : { rest: s, id: "" };
}

/** A line that starts an Obsi context callout: > [!context], or > [!info] Context from older versions. */
const CONTEXT_CALLOUT = /^>\s?\[!(?:context|info\]\s*Context)\b/i;
/** A line that is part of an Obsi context written as text, or its block id. */
const CONTEXT_LINE = /^\s*(?:\*\*(?:Context|Linked):\*\*|\^hl-[a-z0-9]+\s*$)/i;

/** The words of a context: no labels, no ^hl- ids, links as their names. */
function contextWords(lines: string[]): string {
	return cleanText(
		lines
			.map((l) => l.replace(/^>\s?/, "").replace(/^\[![^\]]*\][+-]?\s*(.*)$/i, (_m, t: string) => (t.trim() && t.trim().toLowerCase() !== "context" ? t.trim().replace(/[.\s]+$/, "") + "." : "")).replace(/\*\*(Context|Linked):\*\*\s*/gi, (_m, w: string) => (w.toLowerCase() === "linked" ? "Linked: " : "")).replace(/\s?\^hl-[a-z0-9]+\s*$/i, ""))
			.join(" "),
	);
}

/**
 * A context block starting at line [at], after any blank lines: a context callout (and the ^hl- line after it) or
 * **Context:** / **Linked:** lines. Null when there is none.
 */
function contextAt(lines: string[], at: number): { lines: string[]; end: number } | null {
	let j = at;
	while (j < lines.length && lines[j].trim() === "") j++;
	if (j >= lines.length) return null;
	const got: string[] = [];
	let end = j - 1;
	if (CONTEXT_CALLOUT.test(lines[j])) {
		while (j < lines.length && /^>/.test(lines[j])) got.push(lines[j++]);
		end = j - 1;
	}
	// Text-style lines, or the ^hl- id after a callout.
	for (;;) {
		let k = end + 1;
		while (k < lines.length && lines[k].trim() === "") k++;
		if (k < lines.length && CONTEXT_LINE.test(lines[k])) {
			got.push(lines[k]);
			end = k;
		} else break;
	}
	return got.length ? { lines: got, end } : null;
}

export function parseClips(body: string, opts: ParseOptions = {}): ParsedClip[] {
	const minWords = opts.minWords ?? 3;
	const marks = opts.marks ?? true;
	const plainQuotes = opts.plainQuotes ?? false;
	const lines = body.split(/\r?\n/);
	const out: ParsedClip[] = [];
	let i = 0;
	// A web page saved with a link back (Web Clipper writes source: https://…): its marked quotes are highlights,
	// and the paragraph after one is your note on it, as in the Obsi apps.
	let webPage = false;
	/** The page's address, for links that open it at a clip's words. */
	let pageUrl = "";
	// A note an Obsi app wrote (obsi_id, or type obsitube-… / obsiread-… / obsilearn-…), and whether ObsiRead wrote it.
	let obsiNote = false;
	let obsiRead = false;
	if (lines[0]?.trim() === "---") {
		i = 1;
		while (i < lines.length && lines[i].trim() !== "---") {
			const src = /^(?:source|url):\s*["']?(https?:\/\/[^\s"']+)/i.exec(lines[i]);
			if (src) {
				webPage = true;
				pageUrl = pageUrl || src[1];
			}
			const t = /^type:\s*["']?(obsitube|obsiread|obsilearn)-/i.exec(lines[i]);
			if (t || /^obsi_id:\s*\S/i.test(lines[i])) obsiNote = true;
			if (t?.[1].toLowerCase() === "obsiread" || /^app:\s*["']?obsiread\b/i.test(lines[i])) obsiRead = true;
			i++;
		}
		if (i >= lines.length) {
			// No closing ---: the first line was a rule, not frontmatter.
			i = 0;
			webPage = obsiNote = obsiRead = false;
			pageUrl = "";
		} else {
			// An analysis an Obsi app wrote with AI quotes the source: those quotes are not your clips.
			if (analysisRole(lines.slice(1, i).join("\n"))) return [];
			i++;
		}
	}

	const push = (c: ParsedClip): boolean => {
		c.text = cleanText(c.text);
		c.note = c.note.replace(/\s+\n/g, "\n").trim();
		const looksLikeTable = /^\|/.test(c.text) || (c.text.match(/ \| /g) ?? []).length > 1;
		// A highlight an app wrote (its own shape, or its ^hl- id) is kept at any length. The shortest-clip setting is
		// for loose marks and quotes, where two marked words are seldom a highlight.
		const fromApp = APP_FORMATS.has(c.format) || /^hl-/.test(c.blockId);
		if (wordCount(c.text) < (fromApp ? 1 : minWords) || looksLikeTable) return false;
		out.push(c);
		return true;
	};

	let inHighlights = false;
	let inVocab = false;
	let bible: { where: string; color: string } | null = null;
	let inFence = false;
	// A fence closes only with the same mark, at least as long, as Markdown says.
	let fence = "";

	// In an Obsi note, a list item after a blank line is the next note with no highlighted words, not more of this note.
	const nextNoteItem = (l: string, afterBlank: boolean) => afterBlank && !inVocab && ((obsiNote && NOTE_ITEM.test(l)) || (obsiRead && /^- \S/.test(l) && !/^- \*\*/.test(l)));

	// The heading a loose mark is under: in a saved web page it is the mark's place, like a chapter.
	let heading = "";
	const marksIn = (from: number, to: number) => {
		for (let n = from; n <= to; n++) {
			const raw = lines[n].replace(/^(>\s?)+/, "");
			const plainLine = withoutCode(raw);
			if (!plainLine.includes("==") && !/<mark\b/i.test(plainLine)) continue;
			type Found = { start: number; end: number; text: string; color: string };
			const found: Found[] = [];
			const re = /==(?:[^=\n]|=(?!=))+?==|<mark\b([^>]*)>([^<\n]+)<\/mark>/gi;
			for (let m = re.exec(plainLine); m; m = re.exec(plainLine)) {
				const html = m[2] !== undefined;
				const text = html ? m[2] : m[0];
				const color = (html ? colourOfMarkTag(m[1] ?? "") : "") || colorOf(text);
				const prev = found[found.length - 1];
				// Web Clipper splits a highlight that runs through bold or italics: ==a== **==b==** is one clip.
				const gap = prev ? plainLine.slice(prev.end, m.index) : "";
				if (prev && webPage && gap.length <= 6 && /^[\s*_~]*$/.test(gap) && /[*_~]/.test(gap)) {
					prev.end = m.index + m[0].length;
					prev.text = raw.slice(prev.start, prev.end).replace(/<\/?mark\b[^>]*>/gi, "");
					prev.color = prev.color || color;
				} else found.push({ start: m.index, end: m.index + m[0].length, text, color });
			}
			if (!found.length) continue;
			// A block id belongs to the whole paragraph: it sits at the end of its last line, or on a line after it.
			let last = n;
			const quoted = /^>/.test(lines[n]);
			while (last + 1 < lines.length && (quoted ? /^>\s?\S/.test(lines[last + 1]) && !/^>\s?\[!/.test(lines[last + 1]) : !startsBlock(lines[last + 1]))) last++;
			const after = lines[last + 1] ?? "";
			const tb = { id: takeBlockId(lines[last].replace(/^(>\s?)+/, "")).id || OWN_ID.exec(after)?.[1] || (!after.trim() ? OWN_ID.exec(lines[last + 2] ?? "")?.[1] ?? "" : "") };
			for (const f of found) {
				push({
					text: f.text,
					color: f.color,
					where: webPage ? heading : "",
					link: webPage && pageUrl ? textFragmentLink(pageUrl, cleanText(f.text)) : "",
					note: "",
					context: "",
					tags: [],
					line: n,
					endLine: n,
					blockId: tb.id,
					format: webPage ? "web" : "mark",
				});
			}
		}
	};

	while (i < lines.length) {
		const line = lines[i];

		const f = /^ {0,3}(`{3,}|~{3,})/.exec(line);
		if (f && (!inFence || (f[1][0] === fence[0] && f[1].length >= fence.length && line.trim() === f[1]))) {
			inFence = !inFence;
			fence = inFence ? f[1] : "";
			i++;
			continue;
		}
		if (inFence) {
			i++;
			continue;
		}

		const head = /^(#{1,6})\s+(.*)$/.exec(line);
		if (head) {
			inHighlights = /highlight/i.test(head[2]);
			heading = inHighlights ? "" : cleanText(head[2]).replace(/\s*\^[\w-]+$/, "").slice(0, 60);
			inVocab = /vocab/i.test(head[2]);
			// Obsi Bible: "### Mark 4:3 · BSB · Yellow"
			const parts = head[2].split(" · ");
			bible = parts.length >= 2 && /\d+:\d+/.test(parts[0]) ? { where: parts[0].trim(), color: COLOR_NAMES.has(parts[parts.length - 1].trim().toLowerCase()) ? parts[parts.length - 1].trim().toLowerCase() : "" } : null;
			i++;
			continue;
		}

		if (/^>/.test(line)) {
			const start = i;
			const block: string[] = [];
			while (i < lines.length && /^>/.test(lines[i])) {
				block.push(lines[i].replace(/^>\s?/, ""));
				i++;
			}
			let end = i - 1;
			const firstIdx = block.findIndex((l) => l.trim() !== "");
			const first = firstIdx >= 0 ? block[firstIdx].trim() : "";

			// A Readest note belongs to the highlight just before it.
			if (/^\[!readest-note\]/i.test(first)) {
				// Only when that highlight was kept and sits right above; a dropped one must not pass its note on.
				const last = out[out.length - 1]?.endLine >= start - 2 ? out[out.length - 1] : undefined;
				const note = block.slice(firstIdx + 1).join("\n").trim();
				if (last && note) {
					last.note = (last.note ? last.note + "\n" : "") + note;
					last.endLine = end;
				}
				continue;
			}

			const callout = /^\[!([\w-]+)(?:\|([\w-]+))?\][+-]?\s*(.*)$/.exec(first);
			let format: ClipFormat = "quote";
			let where = "";
			let link = "";
			let color = "";
			let textLines = block;
			if (callout) {
				const type = callout[1].toLowerCase();
				if (type !== "readest-highlight" && type !== "quote") {
					// Some other callout is not a clip, but ==marked== words in it are.
					if (marks) marksIn(start, end);
					continue;
				}
				format = type === "quote" ? "quote" : "readest";
				color = (callout[2] ?? "").toLowerCase();
				const wl = /^\[([^\]]+)\]\(([^)]+)\)/.exec(callout[3]);
				if (wl) {
					where = wl[1];
					link = wl[2];
				} else if (callout[3]) where = cleanText(callout[3]);
				textLines = block.slice(firstIdx + 1);
			}

			const kept: string[] = [];
			const lineTags: string[] = [];
			const noteLines: string[] = [];
			let inNote = false;
			let blockId = "";
			for (const raw of textLines) {
				if (/^>?\s?\[!(?:note|readest-note)\]/i.test(raw)) {
					inNote = true;
					continue;
				}
				if (inNote) {
					noteLines.push(raw.replace(/^>\s?/, ""));
					continue;
				}
				// A block id can sit at the end of any line of the quote, often the time line.
				const own = takeBlockId(raw);
				if (own.id) blockId = own.id;
				const l = own.rest.trim();
				const ts = TIME_LINE.exec(l);
				if (ts) {
					where = ts[1];
					link = ts[2] ?? ts[3];
					format = "obsi";
					if (ts[4]) lineTags.push(...takeTags(ts[4]).tags);
					continue;
				}
				const dt = DASH_TIME_LINE.exec(l);
				if (dt && kept.some((k) => k.trim())) {
					where = dt[1];
					format = "obsi";
					continue;
				}
				const bl = BIBLE_LINE.exec(l);
				if (bl) {
					link = bl[1];
					format = "bible";
					if (bl[2]) lineTags.push(...takeTags(bl[2]).tags);
					continue;
				}
				kept.push(own.rest);
			}
			let text = kept.join("\n");
			// A plain quote with no marks, no colour and no link back is the author's quote, not a highlight.
			if (format === "quote" && !callout && !plainQuotes && !/==|🟡|🔴|🟢|🔵|🟣|🟠/u.test(text) && !ARROW_LINK.test(text) && !blockId) continue;
			// A plain quote with only some words marked: the marked words are the clips, as in a paragraph.
			if (format === "quote" && !callout && marks && /==/.test(text) && !ARROW_LINK.test(text) && /[\p{L}\p{N}]{2,}/u.test(withoutCode(text).replace(/==(?:[^=\n]|=(?!=))+?==/g, " ").replace(/\^[\w-]+\s*$/, ""))) {
				marksIn(start, end);
				continue;
			}
			const arrow = ARROW_LINK.exec(text);
			if (arrow) {
				link = arrow[2];
				if (arrow[1]?.trim()) where = arrow[1].trim();
				format = "obsiread";
				text = text.replace(ARROW_LINK, "");
			}
			if (!color) color = colorOf(text);
			// A marked quote in a saved web page is a highlight, as an Obsi app writes it (Clips' Web Clipper template).
			if (webPage && format === "quote" && !callout && /==/.test(text)) {
				format = "web";
				if (!link && pageUrl) link = textFragmentLink(pageUrl, cleanText(takeTags(takeBlockId(text).rest).rest));
			}
			if (bible && format === "bible") {
				where = bible.where;
				color = color || bible.color;
			}
			const tb = takeBlockId(text);
			text = tb.rest;
			blockId = tb.id || blockId;
			const tt = takeTags(text);
			text = tt.rest;
			const tags = [...lineTags, ...tt.tags];

			// Obsi apps write the person's note as the paragraph(s) after the quote, then the tags.
			let note = noteLines.join("\n");
			const context: string[] = [];
			if (format === "obsi" || format === "obsiread" || format === "bible" || format === "web") {
				// Older versions put the context right under the quote, before the note.
				const early = contextAt(lines, i);
				if (early) {
					context.push(...early.lines);
					end = early.end;
					i = early.end + 1;
				}
				let j = i;
				while (j < lines.length && lines[j].trim() === "") j++;
				const para: string[] = [];
				let k = j;
				// A block id ends the clip: the note is what comes before it, and what comes after it is yours, outside the clip.
				let closed = false;
				if (j > i && j - i <= 2) {
					while (k < lines.length) {
						const l = lines[k];
						if (/^(>|#{1,6}\s|- \[\d|---\s*$|\s*```)/.test(l) || nextNoteItem(l, k === j)) break;
						const own = OWN_ID.exec(l);
						if (own) {
							blockId = blockId || own[1];
							k++;
							closed = true;
							break;
						}
						if (CONTEXT_LINE.test(l)) {
							// A context line in the note's place belongs to the context, and so does what follows it.
							const c = contextAt(lines, k);
							if (c) {
								context.push(...c.lines);
								k = c.end + 1;
								// The app's ^hl- id is in it: the clip ends with this context.
								if (c.lines.some((x) => /\^hl-[A-Za-z0-9]+\s*$/.test(x))) {
									closed = true;
									break;
								}
								continue;
							}
						}
						// Pictures under the quote are not your note.
						if (EMBED_ONLY.test(l)) {
							k++;
							continue;
						}
						if (l.trim() === "") {
							// A blank line ends the note unless more note text follows before the next clip.
							let n = k;
							while (n < lines.length && lines[n].trim() === "") n++;
							if (n >= lines.length || /^(>|#{1,6}\s|- \[\d)/.test(lines[n]) || nextNoteItem(lines[n], true)) break;
						}
						para.push(l);
						k++;
						// An id at the end of a note line ends the note there too.
						if (BLOCK_ID.test(l)) {
							closed = true;
							break;
						}
					}
				}
				if (k > j) {
					let joined = para.join("\n").trim();
					const nb = takeBlockId(joined);
					joined = nb.rest;
					blockId = blockId || nb.id;
					const nt = takeTags(joined);
					const words = nt.rest.replace(/\n{3,}/g, "\n\n").trim();
					if (words) note = (note ? note + "\n" : "") + words;
					tags.push(...nt.tags);
					end = k - 1;
					while (end > start && lines[end].trim() === "") end--;
					i = k;
				}
				// Today's apps put the context after the note.
				const late = closed ? null : contextAt(lines, i);
				if (late) {
					context.push(...late.lines);
					end = late.end;
					i = late.end + 1;
				}
			}
			// The app's ^hl- id sits in the context block, or on its own line after the note: it is this clip's id.
			if (!blockId) for (const c of context) {
				const m = /\^(hl-[A-Za-z0-9]+)\s*$/.exec(c);
				if (m) blockId = m[1];
			}
			if (!blockId && i < lines.length) {
				// An id on its own line after the quote, right after it or after one blank line.
				const at = OWN_ID.test(lines[i]) ? i : !lines[i].trim() && OWN_ID.test(lines[i + 1] ?? "") ? i + 1 : -1;
				if (at >= 0) {
					blockId = OWN_ID.exec(lines[at])?.[1] ?? "";
					end = at;
					i = at + 1;
				}
			}
			push({ text, color, where, link, note, context: contextWords(context), tags: [...new Set(tags)], line: start, endLine: end, blockId, format });
			continue;
		}

		// A note with no highlighted words in an Obsi note: "- [2:05](link) note #tags", or ObsiRead's "- note".
		if ((obsiNote || webPage) && !inVocab && /^- \S/.test(line) && !/^- \*\*/.test(line)) {
			const ni = NOTE_ITEM.exec(line);
			// In a saved web page only a timed line counts: a plain list there is the page's own.
			const timed = !!ni && (obsiNote || /^\d{1,2}:\d{2}(?::\d{2})?$/.test(ni[1]));
			if (timed || (obsiRead && !ni)) {
				const start = i;
				const cut = takeBlockId(timed && ni ? ni[4] : line.slice(2));
				let blockId = cut.id;
				const tt = takeTags(cut.rest);
				i++;
				if (!blockId && i < lines.length) {
					const at = OWN_ID.test(lines[i]) ? i : !lines[i].trim() && OWN_ID.test(lines[i + 1] ?? "") ? i + 1 : -1;
					if (at >= 0) {
						blockId = OWN_ID.exec(lines[at])?.[1] ?? "";
						i = at + 1;
					}
				}
				push({ text: tt.rest, color: "", where: timed && ni ? ni[1] : "", link: timed && ni ? (ni[2] ?? ni[3]) : "", note: "", context: "", tags: [...new Set(tt.tags)], line: start, endLine: i - 1, blockId, format: "obsi-note" });
				continue;
			}
		}

		// Older Readest export: "- quote" then "  *page 15*" then "  **Note:** …"
		if (inHighlights && /^- /.test(line) && !/^- \[\d{1,2}:\d{2}/.test(line)) {
			const start = i;
			const textLines = [line.slice(2)];
			let where = "";
			let note = "";
			let inNote = false;
			i++;
			let ownId = "";
			while (i < lines.length && /^\s{2,}\S/.test(lines[i])) {
				const cut = takeBlockId(lines[i].trim());
				if (cut.id) ownId = cut.id;
				const l = cut.rest.trim();
				const pg = /^\*page (\S+)\*$/i.exec(l);
				const nt = /^\*\*Note:\*\*\s*(.*)$/.exec(l);
				if (pg) where = "Page " + pg[1];
				else if (nt) {
					note = nt[1];
					inNote = true;
				} else if (inNote) note += "\n" + l;
				else textLines.push(l);
				i++;
			}
			const tb = takeBlockId(textLines.join("\n"));
			// Web Clipper's own {{highlights}} list in a saved page: a highlight of the page, with a link to its words.
			const web = webPage && !where;
			push({ text: tb.rest, color: colorOf(tb.rest), where, link: web && pageUrl ? textFragmentLink(pageUrl, cleanText(tb.rest)) : "", note, context: "", tags: [], line: start, endLine: i - 1, blockId: tb.id || ownId, format: web ? "web" : "readest-old" });
			continue;
		}

		if (marks) marksIn(i, i);
		i++;
	}
	return out;
}

/** A block id on a line of its own. */
const OWN_ID = /^\^([A-Za-z0-9-]+)\s*$/;

/** True when this line starts a new block, so a paragraph ends before it. */
function startsBlock(line: string): boolean {
	return !line.trim() || /^\s*(>|#{1,6}\s|[-*+]\s|\d+[.)]\s|```|~~~|\||\^[\w-]+\s*$)/.test(line);
}

/** Blanks out `code` and $math$, keeping the length, so == inside them is not a mark. */
function withoutCode(line: string): string {
	return line.replace(/(`+)[^`]*?\1|\$\$[^$]*\$\$|\$[^$\s][^$]*?\$/g, (m) => " ".repeat(m.length));
}

/** True when an app writes this note over, so a block id added by hand would be lost. */
export function isWrittenOver(body: string): boolean {
	return /changes made here are written over/i.test(body.slice(0, 1500));
}
