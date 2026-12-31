// What the apps learned, inside Obsidian: knowledge records as rows in Find and cite, "Everything about" a person
// or idea, and Ask. The logic is in knowledge.ts and ask.ts; this file only reads the vault and draws.
import { FuzzySuggestModal, Modal, Notice, Platform, SuggestModal, TFile, setIcon, type Editor, type FuzzyMatch } from "obsidian";
import type ClipsPlugin from "./main";
import type { FindItem, FindMode } from "./find";
import { citeLine, citeQuote, entityKind, hubAt, entriesOf, everythingAbout, KIND_ICON, KIND_NAME, momentText, sourceLabel, titleOf, wikiLink, withoutKnownQuotes, type EntityHub, type KEntry, type KRecord, type KRef } from "./knowledge";
import { answerKey, askPrompt, ASK_SYSTEM, Bm25, citedNumbers, docsOf, keepAnswer, lookup, recentAnswers, resolveRef, retrieve, type Answer, type NoteTake } from "./ask";
import { insertAtCursor } from "./insert";
import { ENTITY_KINDS } from "./analysis";
import { clip as cut, plural } from "./text";
import { rowMenu } from "./rowMenu";
import { jumpOpen, jumpRow, pickerKeys } from "./jump";
import { backOnClose } from "./focus";

export const KR_PROVIDER = "kr";
export const KR_ENTITY = "kr-entity";
export const ASK_PROVIDER = "ask";

export const KR_KEYS: Partial<Record<FindMode, string>> = { enter: "cite", mod: "copy" };
export const KR_ENTITY_KEYS: Partial<Record<FindMode, string>> = { enter: "show everything", shift: "cite about line" };
export const ASK_KEYS: Partial<Record<FindMode, string>> = { enter: "ask" };

// ---------------------------------------------------------------------------
// Citing
// ---------------------------------------------------------------------------

/** The note a record's cites link to: the item's own note, else its analysis note. "" when neither is there. */
function noteOf(plugin: ClipsPlugin, rec: KRecord): TFile | null {
	const vault = plugin.app.vault;
	const own = rec.source.note ? vault.getFileByPath(rec.source.note) : null;
	if (own) return own;
	const a = rec.source.note ? plugin.analysis.forNote(rec.source.note)?.path : undefined;
	return a ? vault.getFileByPath(a) : null;
}

/** A link to a note, the way your settings write links, with `text` shown. Plain text when the note is not there. */
function linkTo(plugin: ClipsPlugin, f: TFile | null, fromPath: string, text: string, fallbackPath = ""): string {
	if (f) return plugin.app.fileManager.generateMarkdownLink(f, fromPath, undefined, text);
	return fallbackPath ? wikiLink(fallbackPath, text) : text;
}

/** One thing from a record as Markdown: a quote on lines of its own, anything else as a sentence with its source. */
export function citeEntry(plugin: ClipsPlugin, e: KEntry, fromPath: string, inline = false): string {
	const link = linkTo(plugin, noteOf(plugin, e.rec), fromPath, titleOf(e.rec));
	const moment = momentText(e.rec, e.at, e.part);
	if (e.kind !== "quote") return citeLine(e.title, link, moment);
	return inline ? citeLine(`“${e.title}”`, link, moment) : citeQuote(e.title, link, moment);
}

function editorNow(plugin: ClipsPlugin): { editor: Editor; path: string } | null {
	const view = plugin.target.view();
	return view?.file ? { editor: view.editor, path: view.file.path } : null;
}

/** Puts text in the note you write, on lines of its own. */
function putText(plugin: ClipsPlugin, text: string, editor?: Editor): boolean {
	const ed = editor ?? editorNow(plugin)?.editor;
	if (!ed) {
		new Notice("Open the note you write in first.");
		return false;
	}
	plugin.target.focus();
	insertAtCursor(ed, text);
	return true;
}

async function copyText(text: string): Promise<void> {
	try {
		await navigator.clipboard.writeText(text);
		new Notice("Copied.");
	} catch {
		new Notice("Could not copy.");
	}
}

// ---------------------------------------------------------------------------
// Find and cite rows
// ---------------------------------------------------------------------------

/** Each row's words in lower case, made once, for a quick first check before the full match. */
const hays = new WeakMap<FindItem, string>();

/** True when every word of the search could match the row: each word's first letters are somewhere in it. */
export function mayMatch(item: FindItem, words: string[]): boolean {
	const hay = hays.get(item);
	if (hay === undefined) return true;
	return words.every((w) => hay.includes(w.slice(0, 3)));
}

let built: { key: string; items: { item: FindItem; provider: string }[] } | null = null;

/** The current note's path, at the moment you cite. */
const fromPath = (plugin: ClipsPlugin) => plugin.target.file()?.path ?? "";

function entryItem(plugin: ClipsPlugin, e: KEntry): FindItem {
	const rec = e.rec;
	const item: FindItem = {
		id: `kr:${rec.id}:${e.kind}:${String(e.ref.i)}`,
		icon: KIND_ICON[e.kind],
		kind: KIND_NAME[e.kind],
		title: e.title,
		text: [e.text, rec.source.author, rec.source.channel].filter(Boolean).join(" "),
		source: sourceLabel(rec, e.where),
		date: rec.updatedAt || undefined,
		tags: rec.tags,
		paths: [rec.source.note],
		group: titleOf(rec),
		cite: (editor, mode) => {
			const text = citeEntry(plugin, e, fromPath(plugin));
			if (mode === "mod") void copyText(text);
			else putText(plugin, text, editor);
		},
		block: (from) => citeEntry(plugin, e, from),
	};
	hays.set(item, [item.title, item.text, item.source].join(" ").toLowerCase());
	return item;
}

function hubItem(plugin: ClipsPlugin, h: EntityHub): FindItem {
	const kind = ENTITY_KINDS.find((k) => k.id === entityKind(h.kind))?.name ?? "Idea";
	const item: FindItem = {
		id: `kr-entity:${h.keys[0]}`,
		icon: kind === "Person" ? "user-round" : kind === "Place" ? "map-pin" : kind === "Work" ? "book" : "lightbulb",
		kind,
		title: h.about ? `${h.name}: ${h.about}` : h.name,
		text: h.keys.join(" "),
		source: `${kind} · in ${plural(h.mentions.length, "item")}`,
		date: Math.max(...h.mentions.map((m) => m.rec.updatedAt)) || undefined,
		paths: [h.note, ...h.mentions.map((m) => m.rec.source.note)].filter(Boolean),
		cite: (editor, mode) => {
			if (mode === "shift") {
				const first = h.mentions[0];
				const f = h.note ? plugin.app.vault.getFileByPath(h.note) : null;
				const link = f ? linkTo(plugin, f, fromPath(plugin), h.name) : linkTo(plugin, noteOf(plugin, first.rec), fromPath(plugin), titleOf(first.rec));
				putText(plugin, citeLine(f ? h.about || h.name : `${h.name}: ${h.about}`, link, ""), editor);
			} else new EverythingModal(plugin, h).open();
		},
	};
	hays.set(item, [item.title, item.text].join(" ").toLowerCase());
	return item;
}

/**
 * Every record's claims, quotes, part digests and section summaries, and every person and idea, as rows. Quotes
 * that are one of your highlights from the same item are left out: the highlight shows. Built once per change.
 */
export function knowledgeItems(plugin: ClipsPlugin): { item: FindItem; provider: string }[] {
	const k = plugin.knowledge;
	if (!k.ready || !k.size) return [];
	const key = `${k.version}:${plugin.store.clips.length}`;
	if (built?.key === key) return built.items;
	const items: { item: FindItem; provider: string }[] = [];
	for (const rec of k.records()) {
		const mine = (plugin.store.byPath.get(rec.source.note) ?? []).map((c) => c.text);
		for (const e of withoutKnownQuotes(entriesOf(rec), mine)) items.push({ item: entryItem(plugin, e), provider: KR_PROVIDER });
	}
	for (const h of k.hubs()) items.push({ item: hubItem(plugin, h), provider: KR_ENTITY });
	built = { key, items };
	return items;
}

/** The row that asks: shown first in Find and cite when AI is set up and you typed a question. */
export function askItem(plugin: ClipsPlugin, question: string): FindItem {
	return {
		id: "ask:" + question,
		icon: "message-circle-question",
		kind: "Ask",
		title: "Ask: " + question.trim(),
		source: plugin.knowledge.size ? `Answers from ${plural(plugin.knowledge.size, "item")} the apps analysed, with sources` : "Answers from what the apps analysed, with sources",
		cite: () => new AskModal(plugin, question).open(),
	};
}

// ---------------------------------------------------------------------------
// Everything about a person, place or idea
// ---------------------------------------------------------------------------

interface AboutRow {
	entry: KEntry;
	rec: KRecord;
}

export class EverythingModal extends SuggestModal<AboutRow> {
	private rows: AboutRow[] = [];
	/** The note you write, in lower case, to mark what is already in it. */
	private noteText = "";

	constructor(
		private plugin: ClipsPlugin,
		private hub: EntityHub,
	) {
		super(plugin.app);
		backOnClose(this);
		this.modalEl.addClass("oc-suggest", "oc-find");
		this.limit = 300;
		const groups = everythingAbout(hub);
		for (const g of groups) {
			if (g.about) this.rows.push({ entry: g.about, rec: g.rec });
			for (const e of [...g.quotes, ...g.claims]) this.rows.push({ entry: e, rec: g.rec });
		}
		this.setPlaceholder(`Everything about ${hub.name}: ${plural(this.rows.length, "line")} from ${plural(groups.length, "item")}`);
		this.emptyStateText = `Nothing about ${hub.name} has these words. Clear the search to see all of it.`;
		this.noteText = (plugin.target.view()?.editor.getValue() ?? "").toLowerCase();
		const mod = Platform.isMacOS ? "cmd" : "ctrl";
		this.setInstructions(
			pickerKeys("cite", [
				{ command: "shift ↵", purpose: "cite all shown" },
				{ command: `${mod} ↵`, purpose: hub.note ? "open the note" : "copy" },
			]),
		);
		this.scope.register(["Shift"], "Enter", (e) => {
			e.preventDefault();
			this.close();
			this.citeAll();
			return false;
		});
		this.scope.register(["Mod"], "Enter", (e) => {
			e.preventDefault();
			const row = this.current();
			this.close();
			if (hub.note && plugin.app.vault.getFileByPath(hub.note)) void plugin.app.workspace.openLinkText(hub.note, "", false);
			else if (row) void copyText(citeEntry(plugin, row.entry, fromPath(plugin)));
			return false;
		});
	}

	private shown: AboutRow[] = [];

	private current(): AboutRow | undefined {
		const chooser = (this as unknown as { chooser?: { values?: AboutRow[]; selectedItem?: number } }).chooser;
		return chooser?.values?.[chooser.selectedItem ?? 0];
	}

	getSuggestions(query: string): AboutRow[] {
		const q = query.trim().toLowerCase();
		this.shown = q ? this.rows.filter((r) => (r.entry.title + " " + titleOf(r.rec)).toLowerCase().includes(q)) : this.rows;
		return this.shown;
	}

	renderSuggestion(r: AboutRow, el: HTMLElement) {
		el.addClass("oc-sugg");
		el.createDiv({ cls: "oc-sugg-text", text: cut(r.entry.title, 400) });
		const meta = el.createDiv({ cls: "oc-meta" });
		const src = meta.createSpan({ cls: "oc-src" });
		setIcon(src.createSpan({ cls: "oc-src-icon", attr: { "aria-label": KIND_NAME[r.entry.kind] } }), KIND_ICON[r.entry.kind]);
		src.createSpan({ text: sourceLabel(r.rec, r.entry.where) });
		if (this.inNote(r)) meta.createSpan({ cls: "oc-used is-used", text: "In this note" });
		if (Platform.isMobile) rowMenu(el, [["Copy", () => void copyText(citeEntry(this.plugin, r.entry, fromPath(this.plugin)))]]);
	}

	onChooseSuggestion(r: AboutRow) {
		putText(this.plugin, citeEntry(this.plugin, r.entry, fromPath(this.plugin)));
	}

	/** True when the note you write already has these words (its first 60 letters). */
	private inNote(r: AboutRow): boolean {
		const words = r.entry.title.trim().toLowerCase().slice(0, 60);
		return words.length >= 12 && this.noteText.includes(words);
	}

	/** Every row shown, grouped by item under the person's name. */
	private citeAll() {
		const from = fromPath(this.plugin);
		const out: string[] = [];
		let last: KRecord | null = null;
		for (const r of this.shown) {
			if (r.rec !== last) {
				out.push(`**${titleOf(r.rec)}**`);
				last = r.rec;
			}
			out.push(citeEntry(this.plugin, r.entry, from));
		}
		if (out.length) putText(this.plugin, out.join("\n\n"));
	}
}

/** Picks a person, place or idea from every record, then shows everything about them. */
export function pickEverything(plugin: ClipsPlugin): void {
	const hubs = plugin.knowledge.hubs();
	if (!hubs.length) return void new Notice("No people or ideas yet. Analyze a book, video or lesson in ObsiTube, ObsiRead or ObsiLearn and they show here.");
	// A name selected in the note: go straight to it.
	const ed = plugin.target.view()?.editor;
	const named = ed?.getSelection().trim() ? hubUnderCursor(plugin, ed) : null;
	if (named) return void new EverythingModal(plugin, named).open();
	new HubPicker(plugin, hubs).open();
}

/** The person, place or idea the selection or the word under the cursor names. */
export function hubUnderCursor(plugin: ClipsPlugin, editor: Editor): EntityHub | null {
	const k = plugin.knowledge;
	if (!k.ready || !k.size) return null;
	const cur = editor.getCursor();
	const range = editor.wordAt(cur);
	const word = range ? editor.getRange(range.from, range.to) : "";
	return hubAt(k.hubs(), editor.getSelection().slice(0, 200), editor.getLine(cur.line), word);
}

class HubPicker extends FuzzySuggestModal<EntityHub> {
	constructor(
		private plugin: ClipsPlugin,
		private hubs: EntityHub[],
	) {
		super(plugin.app);
		backOnClose(this);
		this.setPlaceholder("Everything about a person, place or idea");
		this.emptyStateText = "No person, place or idea by that name in what the apps analysed.";
		this.setInstructions(pickerKeys("show everything"));
	}

	getItems(): EntityHub[] {
		return this.hubs;
	}

	getItemText(h: EntityHub): string {
		return [h.name, ...h.keys.slice(1)].join(" · ");
	}

	renderSuggestion(m: FuzzyMatch<EntityHub>, el: HTMLElement) {
		const h = m.item;
		el.createDiv({ text: h.name });
		const kind = ENTITY_KINDS.find((k) => k.id === entityKind(h.kind))?.name ?? "Idea";
		el.createDiv({ cls: "oc-meta", text: `${kind} · in ${plural(h.mentions.length, "item")}${h.about ? " · " + cut(h.about, 90) : ""}` });
	}

	onChooseItem(h: EntityHub) {
		new EverythingModal(this.plugin, h).open();
	}
}

// ---------------------------------------------------------------------------
// Ask
// ---------------------------------------------------------------------------

let askIndex: { key: string; bm: Bm25 } | null = null;

/** Takes on clips from analysis notes, for items with no record. */
function noteTakes(plugin: ClipsPlugin): NoteTake[] {
	const out: NoteTake[] = [];
	for (const c of plugin.store.clips) {
		const take = c.analysis?.take;
		const p = c.places[0];
		if (!take || !p || plugin.knowledge.forNote(p.path)) continue;
		out.push({ id: c.id, take, text: c.text, label: c.source + (p.where ? " · " + p.where : "") });
	}
	return out;
}

function indexNow(plugin: ClipsPlugin): Bm25 {
	const takes = noteTakes(plugin);
	const key = `${plugin.knowledge.version}:${takes.length}:${plugin.store.clips.length}`;
	if (askIndex?.key !== key) askIndex = { key, bm: new Bm25(docsOf(plugin.knowledge.records(), takes)) };
	return askIndex.bm;
}

/** A source under an answer: where from, its words, and its cite. */
interface Source {
	label: string;
	text: string;
	/** Inline: on one line, for the list under an answer. */
	cite: (from: string, inline?: boolean) => string;
}

function sourceOf(plugin: ClipsPlugin, ref: KRef): Source | null {
	if (ref.r.startsWith("clip:")) {
		const c = plugin.store.byId.get(ref.r.slice(5));
		const p = c?.places[0];
		if (!c || !p || !c.analysis?.take) return null;
		const take = c.analysis.take;
		return {
			label: c.source + (p.where ? " · " + p.where : ""),
			text: take,
			cite: (from) => {
				const f = plugin.app.vault.getFileByPath(p.path);
				const link = f ? plugin.app.fileManager.generateMarkdownLink(f, from, p.blockId ? "#^" + p.blockId : undefined, c.source) : c.source;
				return citeLine(take, link, p.where);
			},
		};
	}
	const got = resolveRef(ref, (id) => plugin.knowledge.byId(id));
	if (!got) return null;
	return { label: got.label, text: got.entry.title, cite: (from, inline) => citeEntry(plugin, got.entry, from, inline) };
}

export class AskModal extends Modal {
	private input!: HTMLInputElement;
	private out!: HTMLElement;
	private answer: Answer | null = null;
	private sources: Source[] = [];
	private nums: number[] = [];
	private busy = false;

	constructor(
		private plugin: ClipsPlugin,
		private question = "",
	) {
		super(plugin.app);
		backOnClose(this);
		this.modalEl.addClass("oc-ask");
	}

	onOpen() {
		this.setTitle("Ask");
		const row = this.contentEl.createDiv({ cls: "oc-ask-row" });
		this.input = row.createEl("input", { type: "text", cls: "oc-ask-input", attr: { placeholder: "Ask about what you read and watched", "aria-label": "Your question" } });
		this.input.value = this.question;
		const go = row.createEl("button", { text: "Ask", cls: "mod-cta" });
		go.addEventListener("click", () => void this.run());
		this.input.addEventListener("keydown", (e) => {
			if (e.key === "Enter" && !e.isComposing && !e.ctrlKey && !e.metaKey) {
				e.preventDefault();
				void this.run();
			}
		});
		this.out = this.contentEl.createDiv({ cls: "oc-ask-out" });
		// The same keys as the other pickers, in Obsidian's footer.
		const mod = Platform.isMacOS ? "cmd" : "ctrl";
		const keys = this.modalEl.createDiv({ cls: "prompt-instructions oc-ask-keys" });
		for (const [command, purpose] of [["↵", "to ask"], [`${mod} ↵`, "to insert the answer with sources"], ["esc", "to dismiss"]]) {
			const i = keys.createDiv({ cls: "prompt-instruction" });
			i.createSpan({ cls: "prompt-instruction-command", text: command });
			i.createSpan({ text: purpose });
		}
		this.scope.register(["Mod"], "Enter", (e) => {
			e.preventDefault();
			this.insertAll();
			return false;
		});
		if (this.question.trim()) void this.run();
		else {
			this.showRecent();
			this.input.focus();
		}
	}

	/** Questions you asked before: one tap shows the kept answer again, nothing sent. */
	private showRecent() {
		const recent = recentAnswers(this.plugin.data.asks);
		if (!recent.length) {
			this.status(this.plugin.knowledge.size ? `Ask about ${plural(this.plugin.knowledge.size, "item")} the apps analysed. "Who is…" and "which book mentions…" need no AI.` : "No records yet. Analyze a book, video or lesson in an Obsi app, then ask about it here.");
			return;
		}
		this.out.empty();
		this.out.createDiv({ cls: "oc-ask-head", text: "Asked before" });
		const list = this.out.createDiv({ cls: "oc-ask-recent" });
		for (const a of recent) {
			const row = list.createEl("button", { cls: "oc-ask-past", attr: { "aria-label": `Show the answer to: ${a.q}` } });
			jumpRow(row, a.q, true);
			row.createSpan({ text: a.q });
			row.createSpan({ cls: "oc-meta", text: new Date(a.t).toLocaleDateString() });
			row.addEventListener("click", () => {
				this.input.value = a.q;
				this.show({ text: a.a, sources: a.s, ai: true }, `Asked on ${new Date(a.t).toLocaleDateString()}. Nothing was sent.`);
			});
		}
	}

	/** Puts the answer and its sources in the note, the same as the button. */
	private insertAll() {
		if (!this.answer || !this.sources.length) return void new Notice("Ask first, then this puts the answer in your note.");
		if (putText(this.plugin, this.markdown(this.nums))) this.close();
	}

	private status(text: string) {
		this.out.empty();
		this.out.createDiv({ cls: "oc-ask-status", text });
	}

	private async run() {
		const q = this.input.value.trim();
		if (!q || this.busy) return;
		this.busy = true;
		try {
			await this.answerIt(q);
		} finally {
			this.busy = false;
		}
	}

	private async answerIt(q: string) {
		const plugin = this.plugin;
		const k = plugin.knowledge;
		const recs = k.records();
		// 1. A lookup: no AI.
		const quick = lookup(q, k.hubs(), recs);
		if (quick) return this.show(quick, "Found in your records. No AI used.");
		// 2. Local search.
		const hits = retrieve(q, indexNow(plugin), k.hubs(), recs);
		if (!hits.length) return this.status(recs.length ? "Nothing in your records answers this. Try other words." : "No records yet. Analyze a book, video or lesson in an Obsi app first.");
		const { user, used } = askPrompt(q, hits);
		const key = answerKey(q, used, (id) => k.byId(id));
		const kept = plugin.data.asks[key];
		if (kept) return this.show({ text: kept.a, sources: kept.s, ai: true }, `Answered before, on ${new Date(kept.t).toLocaleDateString()}. Nothing was sent.`);
		const refs = used.map((h) => h.doc.ref);
		if (!plugin.ai.usable()) return this.show({ text: "AI is not set up, so here is what comes closest in your records.", sources: refs, ai: false }, "");
		// 3. AI, with only these snippets.
		this.status(`Asking AI with ${plural(used.length, "snippet")}…`);
		const text = await plugin.ai.ask(ASK_SYSTEM, user, 400);
		if (!text) return this.show({ text: `AI did not answer${plugin.ai.lastError ? ": " + plugin.ai.lastError : "."} Check AI in Clips settings, or ask again. Here is what comes closest.`, sources: refs, ai: false }, "");
		const answer: Answer = { text, sources: refs, ai: true };
		keepAnswer(plugin.data.asks, key, { q, a: text, s: refs, t: Date.now() });
		plugin.saveSoon();
		this.show(answer, `Answered by AI from ${plural(used.length, "snippet")} of your records.`);
	}

	private show(a: Answer, note: string) {
		this.answer = a;
		this.sources = [];
		const nums: number[] = [];
		this.nums = nums;
		const noteText = (this.plugin.target.view()?.editor.getValue() ?? "").toLowerCase();
		a.sources.forEach((ref, n) => {
			const s = sourceOf(this.plugin, ref);
			if (s) {
				this.sources.push(s);
				nums.push(n + 1);
			}
		});
		this.out.empty();
		if (note) this.out.createDiv({ cls: "oc-ask-status", text: note });
		const p = this.out.createEl("p", { cls: "oc-ask-answer" });
		// [n] shown as a small number, the source it names below.
		for (const piece of a.text.split(/(\[\d+\])/)) {
			const m = /^\[(\d+)\]$/.exec(piece);
			if (m) p.createEl("sup", { cls: "oc-ask-ref", text: m[1] });
			else p.appendText(piece);
		}
		if (this.sources.length) {
			this.out.createDiv({ cls: "oc-ask-head", text: "Sources" });
			const list = this.out.createDiv({ cls: "oc-ask-sources" });
			this.sources.forEach((s, i) => {
				const row = list.createDiv({ cls: "oc-ask-source" });
				jumpRow(row, s.text);
				row.createSpan({ cls: "oc-ask-num", text: String(nums[i]) });
				const body = row.createDiv({ cls: "oc-ask-body" });
				body.createDiv({ cls: "oc-ask-text", text: cut(s.text, 280) });
				const meta = body.createDiv({ cls: "oc-meta" });
				meta.createSpan({ text: s.label });
				const words = s.text.trim().toLowerCase().slice(0, 60);
				if (words.length >= 12 && noteText.includes(words)) meta.createSpan({ cls: "oc-used is-used", text: "In this note" });
				const btn = row.createEl("button", { text: "Insert", attr: { "aria-label": "Insert this source as a citation" } });
				jumpOpen(btn);
				btn.addEventListener("click", () => {
					if (putText(this.plugin, s.cite(fromPath(this.plugin)))) this.close();
				});
			});
		}
		const bar = this.out.createDiv({ cls: "modal-button-container" });
		if (a.ai) {
			const copy = bar.createEl("button", { text: "Copy answer" });
			copy.addEventListener("click", () => void copyText(this.markdown(nums) || a.text));
		}
		if (this.sources.length) {
			const ins = bar.createEl("button", { text: a.ai ? "Insert answer with sources" : "Insert sources", cls: "mod-cta" });
			ins.addEventListener("click", () => {
				if (putText(this.plugin, this.markdown(nums))) this.close();
			});
		}
	}

	/** The answer and its sources as Markdown: the text with its [n], then each source cited, by the same number. */
	private markdown(nums: number[]): string {
		const a = this.answer;
		if (!a) return "";
		const from = fromPath(this.plugin);
		const cited = a.ai ? citedNumbers(a.text, a.sources.length) : [];
		const keep = this.sources.map((s, i) => ({ s, n: nums[i] })).filter((x) => !cited.length || cited.includes(x.n));
		const lines = keep.map((x) => `- [${x.n}] ${x.s.cite(from, true).replace(/\s+/g, " ").trim()}`);
		return a.ai ? `${a.text.trim()}\n\n${lines.join("\n")}` : lines.join("\n");
	}
}
