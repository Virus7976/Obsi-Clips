// Find and cite: the picker. Built like Obsidian's quick switcher. Your clips, and what other plugins answer
// with (see find.ts), in one list; the icon says what each row is. Enter cites it the way its own plugin does.
import { MarkdownView, Notice, Platform, SuggestModal, setIcon, type Editor, type Events, type TFile } from "obsidian";
import type ClipsPlugin from "./main";
import { collectProviders, loadItems, matchItem, mergeRows, rankRows, relevance, REL, type FindContext, type FindItem, type FindMode, type FindProvider, type NoteCtx, type Row } from "./find";
import { EMPTY_QUERY, queryCtx, runQuery, splitSearch, type Clip } from "./model";
import { clip as cut } from "./text";
import { kindIcon, kindName, markText, usedLabel } from "./ui";
import { forTag, isFor } from "./writing";
import { rowMenu } from "./rowMenu";
import { pickerKeys } from "./jump";
import { ASK_KEYS, ASK_PROVIDER, askItem, KR_ENTITY, KR_ENTITY_KEYS, KR_KEYS, KR_PROVIDER, knowledgeItems, mayMatch } from "./knowledgeUi";
import { looksLikeQuestion } from "./ask";
import { backOnClose } from "./focus";

/** The note you write in, as plain data for other plugins and for ranking. */
export function noteContext(plugin: ClipsPlugin, f: TFile | null): FindContext {
	if (!f) return { path: "", links: [], tags: [] };
	const cache = plugin.app.metadataCache.getFileCache(f);
	const fm = cache?.frontmatter?.tags as unknown;
	const tags = [...(cache?.tags ?? []).map((t) => t.tag.slice(1)), ...(Array.isArray(fm) ? fm.map(String) : typeof fm === "string" ? fm.split(/[\s,]+/) : [])];
	return { path: f.path, links: Object.keys(plugin.app.metadataCache.resolvedLinks?.[f.path] ?? {}), tags: [...new Set(tags.map((t) => t.replace(/^#/, "").toLowerCase()).filter(Boolean))] };
}

/** The note as Clips ranks against it. Its fit by words comes later. */
export function noteCtx(ctx: FindContext): NoteCtx {
	return { path: ctx.path, links: new Set(ctx.links), tags: new Set(ctx.tags), fit: new Map(), fitCount: 0, forKey: ctx.path ? forTag(ctx.path).toLowerCase() || undefined : undefined };
}

/** Asks the other plugins (Reel, Spaced Writing) for their providers. Only the ones turned on answer. */
export function providers(plugin: ClipsPlugin): FindProvider[] {
	const ws = plugin.app.workspace as Events;
	return collectProviders((name, register) => ws.trigger(name, register));
}

/** A clip as a row. Enter, Shift+Enter and Ctrl+Enter keep their meanings from Insert a clip. */
export function clipItem(plugin: ClipsPlugin, c: Clip, path: string): FindItem {
	const p = c.places[0];
	return {
		id: c.id,
		icon: kindIcon(c.kind),
		kind: kindName(c.kind),
		title: c.text,
		source: c.source + (p?.where ? " · " + p.where : ""),
		date: c.clipped,
		tags: c.tags,
		paths: [p?.path ?? "", ...(c.analysis?.about.map((e) => e.path) ?? []), c.analysis?.note ?? ""].filter(Boolean),
		color: p?.color || undefined,
		key: p?.blockId ? `${p.path}#${p.blockId}` : undefined,
		here: !!path && (c.uses.some((u) => u.path === path) || c.places.some((x) => x.path === path)),
		forHere: !!path && isFor(c, path),
		cite: (_editor, mode) => {
			if (mode === "mod") void plugin.copyClip(c);
			else if (mode === "shift") void plugin.putClip(c);
			else plugin.pickPart(c);
		},
	};
}

export function clipKeys(plugin: ClipsPlugin): Partial<Record<FindMode, string>> {
	return { enter: plugin.settings.enterPicks ? "pick words" : "put in", shift: "put all in", mod: "copy" };
}

type Chooser = { values?: Row[]; selectedItem?: number; setSelectedItem?: (i: number, e?: unknown) => void; suggestions?: HTMLElement[] };

export class FindModal extends SuggestModal<Row> {
	private view: MarkdownView | null;
	private ctx: FindContext;
	private note: NoteCtx;
	private clipItems = new Map<string, FindItem>();
	private others: Row[] = [];
	/** Rows from knowledge records: many, so checked quickly before the full match. */
	private known: Row[] = [];
	private keysFor = new Map<string, Partial<Record<FindMode, string>>>();
	private shownKeys = "";
	/** You moved off the first row (keys or pointer) since you last typed: a refresh keeps your row. */
	private moved = false;

	constructor(
		private plugin: ClipsPlugin,
		private opts: { initial?: string; pick?: (row: Row, clip: Clip | undefined) => void; skip?: Set<string> } = {},
	) {
		super(plugin.app);
		backOnClose(this);
		this.modalEl.addClass("oc-suggest", "oc-find");
		this.setPlaceholder(opts.pick ? "Find something to add" : "Find anything you saved: words, #tag, from:, since:7");
		this.limit = 80;
		this.emptyStateText = "Nothing matches. Try fewer words.";
		this.view = plugin.app.workspace.getActiveViewOfType(MarkdownView) ?? plugin.target.view();
		if (this.view) plugin.target.track(this.view.leaf);
		const f = this.view?.file ?? null;
		this.ctx = noteContext(plugin, f);
		this.note = noteCtx(this.ctx);
		this.keysFor.set("clips", clipKeys(plugin));
		this.keysFor.set(KR_PROVIDER, KR_KEYS);
		this.keysFor.set(KR_ENTITY, KR_ENTITY_KEYS);
		this.keysFor.set(ASK_PROVIDER, ASK_KEYS);
		// What the apps learned (knowledge records): claims, quotes, summaries, people and ideas. Already in memory.
		for (const { item, provider } of knowledgeItems(plugin)) {
			if (opts.pick && !item.block) continue;
			this.known.push({ item, provider, score: 0, ranges: [], rel: relevance(item, this.note) });
		}
		if (!opts.pick) {
			for (const mode of ["shift", "alt", "mod"] as const) {
				this.scope.register([mode === "mod" ? "Mod" : mode === "shift" ? "Shift" : "Alt"], "Enter", (e) => {
					e.preventDefault();
					const row = this.selected();
					if (row) {
						this.close();
						void this.cite(row, mode);
					}
					return false;
				});
			}
		}
		this.showKeys(undefined);
		// Clips' fit by words for this note, and the other plugins' items: both come a moment later.
		if (f) {
			void plugin.rankForNote(f, 60).then((ids) => {
				ids.forEach((id, i) => this.note.fit.set(id, i));
				this.note.fitCount = ids.length;
				this.refresh();
			});
		}
		void loadItems(providers(plugin), this.ctx).then((got) => {
			for (const { provider, items } of got) {
				this.keysFor.set(provider.id, provider.keys ?? {});
				for (const item of items) {
					if (opts.pick && !item.block) continue;
					this.others.push({ item, provider: provider.id, score: 0, ranges: [], rel: relevance(item, this.note) });
				}
			}
			this.refresh();
		});
	}

	onOpen() {
		void super.onOpen();
		// The keys shown follow the row you are on: a film quote's Ctrl+Enter is not a clip's.
		const chooser = (this as unknown as { chooser?: Chooser }).chooser;
		const set = chooser?.setSelectedItem?.bind(chooser);
		if (chooser && set) {
			chooser.setSelectedItem = (i: number, e?: unknown) => {
				set(i, e);
				this.showKeys(chooser.values?.[chooser.selectedItem ?? 0]);
			};
		}
		this.inputEl.addEventListener("input", (e) => {
			if (e.isTrusted) this.moved = false;
		});
		this.inputEl.addEventListener("keydown", (e) => {
			if (e.key === "ArrowDown" || e.key === "ArrowUp" || ((e.ctrlKey || e.metaKey) && (e.key === "j" || e.key === "k" || e.key === "n" || e.key === "p"))) this.moved = true;
		});
		this.resultContainerEl.addEventListener("pointermove", () => (this.moved = true));
		if (this.opts.initial) {
			this.inputEl.value = this.opts.initial;
			this.inputEl.select();
			this.refresh();
		}
	}

	/**
	 * Runs the search again when more comes in (Clips' fit, other plugins' items). The row you moved to stays
	 * picked, wherever it goes in the new list; before you move, the new best row is picked.
	 */
	private refresh() {
		const chooser = (this as unknown as { chooser?: Chooser }).chooser;
		const keep = this.moved ? this.selected()?.item.id : undefined;
		this.inputEl.dispatchEvent(new Event("input"));
		if (!keep || !chooser?.setSelectedItem) return;
		const i = chooser.values?.findIndex((r) => r.item.id === keep) ?? -1;
		if (i > 0) {
			chooser.setSelectedItem(i);
			chooser.suggestions?.[i]?.scrollIntoView({ block: "nearest" });
		}
	}

	private selected(): Row | undefined {
		const chooser = (this as unknown as { chooser?: Chooser }).chooser;
		return chooser?.values?.[chooser.selectedItem ?? 0];
	}

	private showKeys(row: Row | undefined) {
		const provider = row?.provider ?? "clips";
		if (this.opts.pick) {
			if (this.shownKeys !== "pick") this.setInstructions(pickerKeys("add"));
			this.shownKeys = "pick";
			return;
		}
		if (provider === this.shownKeys) return;
		this.shownKeys = provider;
		const keys = this.keysFor.get(provider) ?? {};
		const mod = Platform.isMacOS ? "cmd" : "ctrl";
		const names: [FindMode, string][] = [["shift", "shift ↵"], ["alt", "alt ↵"], ["mod", `${mod} ↵`]];
		// The same words as Obsidian's quick switcher: ↑↓ to navigate, what each key does for this row, esc to dismiss.
		this.setInstructions(pickerKeys(keys.enter ?? "", names.filter(([m]) => keys[m]).map(([m, command]) => ({ command, purpose: keys[m] ?? "" }))));
	}

	private clipItem(c: Clip): FindItem {
		let it = this.clipItems.get(c.id);
		if (!it) {
			it = clipItem(this.plugin, c, this.ctx.path);
			this.clipItems.set(c.id, it);
		}
		return it;
	}

	getSuggestions(query: string): Row[] {
		const s = splitSearch(query);
		const searching = !!s.words;
		const plugin = this.plugin;
		const skip = this.opts.skip;
		const rows: Row[] = [];
		if (plugin.store.ready) {
			const hits = runQuery(plugin.store.clips, plugin.data.clips, { ...EMPTY_QUERY, text: query, sort: "relevance" });
			for (const h of hits) {
				if (skip?.has(h.clip.id)) continue;
				const item = this.clipItem(h.clip);
				rows.push({ item, provider: "clips", score: h.score, ranges: h.ranges, rel: relevance(item, this.note) });
			}
		}
		const colourOf = (w: string) => queryCtx.colourOf?.(w) ?? w;
		for (const r of this.others) {
			if (skip?.has(r.item.id)) continue;
			const m = matchItem(r.item, s, Date.now(), colourOf);
			if (m) rows.push({ ...r, score: m.score, ranges: m.ranges });
		}
		// With nothing typed, only the records about this note; with words, a quick check first.
		const words = s.words.toLowerCase().split(/\s+/).filter(Boolean);
		for (const r of this.known) {
			if (skip?.has(r.item.id)) continue;
			if (searching ? !mayMatch(r.item, words) : r.rel <= 0) continue;
			const m = matchItem(r.item, s, Date.now(), colourOf);
			if (m) rows.push({ ...r, score: m.score, ranges: m.ranges });
		}
		const out = rankRows(mergeRows(rows), searching).slice(0, this.limit);
		// A question, with AI set up: the first row asks it.
		if (!this.opts.pick && looksLikeQuestion(query) && plugin.ai.usable()) out.unshift({ item: askItem(plugin, query), provider: ASK_PROVIDER, score: 0, ranges: [], rel: 0 });
		this.showKeys(out[0]);
		return out;
	}

	renderSuggestion(r: Row, el: HTMLElement) {
		const it = r.item;
		el.addClass("oc-sugg");
		if (it.color) el.dataset.color = it.color;
		const title = cut(it.title, 240);
		markText(el.createDiv({ cls: "oc-sugg-text" }), title, r.ranges.filter((x) => x[1] <= title.length));
		el.querySelectorAll(".oc-hit").forEach((m) => m.addClass("suggestion-highlight"));
		const meta = el.createDiv({ cls: "oc-meta" });
		const src = meta.createSpan({ cls: "oc-src" });
		setIcon(src.createSpan({ cls: "oc-src-icon", attr: { "aria-label": it.kind } }), it.icon);
		const word = it.color ? this.plugin.colours.words[it.color] : "";
		src.createSpan({ text: (word ? word + " · " : "") + it.source });
		const c = r.provider === "clips" ? this.plugin.store.byId.get(it.id) : undefined;
		const flag = r.rel >= REL.forHere / 2 && !it.here ? "Saved for this note" : it.here ? "In this note" : c ? usedLabel(c) : "";
		if (flag) meta.createSpan({ cls: "oc-used" + (c?.uses.length || it.here ? " is-used" : ""), text: flag });
		// On the phone only a tap (Enter) works: a ⋮ lists what the other keys do for this row.
		if (Platform.isMobile && !this.opts.pick) {
			const keys = this.keysFor.get(r.provider) ?? {};
			const modes: FindMode[] = ["shift", "alt", "mod"];
			rowMenu(
				el,
				modes.filter((m) => keys[m]).map((m) => [cap(keys[m] ?? ""), () => {
					this.close();
					void this.cite(r, m);
				}]),
			);
		}
	}

	onChooseSuggestion(r: Row, evt: MouseEvent | KeyboardEvent) {
		if (this.opts.pick) {
			this.opts.pick(r, r.provider === "clips" ? this.plugin.store.byId.get(r.item.id) : undefined);
			return;
		}
		const mode: FindMode = (Platform.isMacOS ? evt.metaKey : evt.ctrlKey) ? "mod" : evt.shiftKey ? "shift" : evt.altKey ? "alt" : "enter";
		void this.cite(r, mode);
	}

	private async cite(r: Row, mode: FindMode) {
		const editor: Editor | undefined = this.view?.editor;
		// A clip finds its own note, or asks for one. Another plugin's item needs the note you write in.
		// Asking and showing everything about someone need no note.
		const free = r.provider === "clips" || r.provider === ASK_PROVIDER || (r.provider === KR_ENTITY && mode === "enter");
		if (!free && !editor) return void new Notice("Open the note you write in first.");
		try {
			if (this.view && !free) {
				this.app.workspace.setActiveLeaf(this.view.leaf, { focus: true });
			}
			await r.item.cite(editor as Editor, mode);
		} catch (e) {
			new Notice("Could not put it in: " + (e instanceof Error ? e.message : String(e)));
		}
	}
}

/** "Put all in" for a menu. */
function cap(s: string): string {
	return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Opens Find and cite. With text selected, it searches for things like it. */
export function openFind(plugin: ClipsPlugin, initial = ""): void {
	new FindModal(plugin, { initial }).open();
}
