// Tools for writing with clips: colours and their words, Web Clipper notes made into clips, gathering clips for a
// note, and acting on the clip under the cursor.
import { FuzzySuggestModal, MarkdownView, Modal, Notice, Setting, TFile, type FuzzyMatch } from "obsidian";
import type ClipsPlugin from "./main";
import { APP_COLOURS, colourLabel, colourName, findColour, isKeyNote, KEY_NOTE, mergeWords, parseKeyNote, recolourLines, type ColourWords } from "./colours";
import type { Clip, Place } from "./model";
import { wayById, wayText } from "./insert";
import { ENTITY_KINDS } from "./analysis";
import { toClipNote } from "./webclip";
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
					if (e.key === "Enter") {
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
	) {
		super(plugin.app);
		for (const c of clips.slice(0, 12)) this.picked.add(c.id);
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
		for (const g of gatherGroups(this.clips, this.by, (id) => colourLabel(id, words))) {
			list.createDiv({ cls: "oc-gather-head", text: `${g.name} · ${g.clips.length}` });
			for (const c of g.clips) {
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
				body.createDiv({ cls: "oc-gather-src", text: c.source + (c.places[0]?.where ? " · " + c.places[0].where : "") });
			}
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
	// Clips about the people and ideas this note links to come first: you named them.
	const links = Object.keys(plugin.app.metadataCache.resolvedLinks?.[f.path] ?? {});
	const about = links.flatMap((p) => plugin.analysis.clipsAbout(p)).filter((c) => !c.uses.some((u) => u.path === f.path));
	const seen = new Set<string>();
	const clips: Clip[] = [];
	for (const c of [...about, ...ids.map((id) => plugin.store.byId.get(id))]) {
		if (!c || seen.has(c.id) || plugin.store.state(c.id).arch || c.places.some((p) => p.path === f.path)) continue;
		seen.add(c.id);
		clips.push(c);
	}
	if (!clips.length) return void new Notice("No clips fit this note yet. Write a few lines first, or name a book, a person or an idea.");
	new GatherModal(plugin, view, clips.slice(0, 40)).open();
}

/** The colour a typed word stands for, for search: see findColour. */
export function colourFor(plugin: ClipsPlugin, word: string): string | null {
	return findColour(word, plugin.colours.words);
}
