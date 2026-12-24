// Tools for writing with clips: colours and their words, Web Clipper notes made into clips, gathering clips for a
// note, and acting on the clip under the cursor.
import { FuzzySuggestModal, MarkdownView, Modal, Notice, Platform, Setting, setIcon, TFile, type FuzzyMatch } from "obsidian";
import type ClipsPlugin from "./main";
import { APP_COLOURS, colourLabel, colourName, findColour, isKeyNote, KEY_NOTE, mergeWords, parseKeyNote, recolourLines, type ColourWords } from "./colours";
import type { Clip, Place } from "./model";
import { insertAtCursor, safeCursor, wayById, wayText } from "./insert";
import { ENTITY_KINDS } from "./analysis";
import { toClipNote } from "./webclip";
import { forTag, isForTag, isMadeNote, noteName, rememberRecent, renameForKeys, renameForTags, renameRecent, waitingFor, withFor, withoutFor, writingNotes, gatherByFor, type GatherBy, type WritingNote } from "./writing";
import { plural } from "./text";
import { rowMenu } from "./rowMenu";
import { loadItems, REL, relevance, type FindItem } from "./find";
import { FindModal, noteContext, noteCtx, providers } from "./findModal";

/** "ctrl ↵", or "cmd ↵" on a Mac, for the keys under a picker. */
const MOD_ENTER = Platform.isMacOS ? "cmd ↵" : "ctrl ↵";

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
			{ command: "↑↓", purpose: "move" },
			{ command: "↵", purpose: "pick" },
			{ command: "esc", purpose: "close" },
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
			{ command: "↵", purpose: "open note" },
			{ command: MOD_ENTER, purpose: "show clips" },
			{ command: "esc", purpose: "close" },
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

const GATHER_BY: [GatherBy, string][] = [
	["source", "Source"],
	["about", "Person or idea"],
	["tag", "Tag"],
	["color", "Colour"],
];

/** The heading a clip goes under, for one way of grouping. */
function clipGroup(c: Clip, by: GatherBy, colour: (id: string) => string): string {
	return by === "source" ? c.source
		: by === "about" ? (c.analysis?.about[0]?.name ?? "Other")
		: by === "tag" ? (c.tags[0] ? "#" + c.tags[0] : "Other")
		: c.places[0]?.color ? colour(c.places[0].color) : "Other";
}

/** The heading another plugin's item goes under: a film quote under its film, a topic under Topics. */
function itemGroup(it: FindItem, by: GatherBy, colour: (id: string) => string): string {
	return by === "source" ? (it.group ?? it.source)
		: by === "tag" ? (it.tags?.[0] ? "#" + it.tags[0] : "Other")
		: by === "color" && it.color ? colour(it.color) : "Other";
}

/** Groups under headings, the biggest first, Other last. Each thing goes under its first group only. */
export function groupNamed<T>(list: T[], nameOf: (x: T) => string): { name: string; clips: T[] }[] {
	const map = new Map<string, T[]>();
	for (const x of list) {
		const name = nameOf(x);
		map.set(name, [...(map.get(name) ?? []), x]);
	}
	return [...map.entries()].map(([name, l]) => ({ name, clips: l })).sort((a, b) => (a.name === "Other" ? 1 : b.name === "Other" ? -1 : b.clips.length - a.clips.length));
}

/** The heading each clip goes under, for one way of grouping. A clip goes under its first group only. */
export function gatherGroups(clips: Clip[], by: GatherBy, colour: (id: string) => string): { name: string; clips: Clip[] }[] {
	return groupNamed(clips, (c) => clipGroup(c, by, colour));
}

/** One thing in Gather: a clip, or what another plugin answers with (a film quote from Reel, a topic). */
interface GatherEntry {
	id: string;
	clip?: Clip;
	item?: FindItem;
}

/**
 * Gather clips for this note: the clips that fit it, ticked, grouped under headings. Put in makes an outline at the
 * cursor, each clip cited the default way (a quote with its source and a link back), so you can write around them.
 * Reel's film quotes and Spaced Writing's topics that fit the note come in too, and Find more adds anything.
 */
export class GatherModal extends Modal {
	private picked = new Set<string>();
	private by: GatherBy = "source";
	private entries: GatherEntry[];
	/** Put in is running: Ctrl+Enter held down, or a double click, puts the outline in once. */
	private busy = false;
	private shut = false;

	constructor(
		private plugin: ClipsPlugin,
		private view: MarkdownView,
		clips: Clip[],
		/** The clips you saved for this note, on the phone or here: they come first, ticked. */
		private saved: Set<string> = new Set(),
		/** Other plugins' items that fit the note, best first. Not ticked: you pick them. */
		extras: FindItem[] = [],
	) {
		super(plugin.app);
		this.entries = [...clips.map((c) => ({ id: c.id, clip: c })), ...extras.map((it) => ({ id: it.id, item: it }))];
		// You picked the saved ones already, so they are the ones ticked. With none, the best 12 clips.
		for (const e of saved.size ? this.entries.filter((x) => saved.has(x.id)) : this.entries.filter((x) => x.clip).slice(0, 12)) this.picked.add(e.id);
		// The grouping you picked last time, so Gather opens the way you left it.
		this.by = gatherByFor(plugin.settings.gatherBy, clips.map((c) => !!c.analysis?.about.length));
	}

	onOpen(): void {
		this.modalEl.addClass("oc-modal", "oc-gather");
		this.setTitle("Gather highlights for this note");
		// Ctrl+Enter puts them in from anywhere in the window, a ticked box or the dropdown too.
		this.scope.register(["Mod"], "Enter", (e) => {
			e.preventDefault();
			void this.put();
			return false;
		});
		this.draw();
	}

	onClose(): void {
		this.shut = true;
		this.contentEl.empty();
	}

	/**
	 * Other plugins' items that fit the note, when they come (the modal opens without waiting for them). Saved for
	 * this note ones come ticked, as clips saved for it do.
	 */
	addExtras(extras: FindItem[], saved: Set<string>): void {
		if (this.shut || this.busy) return;
		let added = false;
		for (const it of extras) {
			if (this.entries.some((e) => e.id === it.id)) continue;
			this.entries.push({ id: it.id, item: it });
			if (saved.has(it.id)) {
				this.saved.add(it.id);
				this.picked.add(it.id);
			}
			added = true;
		}
		if (added) this.draw();
	}

	private groupOf(e: GatherEntry): string {
		const words = this.plugin.colours.words;
		const colour = (id: string) => colourLabel(id, words);
		return e.clip ? clipGroup(e.clip, this.by, colour) : e.item ? itemGroup(e.item, this.by, colour) : "Other";
	}

	private draw(): void {
		const el = this.contentEl;
		const scroll = el.querySelector(".oc-gather-list")?.scrollTop ?? 0;
		el.empty();
		new Setting(el)
			.setName("Group by")
			.addDropdown((d) => {
				for (const [id, name] of GATHER_BY) d.addOption(id, name);
				d.setValue(this.by).onChange((v) => {
					this.by = v as GatherBy;
					this.plugin.settings.gatherBy = v;
					this.plugin.saveSoon();
					this.draw();
				});
			});
		const list = el.createDiv({ cls: "oc-gather-list" });
		const row = (e: GatherEntry) => {
			const c = e.clip;
			const it = e.item;
			const row = list.createEl("label", { cls: "oc-gather-row" });
			const color = c ? c.places[0]?.color : it?.color;
			if (color) row.dataset.color = color;
			const box = row.createEl("input", { attr: { type: "checkbox" } });
			box.checked = this.picked.has(e.id);
			box.addEventListener("change", () => {
				if (box.checked) this.picked.add(e.id);
				else this.picked.delete(e.id);
				put.setText(this.putLabel());
				put.disabled = !this.picked.size;
			});
			const body = row.createDiv({ cls: "oc-gather-body" });
			const text = c ? c.text : (it?.title ?? "");
			body.createDiv({ cls: "oc-gather-text", text: text.length > 220 ? text.slice(0, 220) + "…" : text });
			const note = c?.places[0]?.note ?? "";
			if (note) body.createDiv({ cls: "oc-gather-note", text: note.length > 160 ? note.slice(0, 160) + "…" : note });
			const src = body.createDiv({ cls: "oc-gather-src" });
			if (it) setIcon(src.createSpan({ cls: "oc-gather-icon", attr: { "aria-label": it.kind } }), it.icon);
			src.appendText(c ? c.source + (c.places[0]?.where ? " · " + c.places[0].where : "") : (it?.source ?? ""));
		};
		// What you saved for this note while reading comes first, under its own heading, in the order you saved it.
		const saved = this.entries.filter((e) => this.saved.has(e.id));
		if (saved.length) {
			list.createDiv({ cls: "oc-gather-head is-saved", text: `Saved for this note · ${saved.length}` });
			for (const e of saved) row(e);
		}
		for (const g of groupNamed(this.entries.filter((e) => !this.saved.has(e.id)), (e) => this.groupOf(e))) {
			list.createDiv({ cls: "oc-gather-head", text: `${g.name} · ${g.clips.length}` });
			for (const e of g.clips) row(e);
		}
		if (!this.entries.length) list.createDiv({ cls: "oc-gather-head", text: "Nothing fits this note yet. Find more adds anything you saved." });
		list.scrollTop = scroll;
		const foot = el.createDiv({ cls: "modal-button-container" });
		foot.createEl("button", { text: "Find more…" }).addEventListener("click", () => this.findMore());
		const put = foot.createEl("button", { cls: "mod-cta", text: this.putLabel(), attr: { "aria-label": MOD_ENTER } });
		put.disabled = !this.picked.size;
		put.addEventListener("click", () => void this.put());
		foot.createEl("button", { text: "Cancel" }).addEventListener("click", () => this.close());
	}

	/** Find and cite, picking for this outline: what you pick joins the list, ticked. */
	private findMore(): void {
		new FindModal(this.plugin, {
			skip: new Set(this.entries.map((e) => e.id)),
			pick: (r, clip) => {
				if (!this.entries.some((e) => e.id === r.item.id)) this.entries.push(clip ? { id: clip.id, clip } : { id: r.item.id, item: r.item });
				this.picked.add(r.item.id);
				this.draw();
			},
		}).open();
	}

	/** "3 clips", or "3" when other plugins' things are among them. */
	private count(ids: string[]): string {
		const allClips = ids.every((id) => this.entries.find((e) => e.id === id)?.clip);
		return allClips ? plural(ids.length, "clip") : ids.length.toLocaleString();
	}

	private putLabel(): string {
		return this.picked.size ? `Put ${this.count([...this.picked])} in` : "Pick some clips";
	}

	private async put(): Promise<void> {
		if (this.busy) return;
		const chosen = this.entries.filter((e) => this.picked.has(e.id));
		if (!chosen.length) return;
		const editor = this.view.editor;
		const file = this.view.file;
		if (!file) return;
		this.busy = true;
		this.contentEl.querySelectorAll("button").forEach((b) => (b.disabled = true));
		const s = this.plugin.settings;
		// One clip a block: an inline way (a footnote, an inline quote) would run them into one line.
		let way = wayById(s);
		if (way.inline) way = s.ways.find((w) => !w.inline && !w.footnote) ?? way;
		// Never in the frontmatter (a note just opened has the cursor on its first line) or in a code block.
		const at = editor.getCursor();
		const cur = safeCursor(editor, at);
		const moved = cur !== at;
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
		const parts: string[] = [];
		const groups = groupNamed(chosen, (e) => this.groupOf(e));
		for (const g of groups) {
			parts.push("#".repeat(level) + " " + g.name);
			for (const e of g.clips) {
				try {
					if (e.clip) parts.push((await wayText(this.app, e.clip, way, file.path, s, e.clip.places[0], "", body)).text);
					else if (e.item?.block) parts.push(await e.item.block(file.path, level));
				} catch (err) {
					console.warn("Clips: could not put one in", err);
				}
			}
		}
		const now = Date.now();
		// A clip saved for this note stops waiting once it is in, though a plain quote makes no link Clips can see:
		// the for/ tag Clips keeps for this note goes, or one from its note is marked done.
		const key = forTag(file.path).toLowerCase();
		for (const e of chosen) {
			if (!e.clip) continue;
			const st = { ...this.plugin.store.state(e.clip.id), put: now };
			if (key && this.saved.has(e.clip.id)) {
				const own = st.tags ?? [];
				const mine = own.filter((t) => t.replace(/^#/, "").toLowerCase() !== key);
				if (mine.length !== own.length) st.tags = mine;
				st.done = [...new Set([...(st.done ?? []), key])];
			}
			this.plugin.store.setState(e.clip.id, st);
			if (key && this.saved.has(e.clip.id)) this.plugin.store.refreshTags(e.clip.id);
		}
		this.close();
		// After the line you are on, never inside your sentence; then the same spacing as one clip put in, the
		// cursor under the outline and back in the note.
		this.app.workspace.setActiveLeaf(this.view.leaf, { focus: true });
		editor.setCursor(moved ? cur : { line: cur.line, ch: editor.getLine(cur.line).length });
		insertAtCursor(editor, parts.join("\n\n"));
		new Notice(`Put ${this.count(chosen.map((e) => e.id))} in, under ${plural(groups.length, "heading")}.`);
	}
}

/** Other plugins' items that fit the note: saved for it, its links, its tags. Not ones already in it, nor clips. */
async function fittingItems(plugin: ClipsPlugin, f: TFile, clipKeys: Set<string>): Promise<{ it: FindItem; rel: number }[]> {
	const list = providers(plugin);
	if (!list.length) return [];
	const ctx = noteContext(plugin, f);
	const note = noteCtx(ctx);
	const got = await loadItems(list, ctx);
	return got
		.flatMap((g) => g.items)
		.filter((it) => !!it.block && !it.here && !(it.key && clipKeys.has(it.key.replace(/#\^?/, "#").toLowerCase())))
		.map((it) => ({ it, rel: relevance(it, note) }))
		.filter((x) => x.rel > 0)
		.sort((a, b) => b.rel - a.rel || (b.it.date ?? 0) - (a.it.date ?? 0))
		.slice(0, 20);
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
	const saved = waitingHere(plugin, f.path);
	const links = Object.keys(plugin.app.metadataCache.resolvedLinks?.[f.path] ?? {});
	const about = links.flatMap((p) => plugin.analysis.clipsAbout(p)).filter((c) => !c.uses.some((u) => u.path === f.path));
	const seen = new Set<string>();
	const clips: Clip[] = [];
	for (const c of [...saved, ...about, ...ids.map((id) => plugin.store.byId.get(id))]) {
		if (!c || seen.has(c.id) || plugin.store.state(c.id).arch || c.places.some((p) => p.path === f.path)) continue;
		seen.add(c.id);
		clips.push(c);
	}
	const shown = clips.slice(0, Math.max(40, saved.length + 20));
	const modal = new GatherModal(plugin, view, shown, new Set(saved.map((c) => c.id)));
	modal.open();
	// Other plugins' items join when they come: a slow one never keeps Gather from opening.
	const keys = new Set(plugin.store.clips.flatMap((c) => c.places.filter((p) => p.blockId).map((p) => `${p.path}#${p.blockId}`.toLowerCase())));
	const extras = await fittingItems(plugin, f, keys);
	// A film quote saved for this note on the phone is saved like a clip: first, and ticked.
	modal.addExtras(extras.map((x) => x.it), new Set(extras.filter((x) => x.rel >= REL.forHere / 2).map((x) => x.it.id)));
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

/** True for a note you write in: not a note an Obsi app or Web Clipper made, not a drawing (see isMadeNote). */
function writable(plugin: ClipsPlugin, f: TFile): boolean {
	return !isMadeNote(f.path, plugin.app.metadataCache.getFileCache(f)?.frontmatter);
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
			{ command: "↑↓", purpose: "move" },
			{ command: "↵", purpose: "save for it" },
			{ command: "esc", purpose: "close" },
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
	if (!noteNames) {
		// Built once, then kept until a note is made, renamed or deleted (see watchWritingNotes): a menu opens often.
		noteNames = new Map();
		for (const x of plugin.app.vault.getMarkdownFiles()) {
			const k = forTag(x.path).toLowerCase();
			if (k && !noteNames.has(k)) noteNames.set(k, x.basename);
		}
	}
	return noteNames.get(key) ?? tag.replace(/^#?for\//i, "").replace(/-/g, " ");
}

/** Each for/ key (lower case) to the name of a note it names. Null until it is needed, and after notes change. */
let noteNames: Map<string, string> | null = null;

/**
 * Keeps the notes highlights are saved for in step with the vault. A renamed note keeps its highlights: the for/
 * tags Clips keeps, the ones Gather marked done and the recent list follow it to its new name. Tags an Obsi app
 * wrote in a note are the app's to change.
 */
export function watchWritingNotes(plugin: ClipsPlugin): void {
	const vault = plugin.app.vault;
	plugin.registerEvent(vault.on("create", () => (noteNames = null)));
	plugin.registerEvent(vault.on("delete", () => (noteNames = null)));
	plugin.registerEvent(
		vault.on("rename", (f, old) => {
			noteNames = null;
			if (f instanceof TFile && f.extension === "md") forNoteRenamed(plugin, f.path, old);
		}),
	);
}

function forNoteRenamed(plugin: ClipsPlugin, path: string, old: string): void {
	let changed = false;
	const recent = renameRecent(plugin.settings.writingRecent, old, path);
	if (recent) {
		plugin.settings.writingRecent = recent;
		changed = true;
	}
	// Another note keeps the old name: the tags may be for that one, so they stay.
	const was = forTag(old).toLowerCase();
	const twin = !!was && plugin.app.vault.getMarkdownFiles().some((x) => x.path !== path && forTag(x.path).toLowerCase() === was);
	if (!twin) {
		for (const [id, st] of Object.entries(plugin.data.clips)) {
			const tags = st.tags ? renameForTags(st.tags, old, path) : null;
			const done = st.done ? renameForKeys(st.done, old, path) : null;
			if (!tags && !done) continue;
			plugin.store.setState(id, { ...st, ...(tags ? { tags } : {}), ...(done ? { done } : {}) });
			if (tags) plugin.store.refreshTags(id);
			changed = true;
		}
	}
	if (changed) plugin.saveSoon();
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
			// Saved for it again after Gather put it in: it waits again.
			const key = forTag(f.path).toLowerCase();
			for (const c of clips) {
				const st = plugin.store.state(c.id);
				if (st.done?.includes(key)) plugin.store.setState(c.id, { ...st, done: st.done.filter((k) => k !== key) });
			}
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
		if (fromNote.length) new Notice(`Saved for ${forName(plugin, fromNote[0])} in its note. Take it off with For in the Obsi app, or remove #${fromNote[0]} there.`);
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
		this.setPlaceholder("Find a note to write in");
		this.setInstructions([
			{ command: "↵", purpose: "open and gather" },
			{ command: MOD_ENTER, purpose: "open" },
			{ command: "esc", purpose: "close" },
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
		// On the phone there is no Ctrl+Enter: a ⋮ on the row opens the note without Gather.
		if (Platform.isMobile && m.item.path) {
			const path = m.item.path;
			rowMenu(el, [["Open without gathering", () => {
				this.close();
				void this.plugin.openNote(path);
			}]]);
		}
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
		(id) => plugin.store.state(id).done,
	);
	if (!items.length) return void new Notice("Nothing saved for a note yet. In an Obsi app, a highlight's ⋮ has For. Here, a clip's menu has Save for a note.");
	new WritingModal(plugin, items).open();
}

/** The clips saved for the note at `path` that are not in it yet. */
export function waitingHere(plugin: ClipsPlugin, path: string): Clip[] {
	return waitingFor(plugin.store.clips, path, (id) => !!plugin.store.state(id).arch, (id) => plugin.store.state(id).done);
}
