// Where text may be put in a note. Never inside the frontmatter (a new note opens with the cursor at its very top,
// on the first "---"), and never inside a fenced code block. The same file is in Clips, Reel and Spaced Writing:
// keep them in step. No Obsidian parts, so it can be tested on its own.

export interface Spot {
	line: number;
	ch: number;
}

const FENCE = /^(?:\s*>)*\s{0,3}(`{3,}|~{3,})/;

/** The last line of the frontmatter ("---" at the top to the next "---" or "..."), or -1 when there is none. */
export function frontmatterEnd(lines: string[]): number {
	if (!lines.length || !/^---\s*$/.test(lines[0])) return -1;
	for (let i = 1; i < lines.length; i++) if (/^(---|\.\.\.)\s*$/.test(lines[i])) return i;
	return -1;
}

/**
 * Where to put text instead of on `line`, or null when `line` is fine. In the frontmatter: the end of the note. In a
 * fenced code block (its fence lines too): the end of its closing fence, or the end of the note when it never closes.
 */
export function safeSpot(lines: string[], line: number): Spot | null {
	if (!lines.length) return null;
	const last = lines.length - 1;
	const end: Spot = { line: last, ch: lines[last].length };
	const fm = frontmatterEnd(lines);
	if (fm >= 0 && line <= fm) return end;
	let open = -1;
	let mark = "";
	for (let i = fm + 1; i < lines.length; i++) {
		const m = FENCE.exec(lines[i]);
		if (open < 0) {
			if (i > line) return null;
			if (m) {
				open = i;
				mark = m[1];
			}
		} else if (m && m[1][0] === mark[0] && m[1].length >= mark.length && !lines[i].replace(FENCE, "").trim()) {
			if (line <= i) return { line: i, ch: lines[i].length };
			open = -1;
		}
	}
	return open >= 0 && line >= open ? end : null;
}
