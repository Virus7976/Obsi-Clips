// Putting a clip into a note: the text to insert, block ids, and which note gets it.
import { MarkdownView, Notice, TFile, type App, type Editor, type WorkspaceLeaf } from "obsidian";
import type { Clip, Place } from "./model";
import type { Settings } from "./settings";
import { addFootnote, fillTemplate, nextFootnote, pageOf, PRESET_WAYS, timeOf, usesField, type Way } from "./ways";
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
	const id = usesField(w, "blocklink") || usesField(w, "embed") ? await ensureBlockId(app, p) : p.blockId;
	return fillWay(app, c, w, fromPath, s, p, part, body, id);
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

/** The same with no file change: a way that needs a new block id links the note instead. For drag and drop. */
export function wayTextNow(app: App, c: Clip, way: Way, fromPath: string, s: Settings, p = c.places[0]): string {
	const t = fillWay(app, c, way, fromPath, s, p, "", "", p.blockId || null);
	return t.footnote ? t.text + "\n\n" + t.footnote : t.text;
}

function fillWay(app: App, c: Clip, way: Way, fromPath: string, s: Settings, p: Place, part: string, body: string, id: string | null): WayText {
	let w = way;
	const whole = isWhole(c, part);
	const f = app.vault.getFileByPath(p.path);
	const url = originalLink(p, c);
	const isUrl = !!url && /^[a-z][a-z0-9+.-]*:/i.test(url);
	const fields: Record<string, string> = {
		text: whole ? c.text : part,
		source: c.source,
		author: c.author,
		where: p.where,
		wherelink: p.where && isUrl ? `[${p.where}](${url.replace(/\)/g, "%29").replace(/ /g, "%20")})` : p.where,
		page: pageOf(p.where),
		time: timeOf(p.where),
		url,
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
			new Notice("This clip's note is written over by its app, so it is put in as a quote instead.");
			w = PRESET_WAYS[1];
		}
	}
	if (w.inline) fields.text = fields.text.replace(/\s*\n\s*/g, " ");
	return { text: fillTemplate(w.template, fields).replace(/^\n+|\s+$/g, ""), footnote: w.footnote ? fillTemplate(w.footnote, fields).trim() : "", inline: !!w.inline };
}

/** One way as plain text, for copying and dragging: a footnote's line comes after a blank line. */
export async function wayString(app: App, c: Clip, way: Way, fromPath: string, s: Settings, p = c.places[0], part = ""): Promise<string> {
	const t = await wayText(app, c, way, fromPath, s, p, part, "");
	return t.footnote ? t.text + "\n\n" + t.footnote : t.text;
}

/** A short random block id that is not already in the note. */
function newBlockId(body: string): string {
	for (;;) {
		const id = "clip-" + Math.random().toString(36).slice(2, 8);
		if (!body.includes("^" + id)) return id;
	}
}

/**
 * Makes sure the clip has a block id in its note, adding one at the end of its first block if needed.
 * Returns null when the note is written over by an app (the id would be lost on the next save).
 */
export async function ensureBlockId(app: App, p: Place): Promise<string | null> {
	if (p.blockId) return p.blockId;
	if (p.writtenOver) return null;
	const f = app.vault.getFileByPath(p.path);
	if (!f) return null;
	let id = "";
	await app.vault.process(f, (body) => {
		const lines = body.split("\n");
		let end = p.line;
		if (/^>/.test(lines[p.line] ?? "")) while (end + 1 < lines.length && /^>/.test(lines[end + 1])) end++;
		else if (p.format === "readest-old") while (end + 1 < lines.length && /^\s{2,}\S/.test(lines[end + 1]) && !/^\s*\*page /i.test(lines[end + 1])) end++;
		const line = lines[end] ?? "";
		const has = /\s\^([A-Za-z0-9-]+)\s*$/.exec(line);
		if (has) {
			id = has[1];
			return body;
		}
		id = newBlockId(body);
		const cr = line.endsWith("\r") ? "\r" : "";
		lines[end] = line.replace(/\r$/, "").replace(/\s+$/, "") + " ^" + id + cr;
		return lines.join("\n");
	});
	p.blockId = id;
	return id;
}

/** Puts a way's text in an editor: inline at the cursor or on lines of its own, and a footnote line at the end. */
export function putInEditor(editor: Editor, t: WayText): void {
	if (t.inline) {
		const cur = editor.getCursor("to");
		const line = editor.getLine(cur.line);
		const before = line.slice(0, cur.ch);
		const after = line.slice(cur.ch);
		const text = (before && !/\s$/.test(before) ? " " : "") + t.text + (after && !/^[\s.,;:!?)]/.test(after) ? " " : "");
		editor.replaceRange(text, cur);
		editor.setCursor({ line: cur.line, ch: cur.ch + text.length });
	} else insertAtCursor(editor, t.text);
	if (t.footnote) {
		const cursor = editor.getCursor();
		const body = editor.getValue();
		const next = addFootnote(body, t.footnote);
		const keep = body.replace(/\s+$/, "").length;
		editor.replaceRange(next.slice(keep), editor.offsetToPos(keep), editor.offsetToPos(body.length));
		editor.setCursor(cursor);
	}
	editor.focus();
}

/** Puts text at the cursor on its own lines, with a blank line around it, and moves the cursor after it. */
export function insertAtCursor(editor: Editor, text: string): void {
	// After a selection, never over it: the selection may be what the clip was searched by.
	const cur = editor.getCursor("to");
	const line = editor.getLine(cur.line);
	const before = line.slice(0, cur.ch);
	const after = line.slice(cur.ch);
	let pre = "";
	if (before.trim()) pre = "\n\n";
	else if (cur.line > 0 && editor.getLine(cur.line - 1).trim()) pre = "\n";
	const post = after.trim() ? "\n\n" : "\n";
	const block = pre + text + post;
	editor.replaceRange(block, cur);
	const lines = block.split("\n");
	editor.setCursor({ line: cur.line + lines.length - 1, ch: 0 });
	editor.focus();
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

	/** Puts the cursor back in the note you were writing. */
	backToNote() {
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
		if (view.file.path === p.path) {
			new Notice("This clip is already in this note.");
			return false;
		}
		const source = view.getMode() === "source";
		const body = source ? view.editor.getValue() : await this.app.vault.read(view.file);
		const t = await wayText(this.app, c, way, view.file.path, s, p, part, body);
		if (!source) {
			await this.app.vault.process(view.file, (b) => {
				const out = b.replace(/\s*$/, "") + "\n\n" + t.text + "\n";
				return t.footnote ? addFootnote(out, t.footnote) : out;
			});
		} else {
			putInEditor(view.editor, t);
		}
		await this.app.workspace.revealLeaf(view.leaf);
		return true;
	}
}
