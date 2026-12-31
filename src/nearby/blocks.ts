// A note cut into the pieces Nearby can show: paragraphs, list items, quotes and callouts, each with its line,
// the heading it sits under, and its block id when it has one. No Obsidian parts, so it can be tested on its own.
import { plain } from "./text";

export type BlockKind = "text" | "quote" | "item" | "callout";

export interface Block {
	/** The first line of the piece, from 0. */
	line: number;
	/** The last line of the piece. */
	end: number;
	/** The heading it sits under, as plain text. Empty above the first heading. */
	heading: string;
	kind: BlockKind;
	/** The piece as written, with its Markdown. */
	md: string;
	/** The piece as plain words. */
	text: string;
	/** "^abc" at its end, without the "^". */
	blockId?: string;
}

/** Longer pieces are cut here: a whole chapter in one paragraph says little about any one idea. */
const MAX = 1600;

/** Lines from 0 where the note body starts, after its properties. */
function bodyStart(lines: string[]): number {
	if (lines[0]?.trim() !== "---") return 0;
	for (let i = 1; i < lines.length; i++) if (/^(---|\.\.\.)\s*$/.test(lines[i])) return i + 1;
	return 0;
}

export function splitBlocks(md: string): Block[] {
	const lines = md.split(/\r?\n/);
	const out: Block[] = [];
	let heading = "";
	let fence = "";
	let comment = false;
	let cur: { start: number; kind: BlockKind; rows: string[] } | null = null;

	const flush = (end: number) => {
		if (!cur) return;
		const raw = cur.rows.join("\n");
		const id = /\s\^([A-Za-z0-9-]+)\s*$/.exec(raw) ?? /^\^([A-Za-z0-9-]+)\s*$/m.exec(raw);
		let text = plain(raw);
		if (text.length > MAX) text = text.slice(0, MAX);
		// A piece with only a link, a picture or a few words says nothing to match on.
		if (text.split(" ").length >= 3) out.push({ line: cur.start, end, heading, kind: cur.kind, md: raw, text, blockId: id?.[1] });
		cur = null;
	};

	for (let i = bodyStart(lines); i < lines.length; i++) {
		const line = lines[i];
		const t = line.trim();
		if (fence) {
			if (t.startsWith(fence)) fence = "";
			continue;
		}
		const f = /^(```+|~~~+)/.exec(t);
		if (f) {
			flush(i - 1);
			fence = f[1];
			continue;
		}
		if (comment) {
			if (t.includes("%%")) comment = false;
			continue;
		}
		if (t.startsWith("%%") && !t.slice(2).includes("%%")) {
			flush(i - 1);
			comment = true;
			continue;
		}
		const h = /^(#{1,6})\s+(.*)$/.exec(t);
		if (h) {
			flush(i - 1);
			heading = plain(h[2]);
			continue;
		}
		if (!t) {
			flush(i - 1);
			continue;
		}
		// Tables and lone block ids are not pieces of their own.
		if (t.startsWith("|")) {
			flush(i - 1);
			continue;
		}
		if (/^\^[A-Za-z0-9-]+$/.test(t)) {
			if (cur) cur.rows.push(t);
			else if (out.length && out[out.length - 1].end === i - 1) out[out.length - 1].blockId = t.slice(1);
			continue;
		}
		const quote = t.startsWith(">");
		const kind: BlockKind = quote ? (/^>\s*\[![^\]]+\]/.test(t) ? "callout" : "quote") : /^([-*+]|\d+[.)])\s/.test(t) ? "item" : "text";
		if (cur) {
			const same = quote ? cur.kind === "quote" || cur.kind === "callout" : kind === "item" ? false : cur.kind === "text";
			// A new callout starts a new piece, even right under a quote: a highlight's context is not its quote.
			if (!same || kind === "callout") flush(i - 1);
		}
		if (!cur) cur = { start: i, kind, rows: [] };
		cur.rows.push(line);
	}
	flush(lines.length - 1);
	return out;
}

/** The paragraph around a line: its lines up to blank lines or headings. Below 8 words, the one before it too. */
export function paragraphAt(lines: string[], at: number): { from: number; to: number; text: string } {
	const top = bodyStart(lines);
	// In the properties: no paragraph.
	if (at < top || at >= lines.length) return { from: at, to: at, text: "" };
	const stop = (l: string | undefined, i: number) => i < top || l === undefined || !l.trim() || /^#{1,6}\s/.test(l.trim());
	let from = at;
	let to = at;
	if (!stop(lines[at], at)) {
		while (!stop(lines[from - 1], from - 1)) from--;
		while (!stop(lines[to + 1], to + 1)) to++;
	}
	let text = lines.slice(from, to + 1).join("\n");
	if (plain(text).split(" ").filter(Boolean).length < 8) {
		let p = from - 1;
		while (p >= top && !lines[p].trim()) p--;
		if (p >= top && !/^#{1,6}\s/.test(lines[p].trim())) {
			let q = p;
			while (!stop(lines[q - 1], q - 1)) q--;
			text = lines.slice(q, p + 1).join("\n") + "\n" + text;
			from = q;
		}
	}
	return { from, to, text };
}

/** The heading above a line, as plain text. */
export function headingAbove(lines: string[], at: number): string {
	for (let i = Math.min(at, lines.length - 1); i >= 0; i--) {
		const h = /^#{1,6}\s+(.*)$/.exec(lines[i].trim());
		if (h) return plain(h[1]);
	}
	return "";
}
