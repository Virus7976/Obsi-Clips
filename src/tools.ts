// Tools for writing with clips: colours and their words, Web Clipper notes made into clips, gathering clips for a
// note, and acting on the clip under the cursor.
import { FuzzySuggestModal, MarkdownView, Modal, Notice, Setting, TFile, type FuzzyMatch } from "obsidian";
import type ClipsPlugin from "./main";
import { APP_COLOURS, colourLabel, colourName, findColour, isKeyNote, KEY_NOTE, mergeWords, parseKeyNote, recolourLines, type ColourWords } from "./colours";
import type { Clip, Place } from "./model";
import { wayById, wayText } from "./insert";
import { ENTITY_KINDS } from "./analysis";
import { toClipNote } from "./webclip";
import { forTag, isForTag, noteName, rememberRecent, waitingFor, withFor, withoutFor, writingNotes, type WritingNote } from "./writing";
import { plural } from "./text";

// ---------------------------------------------------------------------------
// Colour words
// ---------------------------------------------------------------------------

/** The words of the colour key notes the Obsi apps wrote, with the words you gave here on top. */
export class ColourKeys {
	private keys = new Map<string, { at: number; words: ColourWords }>();
	private timer = 0;
	words: ColourWords = {};

	constructor(private plugin: ClipsPlugin) {}

	/** Reads every key note. They are found by name, so nothing else in the vault is read. */
	async load(): Promise<void> {
		this.keys.clear();
		for (const f of this.plugin.app.vault.getMarkdownFiles()) if (f.name === KEY_NOTE) await this.read(f);
		this.update();
	}

	private async read(f: TFile): Promise<void> {
		const text = await this.plugin.app.vault.cachedRead(f).catch(() => "");
		const words = parseKeyNote(text);
		if (words) this.keys.set(f.path, { at: f.stat.mtime, words });
		else this.keys.delete(f.path);
	}

	/** A note changed, came or went: only a key note counts. */
	changed(path: string): void {
		if (!isKeyNote(path)) return;
		window.clearTimeout(this.timer);
		this.timer = window.setTimeout(() => void this.load(), 800);
	}

	/** The words again, after a key note or the settings changed. Lists draw again when they changed. */
	update(): void {
		const next = mergeWords([...this.keys.values()], this.plugin.settings.colourNames);
		if (JSON.stringify(next) === JSON.stringify(this.words)) return;
		this.words = next;
		this.plugin.store.trigger("change");
	}

	/** The words from the apps alone, for Settings to show what a blank box means. */
	appWords(): ColourWords {
		return mergeWords([...this.keys.values()], {});
	}

	stop(): void {
		window.clearTimeout(this.timer);
	}
}

interface ColourItem {
	id: string;
	label: string;
	hint: string;
}

/** Pick a colour, Obsidian's quick switcher way: type its name, your word for it or its job. */
export class ColourPicker extends FuzzySuggestModal<ColourItem> {
	constructor(
		private plugin: ClipsPlugin,
		private onPick: (id: string) => void,
		placeholder: string,
		private current = "",
		private withNone = true,
	) {
		super(plugin.app);
		this.setPlaceholder(placeholder);
		this.setInstructions([
			{ command: "↑↓", purpose: "to move" },
			{ command: "↵", purpose: "to pick" },
			{ command: "esc", purpose: "to close" },
		]);
	}

	getItems(): ColourItem[] {
		const w = this.plugin.colours.words;
		const items = APP_COLOURS.map((c) => ({ id: c.id, label: colourLabel(c.id, w), hint: c.job }));
		if (this.withNone) items.push({ id: "", label: "No colour", hint: "" });
		return items;
	}

	getItemText(i: ColourItem): string {
		return `${i.label} ${i.hint}`;
	}

	renderSuggestion(m: FuzzyMatch<ColourItem>, el: HTMLElement): void {
		el.addClass("oc-pick-row", "oc-colour-row");
		const dot = el.createSpan({ cls: "oc-colour-dot" });
		if (m.item.id) dot.dataset.color = m.item.id;
		el.createSpan({ text: m.item.label });
		const hint = [m.item.id === this.current ? "Now" : "", m.item.hint && !m.item.label.endsWith(m.item.hint) ? m.item.hint : ""].filter(Boolean).join(" · ");
		if (hint) el.createSpan({ cls: "oc-pick-hint", text: hint });
	}

	onChooseItem(i: ColourItem): void {
		this.onPick(i.id);
	}
}

/** A box for your word for one colour. Enter saves; an empty box takes your word away. */
class ColourWordModal extends Modal {
	constructor(
		private plugin: ClipsPlugin,
		private id: string,
	) {
		super(plugin.app);
	}

	onOpen(): void {
		this.setTitle(`Your word for ${colourName(this.id)}`);
		const now = this.plugin.colours.words[this.id] ?? "";
		let value = now;
		const save = () => {
			this.plugin.setColourWord(this.id, value);
			this.close();
		};
		new Setting(this.contentEl)
			.setName("Word")
			.setDesc(`Search it with color:${(value || colourName(this.id)).toLowerCase().replace(/\s+/g, "-")}. Empty uses the colour guide's word.`)
			.addText((t) => {
				t.setValue(now).setPlaceholder(APP_COLOURS.find((c) => c.id === this.id)?.job ?? "");
				t.onChange((v) => (value = v));
				t.inputEl.addEventListener("keydown", (e) => {
					// Enter that ends an IME composition picks the word; it does not save yet.
					if (e.key === "Enter" && !e.isComposing) {
						e.preventDefault();
						save();
					}
				});
				window.setTimeout(() => t.inputEl.select(), 0);
			});
		new Setting(this.contentEl).addButton((b) => b.setButtonText("Save").setCta().onClick(save));
	}
}

/** Name a colour: pick it, then type your word. */
export function nameColours(plugin: ClipsPlugin): void {
	new ColourPicker(plugin, (id) => new ColourWordModal(plugin, id).open(), "Name which colour?", "", false).open();
}

/** True when the clip's note is written by an Obsi app, so a colour changed here would be put back. */
function appOwned(p: Place): boolean {
	return p.writtenOver || ((p.format === "obsi" || p.format === "obsiread" || p.format === "bible" || p.format === "obsi-note") && /^hl-/.test(p.blockId));
}

/** Changes a clip's colour in its note, with Undo. */
export function recolour(plugin: ClipsPlugin, c: Clip, p: Place = c.places[0]): void {
	if (appOwned(p)) {
		new Notice("This highlight comes from an Obsi app, which writes its note. Change its colour in the app.");
		return;
	}
	new ColourPicker(plugin, (id) => void applyColour(plugin, c, p, id), "Colour for this clip", p.color).open();
}

async function applyColour(plugin: ClipsPlugin, c: Clip, p: Place, id: string): Promise<void> {
	const f = plugin.app.vault.getFileByPath(p.path);
	if (!f) return;
	let before = "";
	let after = "";
	await plugin.app.vault.process(f, (body) => {
		before = body;
		const eol = /\r\n/.test(body) ? "\r\n" : "\n";
		const next = recolourLines(body.split(/\r?\n/), p.line, p.endLine, c.text, id);
		after = next ? next.join(eol) : body;
		return after;
	});
	if (after === before) return void new Notice("This clip has no marks to colour.");
	undoNotice(plugin, f, before, after, id ? `Now ${colourLabel(id, plugin.colours.words)}.` : "Colour taken off.");
}

/** A notice with Undo, which puts the note back when nothing else changed it since. */
function undoNotice(plugin: ClipsPlugin, f: TFile, before: string, after: string, text: string): void {
	const n = new Notice(text + " ", 8000);
	const undo = n.messageEl.createEl("a", { text: "Undo", href: "#" });
	undo.addEventListener("click", (e) => {
		e.preventDefault();
		n.hide();
		void plugin.app.vault.process(f, (body) => {
			if (body !== after) {
				new Notice("The note changed since, so it was left as it is.");
				return body;
			}
			return before;
		});
	});
}

// ---------------------------------------------------------------------------
// Web Clipper notes
// ---------------------------------------------------------------------------

/** True when a note has a web page's address in its frontmatter, as Web Clipper writes it. */
export function isWebNote(plugin: ClipsPlugin, f: TFile): boolean {
	const fm: Record<string, unknown> | undefined = plugin.app.metadataCache.getFileCache(f)?.frontmatter;
	return !!fm && [fm.source, fm.url].some((v) => typeof v === "string" && /^https?:\/\//i.test(v.trim()));
}

/** Rewrites a Web Clipper note in the Obsi apps' shape, with Undo. */
export async function makeClipNote(plugin: ClipsPlugin, f: TFile): Promise<void> {
	let before = "";
	let after = "";
	let count = 0;
	await plugin.app.vault.process(f, (body) => {
		before = body;
		const r = toClipNote(body);
		count = r?.count ?? 0;
		after = r?.text ?? body;
		return after;
	});
	if (after === before) {
		new Notice(isWebNote(plugin, f) ? "This note has no highlights to move, or they are in the Obsi shape already." : "This note has no web address (source or url), so it is not a Web Clipper note.");
		return;
	}
	undoNotice(plugin, f, before, after, `${plural(count, "highlight")} under Highlights, with links to the page.`);
}

// ---------------------------------------------------------------------------
// The clip under the cursor
// ---------------------------------------------------------------------------

/**
 * The clip at the cursor: a clip in its own note, or one you put in this note (an embed or link to its block, or
 * its quoted words). Null when there is none.
 */
export function clipAtCursor(plugin: ClipsPlugin): { clip: Clip; place: Place } | null {
	const view = plugin.app.workspace.getActiveViewOfType(MarkdownView);
	const f = view?.file;
	if (!view || !f) return null;
	const line = view.editor.getCursor().line;
	const own = plugin.store.clipAt(f.path, line);
	if (own) return { clip: own, place: own.places.find((p) => p.path === f.path && p.line <= line && line <= p.endLine) ?? own.places[0] };
	const text = view.editor.getLine(line);
	const block = /#\^([\w-]+)/.exec(text)?.[1];
	if (block) {
		for (const c of plugin.store.clips) {
			const p = c.places.find((x) => x.blockId === block);
			if (p) return { clip: c, place: p };
		}
	}
	const used = plugin.store.clips.find((c) => c.uses.some((u) => u.path === f.path) && text.length > 12 && c.norm.includes(text.toLowerCase().replace(/^[>\s*"“]+|[”"\s]+$/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim().slice(0, 40)));
	return used ? { clip: used, place: used.places[0] } : null;
}

// ---------------------------------------------------------------------------
// People, places and ideas
// ---------------------------------------------------------------------------

/** Pick a person, place, work or idea from the analyses: its note opens, and the side bar shows its clips. */
export function goToEntity(plugin: ClipsPlugin): void {
	const ents = plugin.analysis.allEntities();
	if (!ents.length) return void new Notice("No people or ideas yet. They come from Analyze in the Obsi apps.");
	const kind = (k: string) => ENTITY_KINDS.find((x) => x.id === k)?.name ?? k;
	new EntityPicker(plugin, ents.map((e) => ({ label: e.name, hint: `${kind(e.kind)} · ${plural(e.count, "clip")}`, path: e.path }))).open();
}

interface EntityItem {
	label: string;
	hint: string;
	path: string;
}

class EntityPicker extends FuzzySuggestModal<EntityItem> {
	constructor(
		private plugin: ClipsPlugin,
		private items: EntityItem[],
	) {
		super(plugin.app);
		this.setPlaceholder("Go to a person, place or idea");
		this.setInstructions([
			{ command: "↵", purpose: "to open its note" },
			{ command: "ctrl ↵", purpose: "to see its clips in the library" },
		]);
		this.scope.register(["Mod"], "Enter", (e) => {
			e.preventDefault();
			const chooser = (this as unknown as { chooser?: { values?: FuzzyMatch<EntityItem>[]; selectedItem?: number } }).chooser;
			const item = chooser?.values?.[chooser.selectedItem ?? 0]?.item;
			if (!item) return false;
			this.close();
			this.plugin.openLibrary({ about: [item.path] }, true);
			return false;
		});
	}

	getItems(): EntityItem[] {
		return this.items;
	}

	getItemText(i: EntityItem): string {
		return i.label;
	}

	renderSuggestion(m: FuzzyMatch<EntityItem>, el: HTMLElement): void {
		el.addClass("oc-pick-row");
		el.createSpan({ text: m.item.label });
		el.createSpan({ cls: "oc-pick-hint", text: m.item.hint });
	}

	onChooseItem(i: EntityItem): void {
		void this.plugin.openNote(i.path);
	}
}

// ---------------------------------------------------------------------------
// Gather clips for a note
// ---------------------------------------------------------------------------

type GatherBy = "source" | "about" | "tag" | "color";
const GATHER_BY: [GatherBy, string][] = [
	["source", "Source"],
	["about", "Person or idea"],
	["tag", "Tag"],
	["color", "Colour"],
];

/** The heading each clip goes under, for one way of grouping. A clip goes under its first group only. */
export function gatherGroups(clips: Clip[], by: GatherBy, colour: (id: string) => string): { name: string; clips: Clip[] }[] {
	const map = new Map<string, Clip[]>();
	for (const c of clips) {
		const name =
			by === "source" ? c.source
			: by === "about" ? (c.analysis?.about[0]?.name ?? "Other")
			: by === "tag" ? (c.tags[0] ? "#" + c.tags[0] : "Other")
			: c.places[0]?.color ? colour(c.places[0].color) : "Other";
		map.set(name, [...(map.get(name) ?? []), c]);
	}
	return [...map.entries()].map(([name, list]) => ({ name, clips: list })).sort((a, b) => (a.name === "Other" ? 1 : b.name === "Other" ? -1 : b.clips.length - a.clips.length));
}

/**
 * Gather clips for this note: the clips that fit it, ticked, grouped under headings. Put in makes an outline at the
 * cursor, each clip cited the default way (a quote with its source and a link back), so you can write around them.
 */
export class GatherModal extends Modal {
	private picked = new Set<string>();
	private by: GatherBy = "source";

	constructor(
		private plugin: ClipsPlugin,
		private view: MarkdownView,
		private clips: Clip[],
		/** The clips you saved for this note, on the phone or here: they come first, ticked. */
		private saved: Set<string> = new Set(),
	) {
		super(plugin.app);
		// You picked the saved ones already, so they are the ones ticked. With none, the best 12.
		for (const c of saved.size ? clips.filter((x) => saved.has(x.id)) : clips.slice(0, 12)) this.picked.add(c.id);
		if (clips.filter((c) => c.analysis?.about.length).length > clips.length / 2) this.by = "about";
	}

	onOpen(): void {
		this.modalEl.addClass("oc-modal", "oc-gather");
		this.setTitle("Gather highlights for this note");
		this.draw();
	}

	private draw(): void {
		const el = this.contentEl;
		el.empty();
		new Setting(el)
			.setName("Group by")
			.addDropdown((d) => {
				for (const [id, name] of GATHER_BY) d.addOption(id, name);
				d.setValue(this.by).onChange((v) => {
					this.by = v as GatherBy;
					this.draw();
				});
			});
		const list = el.createDiv({ cls: "oc-gather-list" });
		const words = this.plugin.colours.words;
		const row = (c: Clip) => {
			const row = list.createEl("label", { cls: "oc-gather-row" });
			if (c.places[0]?.color) row.dataset.color = c.places[0].color;
			const box = row.createEl("input", { attr: { type: "checkbox" } });
			box.checked = this.picked.has(c.id);
			box.addEventListener("change", () => {
				if (box.checked) this.picked.add(c.id);
				else this.picked.delete(c.id);
				put.setText(this.putLabel());
			});
			const body = row.createDiv({ cls: "oc-gather-body" });
			body.createDiv({ cls: "oc-gather-text", text: c.text.length > 220 ? c.text.slice(0, 220) + "…" : c.text });
			if (c.places[0]?.note) body.createDiv({ cls: "oc-gather-note", text: c.places[0].note.length > 160 ? c.places[0].note.slice(0, 160) + "…" : c.places[0].note });
			body.createDiv({ cls: "oc-gather-src", text: c.source + (c.places[0]?.where ? " · " + c.places[0].where : "") });
		};
		// What you saved for this note while reading comes first, under its own heading, in the order you saved it.
		const saved = this.clips.filter((c) => this.saved.has(c.id));
		if (saved.length) {
			list.createDiv({ cls: "oc-gather-head is-saved", text: `Saved for this note · ${saved.length}` });
			for (const c of saved) row(c);
		}
		for (const g of gatherGroups(this.clips.filter((c) => !this.saved.has(c.id)), this.by, (id) => colourLabel(id, words))) {
			list.createDiv({ cls: "oc-gather-head", text: `${g.name} · ${g.clips.length}` });
			for (const c of g.clips) row(c);
		}
		const foot = el.createDiv({ cls: "modal-button-container" });
		const put = foot.createEl("button", { cls: "mod-cta", text: this.putLabel() });
		put.addEventListener("click", () => void this.put());
		foot.createEl("button", { text: "Cancel" }).addEventListener("click", () => this.close());
	}

	private putLabel(): string {
		return this.picked.size ? `Put ${plural(this.picked.size, "clip")} in` : "Pick some clips";
	}

	private async put(): Promise<void> {
		const chosen = this.clips.filter((c) => this.picked.has(c.id));
		if (!chosen.length) return;
		const editor = this.view.editor;
		const file = this.view.file;
		if (!file) return;
		const s = this.plugin.settings;
		// One clip a block: an inline way (a footnote, an inline quote) would run them into one line.
		let way = wayById(s);
		if (way.inline) way = s.ways.find((w) => !w.inline && !w.footnote) ?? way;
		const cur = editor.getCursor();
		// Group headings go one level under the section the cursor is in.
		let level = 2;
		for (let l = cur.line; l >= 0; l--) {
			const h = /^(#{1,6})\s/.exec(editor.getLine(l));
			if (h) {
				level = Math.min(6, h[1].length + 1);
				break;
			}
		}
		const body = editor.getValue();
		const words = this.plugin.colours.words;
		const parts: string[] = [];
		for (const g of gatherGroups(chosen, this.by, (id) => colourLabel(id, words))) {
			parts.push("#".repeat(level) + " " + g.name);
			for (const c of g.clips) {
				const t = await wayText(this.app, c, way, file.path, s, c.places[0], "", body);
				parts.push(t.text);
			}
		}
		const line = editor.getLine(cur.line);
		const text = (line.trim() ? "\n\n" : "") + parts.join("\n\n") + "\n\n";
		const at = line.trim() ? { line: cur.line, ch: line.length } : { line: cur.line, ch: 0 };
		editor.transaction({ changes: [{ from: at, to: at, text }] });
		const now = Date.now();
		for (const c of chosen) this.plugin.store.setState(c.id, { ...this.plugin.store.state(c.id), put: now });
		this.close();
		new Notice(`Put ${plural(chosen.length, "clip")} in, under ${plural(new Set(gatherGroups(chosen, this.by, (id) => colourLabel(id, words)).map((g) => g.name)).size, "heading")}.`);
	}
}

/** Opens Gather for the note you write in. */
export async function gather(plugin: ClipsPlugin): Promise<void> {
	const view = plugin.app.workspace.getActiveViewOfType(MarkdownView) ?? plugin.target.view();
	const f = view?.file;
	if (!view || !f) return void new Notice("Open the note you write in first.");
	if (!plugin.store.ready) return void new Notice("Still reading your clips. Try again in a moment.");
	const ids = await plugin.rankForNote(f, 40);
	// What you saved for this note comes first: you picked it while you read. Then clips about the people and ideas
	// this note links to: you named them.
	const saved = waitingFor(plugin.store.clips, f.path, (id) => !!plugin.store.state(id).arch);
	const links = Object.keys(plugin.app.metadataCache.resolvedLinks?.[f.path] ?? {});
	const about = links.flatMap((p) => plugin.analysis.clipsAbout(p)).filter((c) => !c.uses.some((u) => u.path === f.path));
	const seen = new Set<string>();
	const clips: Clip[] = [];
	for (const c of [...saved, ...about, ...ids.map((id) => plugin.store.byId.get(id))]) {
		if (!c || seen.has(c.id) || plugin.store.state(c.id).arch || c.places.some((p) => p.path === f.path)) continue;
		seen.add(c.id);
		clips.push(c);
	}
	if (!clips.length) return void new Notice("No clips fit this note yet. Write a few lines first, or name a book, a person or an idea.");
	new GatherModal(plugin, view, clips.slice(0, Math.max(40, saved.length + 20)), new Set(saved.map((c) => c.id))).open();
}

/** The colour a typed word stands for, for search: see findColour. */
export function colourFor(plugin: ClipsPlugin, word: string): string | null {
	return findColour(word, plugin.colours.words);
}

// ---------------------------------------------------------------------------
// Saved for a note you write
// ---------------------------------------------------------------------------

/** "today", "yesterday", "3 days ago", "5 weeks ago". */
function ago(ms: number): string {
	const days = Math.floor((Date.now() - ms) / 86400000);
	if (days <= 0) return "today";
	if (days === 1) return "yesterday";
	if (days < 14) return `${days} days ago`;
	if (days < 70) return `${Math.round(days / 7)} weeks ago`;
	return `${Math.round(days / 30)} months ago`;
}

/** True for a note you write in: not a clip note an app or Web Clipper made, not a drawing. */
function writable(plugin: ClipsPlugin, f: TFile): boolean {
	return !plugin.store.byPath.get(f.path)?.length && !f.path.endsWith(".excalidraw.md");
}

/** Pick a note to save clips for, Obsidian's quick switcher way. The notes you saved for lately come first. */
class SaveForPicker extends FuzzySuggestModal<TFile> {
	private recent: string[];

	constructor(
		private plugin: ClipsPlugin,
		private onPick: (f: TFile) => void,
		private current = "",
	) {
		super(plugin.app);
		this.recent = plugin.settings.writingRecent;
		this.setPlaceholder("Save for which note?");
		this.setInstructions([
			{ command: "↑↓", purpose: "to move" },
			{ command: "↵", purpose: "to save it for that note" },
			{ command: "esc", purpose: "to close" },
		]);
	}

	getItems(): TFile[] {
		const vault = this.plugin.app.vault;
		const first = this.recent.map((p) => vault.getFileByPath(p)).filter((f): f is TFile => !!f);
		const seen = new Set(first.map((f) => f.path));
		const rest = vault
			.getMarkdownFiles()
			.filter((f) => !seen.has(f.path) && writable(this.plugin, f))
			.sort((a, b) => b.stat.mtime - a.stat.mtime);
		return [...first, ...rest];
	}

	getItemText(f: TFile): string {
		return `${f.basename} ${f.parent?.path ?? ""}`;
	}

	renderSuggestion(m: FuzzyMatch<TFile>, el: HTMLElement): void {
		el.addClass("oc-pick-row");
		el.createSpan({ text: m.item.basename });
		const hint = m.item.path === this.current ? "Now" : this.recent.includes(m.item.path) ? "Saved for lately" : m.item.parent && !m.item.parent.isRoot() ? m.item.parent.path : "";
		if (hint) el.createSpan({ cls: "oc-pick-hint", text: hint });
	}

	onChooseItem(f: TFile): void {
		this.onPick(f);
	}
}

/** The notes a clip is saved for with a tag Clips keeps, and the ones its note says. */
export function savedFor(plugin: ClipsPlugin, c: Clip): { own: string[]; fromNote: string[] } {
	const own = (plugin.store.state(c.id).tags ?? []).filter(isForTag);
	const ownKeys = new Set(own.map((t) => t.toLowerCase()));
	return { own, fromNote: c.tags.filter((t) => isForTag(t) && !ownKeys.has(t.toLowerCase())) };
}

/** What to call the note a for/ tag names: the note's name when there is one. */
export function forName(plugin: ClipsPlugin, tag: string): string {
	const key = tag.replace(/^#/, "").toLowerCase();
	for (const p of plugin.settings.writingRecent) if (forTag(p).toLowerCase() === key) return noteName(p);
	const f = plugin.app.vault.getMarkdownFiles().find((x) => forTag(x.path).toLowerCase() === key);
	return f ? f.basename : tag.replace(/^#?for\//i, "").replace(/-/g, " ");
}

/** Sets the tags Clips keeps for some clips, and gives back what they were, for Undo. */
function setOwnTags(plugin: ClipsPlugin, clips: Clip[], next: (own: string[]) => string[]): Map<string, string[] | undefined> {
	const before = new Map<string, string[] | undefined>();
	for (const c of clips) {
		const st = plugin.store.state(c.id);
		before.set(c.id, st.tags);
		plugin.store.setState(c.id, { ...st, tags: next(st.tags ?? []) });
		plugin.store.refreshTags(c.id);
	}
	return before;
}

/** A notice with Undo that puts the clips' own tags back. */
function tagsUndoNotice(plugin: ClipsPlugin, before: Map<string, string[] | undefined>, text: string): void {
	const n = new Notice(text + " ", 8000);
	n.messageEl.createEl("a", { text: "Undo", href: "#" }).addEventListener("click", (e) => {
		e.preventDefault();
		n.hide();
		for (const [id, tags] of before) {
			const st = { ...plugin.store.state(id) };
			if (tags) st.tags = tags;
			else delete st.tags;
			plugin.store.setState(id, st);
			plugin.store.refreshTags(id);
		}
	});
}

/**
 * Save clips for a note you write: pick the note, and Gather in that note shows them first. The same as For on
 * the phone, so the Writing list has both. Undo is in the notice.
 */
export function saveFor(plugin: ClipsPlugin, clips: Clip[]): void {
	if (!clips.length) return;
	const now = clips.length === 1 ? savedFor(plugin, clips[0]).own[0] : undefined;
	const nowPath = now ? plugin.settings.writingRecent.find((p) => forTag(p).toLowerCase() === now.toLowerCase()) : undefined;
	new SaveForPicker(
		plugin,
		(f) => {
			if (!forTag(f.path)) return void new Notice("This note's name has no letters or numbers, so it cannot be tagged. Rename it first.");
			const before = setOwnTags(plugin, clips, (own) => withFor(own, f.path));
			plugin.settings.writingRecent = rememberRecent(plugin.settings.writingRecent, f.path);
			plugin.saveSoon();
			tagsUndoNotice(plugin, before, `${clips.length === 1 ? "Saved" : `${plural(clips.length, "clip")} saved`} for ${f.basename}.`);
		},
		nowPath,
	).open();
}

/** Takes away the note a clip is saved for here. One saved on the phone is changed on the phone. */
export function notFor(plugin: ClipsPlugin, c: Clip): void {
	const { own, fromNote } = savedFor(plugin, c);
	if (!own.length) {
		if (fromNote.length) new Notice(`Saved for ${forName(plugin, fromNote[0])} in its note, so take it off where it was made: For in the Obsi app, or the #${fromNote[0]} tag.`);
		return;
	}
	const before = setOwnTags(plugin, [c], withoutFor);
	tagsUndoNotice(plugin, before, `No longer saved for ${forName(plugin, own[0])}.`);
}

/**
 * Writing: every note with highlights saved for it, the one you saved for last first. Enter opens the note with
 * Gather, so they go in as an outline. A tag that names no note (the note was renamed) shows its clips.
 */
export class WritingModal extends FuzzySuggestModal<WritingNote<Clip>> {
	constructor(
		private plugin: ClipsPlugin,
		private items: WritingNote<Clip>[],
	) {
		super(plugin.app);
		this.setPlaceholder("Notes with highlights saved for them");
		this.setInstructions([
			{ command: "↵", purpose: "to open it and gather" },
			{ command: "ctrl ↵", purpose: "to open it" },
			{ command: "esc", purpose: "to close" },
		]);
		this.scope.register(["Mod"], "Enter", (e) => {
			e.preventDefault();
			const chooser = (this as unknown as { chooser?: { values?: FuzzyMatch<WritingNote<Clip>>[]; selectedItem?: number } }).chooser;
			const item = chooser?.values?.[chooser.selectedItem ?? 0]?.item;
			if (!item) return false;
			this.close();
			if (item.path) void this.plugin.openNote(item.path);
			else this.plugin.openLibrary({ tags: [item.tag] }, true);
			return false;
		});
	}

	getItems(): WritingNote<Clip>[] {
		return this.items;
	}

	getItemText(i: WritingNote<Clip>): string {
		return `${i.name} ${i.path}`;
	}

	renderSuggestion(m: FuzzyMatch<WritingNote<Clip>>, el: HTMLElement): void {
		el.addClass("oc-pick-row");
		el.createSpan({ text: m.item.name });
		const sources = new Set(m.item.waiting.map((c) => c.source)).size;
		const hint = m.item.path
			? `${m.item.waiting.length} waiting${sources > 1 ? ` from ${sources} sources` : ""} · ${ago(m.item.newest)}`
			: `${m.item.waiting.length} waiting · no note by this name`;
		el.createSpan({ cls: "oc-pick-hint", text: hint });
	}

	onChooseItem(i: WritingNote<Clip>): void {
		if (!i.path) return void this.plugin.openLibrary({ tags: [i.tag] }, true);
		void this.plugin.openNote(i.path).then(() => gather(this.plugin));
	}
}

/** Opens Writing, or says how highlights get there. */
export function openWriting(plugin: ClipsPlugin): void {
	if (!plugin.store.ready) return void new Notice("Still reading your clips. Try again in a moment.");
	const items = writingNotes(
		plugin.store.clips,
		plugin.app.vault.getMarkdownFiles().map((f) => f.path),
		(id) => !!plugin.store.state(id).arch,
	);
	if (!items.length) return void new Notice("Nothing saved for a note yet. In an Obsi app, a highlight's ⋮ has For. Here, a clip's menu has Save for a note.");
	new WritingModal(plugin, items).open();
}

/** The clips saved for the note at `path` that are not in it yet. */
export function waitingHere(plugin: ClipsPlugin, path: string): Clip[] {
	return waitingFor(plugin.store.clips, path, (id) => !!plugin.store.state(id).arch);
}
