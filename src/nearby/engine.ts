// Follow the paragraph (was the Nearby plugin): the paragraph at the cursor, and your notes and words that fit
// it. The side bar shows them under the clips that fit the same paragraph. Nothing is read until the side bar
// follows a paragraph for the first time; then every note is read once, in small steps, and kept up to date.
import { MarkdownView, Notice, TFile, debounce, getAllTags, type CachedMetadata, type WorkspaceLeaf } from "obsidian";
import type ClipsPlugin from "../main";
import { headingAbove, paragraphAt, splitBlocks, type Block } from "./blocks";
import { NearIndex, type Hit, type NoteInfo } from "./index";
import { displayName, firstPicture, kindOf, pictureOf } from "./media";
import { clip, plain, terms } from "./text";
import { WordIndex, parseObsiVocabulary, wordFromNote, type RankedWord, type Word } from "./words";
import { NEAR_NOTE, NEAR_WORD } from "./settings";

/** What you write now: the paragraph at the cursor in the note you write in. */
export interface WriteContext {
	path: string;
	text: string;
	heading: string;
	linked: string[];
}

export interface NearResults {
	/** The paragraph, in a few words. */
	label: string;
	/** Your notes that fit (films, books and videos are clips, shown above them). */
	notes: Hit[];
	words: RankedWord[];
	/** The word keys of the paragraph, for the highlight. */
	keys: string[];
}

/** A word list file of the Obsi apps. */
const OBSI_VOCAB = /(^|\/)Sync\/vocabulary-[^/]+\.json$/;
/** Notes bigger than this are skipped: a whole book in one note is read by ObsiRead, not here. */
const MAX_BYTES = 3_000_000;

/** "word, vocab" to ["word", "vocab"]. */
export function wordTags(s: string): string[] {
	return s
		.split(/[,\s]+/)
		.map((t) => t.trim().replace(/^#/, "").toLowerCase())
		.filter(Boolean);
}

/** One int8 per number: the meaning model's floats are between -1 and 1. */
export function toBytes(f: Float32Array): Int8Array {
	const b = new Int8Array(f.length);
	for (let i = 0; i < f.length; i++) b[i] = Math.round(f[i] * 127);
	return b;
}

export class NearbyEngine {
	index = new NearIndex();
	words = new WordIndex();
	progress = { done: 0, total: 0, ready: false, started: false };
	context: WriteContext | null = null;
	results: NearResults | null = null;
	private lastLeaf: WorkspaceLeaf | null = null;
	private timer = 0;
	private warmTimer = 0;
	private wordJob = 0;
	private listening = false;
	private templates = "";
	/** Runs after each change of the results (the side bar redraws). */
	onChange: () => void = () => undefined;

	constructor(private plugin: ClipsPlugin) {}

	private get app() {
		return this.plugin.app;
	}

	private get s() {
		return this.plugin.settings.nearby;
	}

	get showNotes(): boolean {
		return this.s.notes;
	}

	stop() {
		window.clearTimeout(this.timer);
		window.clearTimeout(this.warmTimer);
		window.clearTimeout(this.wordJob);
	}

	/** Reads the vault the first time it is asked for. */
	start() {
		if (this.progress.started) return;
		this.progress.started = true;
		void this.build();
	}

	// ---- The index

	private skip(path: string): boolean {
		if (path.startsWith(this.app.vault.configDir + "/")) return true;
		// Drawings keep their picture as text: nothing to read.
		if (path.endsWith(".excalidraw.md")) return true;
		const under = (f: string) => !!f && (path === f || path.startsWith(f + "/"));
		return under(this.templates) || this.s.skip.some(under);
	}

	private async readTemplatesFolder() {
		try {
			const raw = await this.app.vault.adapter.read(`${this.app.vault.configDir}/templates.json`);
			const folder = (JSON.parse(raw) as { folder?: unknown }).folder;
			this.templates = typeof folder === "string" ? folder.trim().replace(/^\/+|\/+$/g, "") : "";
		} catch {
			this.templates = "";
		}
	}

	private noteInfo(f: TFile, cache: CachedMetadata | null, text: string): NoteInfo {
		const fm = cache?.frontmatter;
		const tags = cache ? (getAllTags(cache) ?? []) : [];
		const al: unknown = fm?.aliases ?? fm?.alias;
		const aliases = (Array.isArray(al) ? al : typeof al === "string" ? [al] : []).filter((x): x is string => typeof x === "string");
		return { path: f.path, title: f.basename, name: displayName(f.basename, fm), kind: kindOf(fm, tags, f.path), picture: pictureOf(fm) || firstPicture(text), aliases, tags, word: this.isWordNote(cache) };
	}

	/** A word kept as a note: it has one of the word tags, or a "word" property. */
	private isWordNote(cache: CachedMetadata | null): boolean {
		if (!cache) return false;
		if (typeof cache.frontmatter?.word === "string") return true;
		const want = wordTags(this.s.wordTag);
		return want.length > 0 && (getAllTags(cache) ?? []).some((t) => want.includes(t.toLowerCase().replace(/^#/, "")));
	}

	/** A clip note is read by Clips already: its clips show above, so it is not a note that fits. */
	private isClipNote(path: string): boolean {
		return !!this.plugin.store.byPath.get(path)?.length;
	}

	private indexFile(f: TFile, text: string, cache: CachedMetadata | null) {
		if (this.skip(f.path) || text.length > MAX_BYTES || this.isClipNote(f.path)) {
			this.index.remove(f.path);
			return;
		}
		this.index.set(this.noteInfo(f, cache, text), splitBlocks(text));
	}

	/** Reads every note once, in small steps so Obsidian stays quick, then keeps up with each change. */
	async build() {
		await this.readTemplatesFolder();
		this.index.clear();
		const files = this.app.vault.getMarkdownFiles().filter((f) => !this.skip(f.path) && f.stat.size <= MAX_BYTES);
		this.progress = { done: 0, total: files.length, ready: false, started: true };
		this.onChange();
		for (let i = 0; i < files.length; i += 40) {
			for (const f of files.slice(i, i + 40)) {
				try {
					this.indexFile(f, await this.app.vault.cachedRead(f), this.app.metadataCache.getFileCache(f));
				} catch {
					// A note that cannot be read is left out.
				}
				this.progress.done++;
			}
			if (i % 400 === 0) this.onChange();
			await new Promise((r) => window.setTimeout(r, 0));
		}
		this.progress.ready = true;
		if (!this.listening) this.listen();
		await this.loadWords();
		this.warm();
		this.refresh(true);
	}

	private listen() {
		this.listening = true;
		const p = this.plugin;
		const later = debounce(() => this.refresh(true), 800, true);
		p.registerEvent(
			this.app.metadataCache.on("changed", (f, data, cache) => {
				if (f.extension !== "md") return;
				this.indexFile(f, data, cache);
				this.warmSoon();
				if (this.isWordNote(cache) || this.words.all.some((w) => w.path === f.path)) this.wordsSoon();
				if (f.path !== this.context?.path) later();
			}),
		);
		p.registerEvent(
			this.app.vault.on("delete", (f) => {
				if (!(f instanceof TFile)) return;
				this.index.remove(f.path);
				if (OBSI_VOCAB.test(f.path) || this.words.all.some((w) => w.path === f.path)) this.wordsSoon();
				later();
			}),
		);
		p.registerEvent(
			this.app.vault.on("rename", (f, old) => {
				if (!(f instanceof TFile)) return;
				this.index.remove(old);
				if (f.extension === "md") void this.app.vault.cachedRead(f).then((t) => this.indexFile(f, t, this.app.metadataCache.getFileCache(f)));
				later();
			}),
		);
		const vocab = (f: unknown) => {
			if (f instanceof TFile && OBSI_VOCAB.test(f.path)) this.wordsSoon();
		};
		p.registerEvent(this.app.vault.on("modify", vocab));
		p.registerEvent(this.app.vault.on("create", vocab));
		// The meaning model came: give the pieces their meaning.
		p.registerEvent(p.meaning.on("state", () => this.warmSoon()));
	}

	/** After a change to the settings that decide what is read. */
	async rebuild() {
		if (!this.progress.started) return;
		await this.build();
	}

	// ---- Words

	private wordsSoon() {
		window.clearTimeout(this.wordJob);
		this.wordJob = window.setTimeout(() => void this.loadWords().then(() => this.refresh(true)), 1500);
	}

	async loadWords() {
		const list: Word[] = [];
		if (this.s.words) {
			for (const f of this.app.vault.getMarkdownFiles()) {
				const cache = this.app.metadataCache.getFileCache(f);
				if (!this.isWordNote(cache)) continue;
				try {
					list.push(wordFromNote(f.path, f.basename, await this.app.vault.cachedRead(f), cache?.frontmatter));
				} catch {
					// Left out.
				}
			}
			if (this.s.obsiWords) {
				const texts: string[] = [];
				for (const f of this.app.vault.getFiles()) {
					if (!OBSI_VOCAB.test(f.path)) continue;
					try {
						texts.push(await this.app.vault.cachedRead(f));
					} catch {
						// Left out.
					}
				}
				list.push(...parseObsiVocabulary(texts, this.s.knownWords));
			}
		}
		this.words.set(list);
		this.warmSoon();
	}

	// ---- Meaning (Clips' own model, when it is on this device)

	private get model() {
		const m = this.plugin.meaning;
		return this.s.meaning && m.ready ? m : null;
	}

	private warmSoon() {
		if (!this.model) return;
		window.clearTimeout(this.warmTimer);
		this.warmTimer = window.setTimeout(() => this.warm(), 1000);
	}

	/** Gives each piece and word its meaning, 300 at a time, so Obsidian never stalls. */
	private warm() {
		window.clearTimeout(this.warmTimer);
		const model = this.model;
		if (!model) return;
		for (let i = 0; i < this.words.size; i++) {
			if (this.words.hasMeaning(i)) continue;
			const v = model.embed(this.words.textFor(i));
			this.words.setMeaning(i, v ? toBytes(v) : null);
		}
		const it = this.index.missingMeaning();
		let total = 0;
		const step = () => {
			const m = this.model;
			if (!m) return;
			let n = 0;
			for (let r = it.next(); !r.done; r = it.next()) {
				const v = m.embed(r.value.text);
				if (v) this.index.setMeaning(r.value.key, toBytes(v));
				if (++n >= 300) break;
			}
			total += n;
			if (n >= 300) this.warmTimer = window.setTimeout(step, 20);
			else if (total >= 300) this.refresh(true);
		};
		this.warmTimer = window.setTimeout(step, 50);
	}

	// ---- What you write, and what fits it

	/** The editor said something changed: read the paragraph again soon. */
	edited(typed: boolean) {
		if (!this.progress.started) return;
		window.clearTimeout(this.timer);
		this.timer = window.setTimeout(() => this.refresh(), typed ? this.s.wait * 1000 : 350);
	}

	/** The Markdown editor you write in: the active one, else the last one you used. */
	editorView(): MarkdownView | null {
		const active = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (active) {
			this.lastLeaf = active.leaf;
			return active;
		}
		const v = this.lastLeaf?.view;
		return v instanceof MarkdownView && this.lastLeaf?.parent ? v : null;
	}

	private readContext(): WriteContext | null {
		const view = this.editorView();
		const file = view?.file;
		if (!view || !file || view.getMode() !== "source") return this.context;
		const ed = view.editor;
		const lines = ed.getValue().split("\n");
		const at = ed.getCursor().line;
		const p = paragraphAt(lines, at);
		const heading = headingAbove(lines, p.from);
		const linked: string[] = [];
		for (const m of p.text.matchAll(/\[\[([^\]|#]+)(?:[#|][^\]]*)?\]\]/g)) {
			const dest = this.app.metadataCache.getFirstLinkpathDest(m[1].trim(), file.path);
			if (dest) linked.push(dest.path);
		}
		for (const m of p.text.matchAll(/\]\(([^)\s]+\.md)\)/g)) {
			const dest = this.app.metadataCache.getFirstLinkpathDest(decodeURIComponent(m[1]), file.path);
			if (dest) linked.push(dest.path);
		}
		return { path: file.path, text: p.text, heading, linked };
	}

	/** The paragraph with its heading, as the clips are matched to it. Empty when there is none. */
	query(): string {
		const c = this.context;
		if (!c || !c.text.trim()) return "";
		return c.heading ? c.heading + "\n" + c.text : c.text;
	}

	/** Reads the paragraph again and finds what fits. [force]: even when the paragraph did not change. */
	refresh(force = false) {
		const c = this.readContext();
		const same = c && this.context && c.path === this.context.path && c.text === this.context.text && c.linked.join() === this.context.linked.join();
		this.context = c;
		if (same && !force) return;
		if (!this.progress.ready || !c || !c.text.trim()) {
			this.results = null;
			this.onChange();
			return;
		}
		const q = this.query();
		const model = this.model;
		const meaning = model ? model.embed(q) : null;
		const found = this.index.query({
			text: q,
			from: c.path,
			linked: c.linked,
			limit: 12,
			kinds: new Set(this.s.kinds),
			meaning,
			near: NEAR_NOTE[this.s.near],
		});
		const words = this.s.words ? this.words.rank(c.text, meaning, 12, NEAR_WORD[this.s.near]) : [];
		this.results = { label: clip(c.text.replace(/\s+/g, " "), 60), notes: found.slice(0, Math.max(4, this.s.cards)), words, keys: terms(plain(q)) };
		this.onChange();
	}

	// ---- Using a result

	private fileOf(path: string): TFile | null {
		const f = this.app.vault.getAbstractFileByPath(path);
		return f instanceof TFile ? f : null;
	}

	/** A link to the note, or to the piece when it has a block id, the way your settings write links. */
	linkTo(path: string, block: Block | null, from: string): string {
		const f = this.fileOf(path);
		if (!f) return "";
		const sub = block?.blockId ? "#^" + block.blockId : "";
		return this.app.fileManager.generateMarkdownLink(f, from, sub, sub ? f.basename : undefined);
	}

	/** The text as dragged or put in: a link, or a quote on lines of its own with its link under it. */
	markdownFor(hit: Hit, block: Block | null, asQuote: boolean, from: string): string {
		const link = this.linkTo(hit.note.path, block, from);
		if (!asQuote || !block) return link;
		const body = block.text.split(/\n+/).map((l) => "> " + l.trim()).join("\n");
		return `${body}\n>\n> ${link}`;
	}

	private put(text: string, ownLines: boolean): boolean {
		const view = this.editorView();
		if (!view || !text) {
			new Notice("Click in the note you write first.");
			return false;
		}
		const ed = view.editor;
		const cur = ed.getCursor("from");
		const line = ed.getLine(cur.line);
		let out = text;
		if (ownLines) {
			const before = line.slice(0, cur.ch).trim() ? "\n\n" : "";
			out = before + text + "\n";
		} else {
			const prev = line.charAt(cur.ch - 1);
			if (prev && !/[\s([{"'“]/.test(prev)) out = " " + out;
		}
		ed.replaceSelection(out);
		this.app.workspace.setActiveLeaf(view.leaf, { focus: true });
		ed.focus();
		return true;
	}

	insertLink(hit: Hit, block: Block | null = null) {
		this.put(this.markdownFor(hit, block, false, this.editorView()?.file?.path ?? ""), false);
	}

	insertQuote(hit: Hit, block: Block | null) {
		this.put(this.markdownFor(hit, block, true, this.editorView()?.file?.path ?? ""), true);
	}

	insertWord(w: Word) {
		this.put(w.word, false);
	}

	async openNote(hit: Hit, block: Block | null, newTab: boolean) {
		const f = this.fileOf(hit.note.path);
		if (!f) return;
		const leaf = this.app.workspace.getLeaf(newTab ? "tab" : false);
		await leaf.openFile(f, { eState: block ? { line: block.line } : undefined, active: true });
	}
}
