// Putting a clip into a note: the text to insert, block ids, and which note gets it.
import { MarkdownView, Notice, TFile, type App, type Editor, type WorkspaceLeaf } from "obsidian";
import type { Clip, Place } from "./model";
import { webLink } from "./links";
import type { Settings } from "./settings";
import { parseClips } from "./parse";
import { normalize } from "./text";
import { safeSpot } from "./safeSpot";
import { addFootnote, appendText, eolOf, fillTemplate, nextFootnote, pageOf, placeText, PRESET_WAYS, timeOf, usesField, type Way } from "./ways";
/** The link to the place in the original (the video moment, the page), when there is one. */
export function originalLink(p: Place, c: Clip): string {
	if (p.link) return p.link;
	return c.url;
}

/** The way with this id, else the default way, else the first. */
export function wayById(s: Settings, id?: string): Way {
	return s.ways.find((w) => w.id === id) ?? s.ways.find((w) => w.id === s.defaultWay) ?? s.ways[0] ?? PRESET_WAYS[0];
}

/** What a way gives: the text for the cursor, and for a footnote the line for the end of the note. */
export interface WayText {
	text: string;
	footnote: string;
	inline: boolean;
}

/** "YYYY-MM-DD" for today, in local time. */
function today(): string {
	const d = new Date();
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * The Markdown for a clip put in one way. `part` is the words picked in the part picker ("" = all of it).
 * `body` is the note it goes into, for the footnote number. A way with an embed and a picked part
 * quotes the part and links the whole highlight, since Obsidian can only embed a whole block.
 */
export async function wayText(app: App, c: Clip, way: Way, fromPath: string, s: Settings, p = c.places[0], part = "", body = ""): Promise<WayText> {
	const w = partWay(c, way, s, part);
	const id = usesField(w, "blocklink") || usesField(w, "embed") ? await ensureBlockId(app, p, c.text) : p.blockId;
	return fillWay(app, c, w, fromPath, s, p, part, body, id, false);
}

/** True when the picked words are all of the clip. */
function isWhole(c: Clip, part: string): boolean {
	return !part.trim() || part.replace(/\s+/g, " ").trim() === c.text.replace(/\s+/g, " ").trim();
}

/** An embed of a part is not possible: the part is quoted instead, with a link to the whole highlight. */
function partWay(c: Clip, way: Way, s: Settings, part: string): Way {
	if (isWhole(c, part) || !usesField(way, "embed")) return way;
	const q = s.ways.find((x) => x.id === "quote" && !usesField(x, "embed")) ?? PRESET_WAYS[1];
	// The link goes to the whole highlight, so the part can be read in its place.
	return { ...q, inline: false, template: q.template.replace(/\{\{\s*link\s*\}\}/gi, "{{blocklink}}") };
}

/**
 * The same with no file change, for drag and drop and copying many: a way that needs a block id the clip does
 * not have yet is put in as a quote instead. `body` is the text it goes into, for the footnote number.
 */
export function wayTextNow(app: App, c: Clip, way: Way, fromPath: string, s: Settings, p = c.places[0], body = ""): string {
	const t = fillWay(app, c, way, fromPath, s, p, "", body, p.blockId || null, true);
	return t.footnote ? t.text + "\n\n" + t.footnote : t.text;
}

/** Markdown link text: brackets and backslashes would end or break the link. */
function linkLabel(t: string): string {
	return t.replace(/[\\[\]]/g, (m) => "\\" + m);
}

function fillWay(app: App, c: Clip, way: Way, fromPath: string, s: Settings, p: Place, part: string, body: string, id: string | null, quiet: boolean): WayText {
	let w = way;
	const whole = isWhole(c, part);
	const f = app.vault.getFileByPath(p.path);
	const url = originalLink(p, c);
	const isUrl = !!url && /^[a-z][a-z0-9+.-]*:/i.test(url);
	const fields: Record<string, string> = {
		// A footnote mark from the clip's own note would point at nothing here.
		text: (whole ? c.text : part).replace(/\[\^[^\]\s]+\]/g, ""),
		source: c.source,
		author: c.author,
		where: p.where,
		wherelink: p.where && isUrl ? `[${linkLabel(p.where)}](${(webLink(url) ?? url).replace(/\(/g, "%28").replace(/\)/g, "%29").replace(/ /g, "%20")})` : p.where,
		page: pageOf(p.where),
		time: timeOf(p.where),
		url,
		// A ↗ to the original, a web page at the words or a video at the second: the citation's way back.
		original: isUrl && /^(https?|obsi\w*):/i.test(url) ? `[↗](${(webLink(url) ?? url).replace(/\(/g, "%28").replace(/\)/g, "%29").replace(/ /g, "%20")})` : "",
		note: p.note,
		tags: c.tags.map((t) => "#" + t).join(" "),
		date: today(),
		fn: String(nextFootnote(body)),
	};
	fields.linktext = fillTemplate(s.linkText || "{{source}}", fields).replace(/\n/g, " ").replace(/[[\]|]/g, "") || c.source;
	const link = (sub?: string) => (f ? app.fileManager.generateMarkdownLink(f, fromPath, sub, fields.linktext) : fields.linktext);
	fields.link = link(p.blockId ? "#^" + p.blockId : undefined);
	fields.blocklink = link(id ? "#^" + id : undefined);
	if (usesField(w, "embed")) {
		if (id && f) fields.embed = "!" + app.fileManager.generateMarkdownLink(f, fromPath, "#^" + id);
		else {
			if (!quiet) new Notice(p.writtenOver ? "This clip's note is written over by its app, so it is put in as a quote instead." : "The clip was not found in its note, so it is put in as a quote instead.");
			w = s.ways.find((x) => x.id === "quote" && !usesField(x, "embed")) ?? PRESET_WAYS[1];
		}
	}
	// In a line of text, every value must stay on one line, or it breaks the sentence.
	if (w.inline) for (const k of Object.keys(fields)) fields[k] = fields[k].replace(/\s*\n\s*/g, " ");
	// A footnote's own lines go on with four spaces, as Markdown needs.
	const footnote = w.footnote ? fillTemplate(w.footnote, Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v.replace(/\n/g, "\n    ")]))).trim() : "";
	return { text: fillTemplate(w.template, fields).replace(/^\n+|\s+$/g, ""), footnote, inline: !!w.inline };
}

/** One way as plain text, for copying and dragging: a footnote's line comes after a blank line. */
export async function wayString(app: App, c: Clip, way: Way, fromPath: string, s: Settings, p = c.places[0], part = "", body = ""): Promise<string> {
	const t = await wayText(app, c, way, fromPath, s, p, part, body);
	return t.footnote ? t.text + "\n\n" + t.footnote : t.text;
}

/** A short random block id that is not already in the note. */
function newBlockId(body: string): string {
	for (;;) {
		const id = "clip-" + Math.random().toString(36).slice(2, 8);
		if (!body.includes("^" + id)) return id;
	}
}

/** A line that ends a block where a block id cannot go on the same line: a fence, a table row, a list item. */
function needsOwnLine(line: string): boolean {
	const l = line.replace(/^(\s*>\s?)+/, "").trim();
	return /^(`{3,}|~{3,})/.test(l) || /^\|.*\|$/.test(l) || /^([-*+]|\d+[.)])\s/.test(l) || /^#{1,6}\s/.test(l);
}

/** True when this line starts a new block (so a paragraph ends before it). */
function startsBlock(line: string): boolean {
	return !line.trim() || /^\s*(>|#{1,6}\s|[-*+]\s|\d+[.)]\s|```|~~~|\||\^[\w-]+\s*$)/.test(line);
}

/**
 * Makes sure the clip has a block id in its note, adding one at the end of its block if needed. The clip is
 * looked for again in the note as it is now, so an edit since it was read never puts the id on the wrong line.
 * Returns null when the note is written over by an app (the id would be lost on the next save), or the clip
 * is no longer in the note.
 */
export async function ensureBlockId(app: App, p: Place, text = ""): Promise<string | null> {
	if (p.blockId) return p.blockId;
	if (p.writtenOver) return null;
	const f = app.vault.getFileByPath(p.path);
	if (!f) return null;
	let id = "";
	await app.vault.process(f, (body) => {
		const eol = eolOf(body);
		const lines = body.split(/\r?\n/);
		let start = p.line;
		let end = Math.max(p.line, p.endLine);
		let format = p.format;
		// Is the clip still where it was read? If not, find it again.
		const want = normalize(text).split(" ").slice(0, 8).join(" ");
		const here = (a: number, b: number) => a < lines.length && normalize(lines.slice(a, Math.min(b, lines.length - 1) + 1).join(" ")).includes(want);
		if (want && !here(start, end)) {
			const norm = normalize(text);
			const again = parseClips(body).find((x) => normalize(x.text) === norm);
			if (!again) return body;
			if (again.blockId) {
				id = again.blockId;
				return body;
			}
			start = again.line;
			end = again.endLine;
			format = again.format;
		}
		if (start >= lines.length) return body;
		end = Math.min(Math.max(end, start), lines.length - 1);
		// The block goes on to its last line: the rest of a quote, a paragraph, or a list item.
		if (/^>/.test(lines[start])) while (end + 1 < lines.length && /^>/.test(lines[end + 1])) end++;
		else if (format === "mark" || format === "web") while (end + 1 < lines.length && !startsBlock(lines[end + 1])) end++;
		else if (format === "readest-old") while (end + 1 < lines.length && /^\s{2,}\S/.test(lines[end + 1])) end++;
		const line = lines[end];
		const has = /\s\^([A-Za-z0-9-]+)\s*$/.exec(line);
		if (has) {
			id = has[1];
			return body;
		}
		const next = lines[end + 1] ?? "";
		const own = /^\^([A-Za-z0-9-]+)\s*$/.exec(next) ?? (!next.trim() ? /^\^([A-Za-z0-9-]+)\s*$/.exec(lines[end + 2] ?? "") : null);
		if (own && needsOwnLine(line)) {
			id = own[1];
			return body;
		}
		id = newBlockId(body);
		// After a fence, a table or a list, the id goes on a line of its own, as Obsidian asks.
		if (needsOwnLine(line)) lines.splice(end + 1, 0, "", "^" + id);
		else lines[end] = line.replace(/\s+$/, "") + " ^" + id;
		return lines.join(eol);
	});
	if (!id) return null;
	p.blockId = id;
	return id;
}

/** `at`, or the spot out of the frontmatter or code block it is in: where text may go (see safeSpot). */
export function safeCursor(editor: Editor, at: { line: number; ch: number }): { line: number; ch: number } {
	const lines: string[] = [];
	for (let i = 0; i < editor.lineCount(); i++) lines.push(editor.getLine(i));
	return safeSpot(lines, at.line) ?? at;
}

/** Where and what to insert for a way's text at the cursor, and where the cursor goes after it. */
function insertion(editor: Editor, t: WayText): { at: { line: number; ch: number }; text: string; after: { line: number; ch: number } } {
	// After a selection, never over it: the selection may be what the clip was searched by. Never in the
	// frontmatter or a code block either; moved out of one, it goes on lines of its own.
	const to = editor.getCursor("to");
	const cur = safeCursor(editor, to);
	const moved = cur !== to;
	const line = editor.getLine(cur.line);
	const p = placeText(t.text, t.inline && !moved, line.slice(0, cur.ch), line.slice(cur.ch), cur.line > 0 ? editor.getLine(cur.line - 1) : "");
	const lines = p.text.slice(0, p.cursor).split("\n");
	return { at: cur, text: p.text, after: { line: cur.line + lines.length - 1, ch: (lines.length > 1 ? 0 : cur.ch) + (lines.pop() ?? "").length } };
}

/**
 * Puts a way's text in an editor: inline at the cursor or on lines of its own, and a footnote line at the end.
 * Both go in as one change, so one undo takes both away.
 */
export function putInEditor(editor: Editor, t: WayText): void {
	const ins = insertion(editor, t);
	const body = editor.getValue();
	const keep = body.replace(/\s+$/, "").length;
	const at = editor.posToOffset(ins.at);
	if (t.footnote && at < keep) {
		const next = addFootnote(body, t.footnote);
		editor.transaction({
			changes: [
				{ from: ins.at, text: ins.text },
				{ from: editor.offsetToPos(keep), to: editor.offsetToPos(body.length), text: next.slice(keep) },
			],
			selection: { from: ins.after },
		});
	} else {
		editor.transaction({ changes: [{ from: ins.at, text: ins.text }], selection: { from: ins.after } });
		if (t.footnote) {
			const now = editor.getValue();
			const k = now.replace(/\s+$/, "").length;
			editor.transaction({ changes: [{ from: editor.offsetToPos(k), to: editor.offsetToPos(now.length), text: addFootnote(now, t.footnote).slice(k) }], selection: { from: ins.after } });
		}
	}
	editor.focus();
}

/** Puts text at the cursor on its own lines, with a blank line around it, and moves the cursor after it. */
export function insertAtCursor(editor: Editor, text: string): void {
	putInEditor(editor, { text, footnote: "", inline: false });
}

/** Adds a way's text at the end of a note's text, and its footnote line after the footnotes. */
export function appendTo(body: string, t: WayText): string {
	return appendText(body, t.text, t.footnote);
}

/** Remembers the last note you typed in, so a clip picked in the library or side bar goes there. */
export class Target {
	private leaf: WorkspaceLeaf | null = null;

	constructor(private app: App) {}

	track(leaf: WorkspaceLeaf | null) {
		if (leaf?.view instanceof MarkdownView) this.leaf = leaf;
	}

	/** The note to put clips in: the active one, else the last one used, if it is still open. */
	view(): MarkdownView | null {
		const active = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (active) return active;
		const l = this.leaf;
		if (l && l.view instanceof MarkdownView && this.app.workspace.getLeavesOfType("markdown").includes(l)) return l.view;
		return null;
	}

	/** Runs when you go back to the note, before it has the cursor. */
	onBack: () => void = () => undefined;

	/** Puts the cursor back in the note you were writing. */
	backToNote() {
		if (!this.view()) return;
		this.onBack();
		this.focus();
	}

	/** The cursor in the note you write in. */
	focus() {
		const view = this.view();
		if (!view) return;
		this.app.workspace.setActiveLeaf(view.leaf, { focus: true });
		if (view.getMode() === "source") view.editor.focus();
	}

	file(): TFile | null {
		return this.view()?.file ?? null;
	}

	/** Puts a clip into the target note at its cursor, then shows that note. Returns false with a notice if no note. */
	async put(c: Clip, way: Way, s: Settings, p = c.places[0], part = ""): Promise<boolean> {
		const view = this.view();
		if (!view?.file) {
			new Notice("Open a note first, then put the clip in.");
			return false;
		}
		if (c.places.some((x) => x.path === view.file?.path)) {
			new Notice("This clip is already in this note.");
			return false;
		}
		const source = view.getMode() === "source";
		const body = source ? view.editor.getValue() : await this.app.vault.read(view.file);
		const t = await wayText(this.app, c, way, view.file.path, s, p, part, body);
		if (!source) {
			await this.app.vault.process(view.file, (b) => appendTo(b, t));
		} else {
			putInEditor(view.editor, t);
		}
		await this.app.workspace.revealLeaf(view.leaf);
		return true;
	}
}
