// The side bar: clips that fit the note you are writing. In a clip note it lists that note's clips and their uses.
import { ItemView, MarkdownView, Menu, Platform, setIcon, TFile, type WorkspaceLeaf } from "obsidian";
import type ClipsPlugin from "./main";
import { blend, Relater } from "./relate";
import { GET_MB } from "./meaning";
import { aiFind, clipCard, kindName, menuOpenOrJustShut, onMenu, showMenu, type CardOptions } from "./ui";
import { ENTITY_KINDS } from "./analysis";
import type { AnalysisInfo } from "./analysisIndex";
import { clearFilters, filterCount, groupHits, runQuery, searchFilters, sourcesFor, splitSearch, type Clip, type Hit, type Query, type SortKey } from "./model";
import { filterChips, filterMenu, groupMenu, sortMenu } from "./queryUi";
import { plural } from "./text";
import { gather, waitingHere } from "./tools";
import { holdFocus, KeysModal, ListPlace, searchKeys } from "./vim";
import { Nav, stop } from "./nav";
import { onKeys } from "./focus";
import { markCurrentCard } from "./jump";
import { drawNear } from "./nearby/draw";

export const PANEL_VIEW = "clips-panel";

/** The name of the group of clips already used in the open note. */
const USED = "Used in this note";
/** How many clips a search or a filter draws at a time. */
const PAGE = 60;

/** One clip to show, and the words in it to mark. */
interface Found {
	c: Clip;
	ranges?: CardOptions["ranges"];
}

interface GroupOptions {
	/** The group a clip goes under. Default: its book or video. */
	keyOf?: (c: Clip) => string;
	/** More card options for a clip. */
	card?: (c: Clip) => CardOptions;
}

export class PanelView extends ItemView {
	private file: TFile | null = null;
	private relater: Relater | null = null;
	private relaterFor: unknown = null;
	/** Each draw gets a number; one that waited on the note's text gives up when a newer one started. */
	private drawGen = 0;
	/** The note AI was last asked to sort for: asked once per note, even when it fails. */
	private picksTried = "";
	private typeTimer = 0;
	private bodyEl!: HTMLElement;
	private nav!: Nav;
	private headEl!: HTMLElement;
	private searchEl!: HTMLInputElement;
	private deeperBtn!: HTMLElement;
	/** Groups of search results folded with their arrow, by book or video. */
	private folded = new Set<string>();
	private timer = 0;
	private picks: string[] | null = null;
	private picksFor = "";
	private showUsed = false;
	/** How many clips for this note are shown. Starts small so the side bar stays calm. */
	private shown = 0;
	/** Find by meaning for one search: null while AI looks. */
	private meaning: { query: string; clips: Clip[] | null } | null = null;
	/** How many clips of a search or a filter are drawn. */
	private page = PAGE;
	/** The search and filters drawn last: a new one starts at the top again. */
	private pageFor = "";
	/** Draws that wait on the note's text now, and the place of the list before them. */
	private drawing = 0;
	private top = 0;
	private place!: ListPlace;
	/** The clip that had the cursor last. */
	private lastId = "";
	/** The order by fit, kept while the search, filters and note are the same: a quote put in must not move the list. */
	private fitOrder: { key: string; rank: Map<string, number> } | null = null;
	/** How many clips this draw has, folded and not drawn ones too. */
	private total = 0;
	private filterBtn!: HTMLElement;
	private followBtn!: HTMLElement;
	/** Notes opened to their pieces in the paragraph part. */
	private nearOpen = new Set<string>();
	private sortBtn!: HTMLElement;
	private groupBtn!: HTMLElement;
	private chipsEl!: HTMLElement;
	/** Every group in the list now, for Fold all. */
	private groupKeys = new Set<string>();
	/** The clips that match the words of the search. AI skips them; it reads the ones close in meaning too. */
	private wordIds = new Set<string>();

	constructor(
		leaf: WorkspaceLeaf,
		private plugin: ClipsPlugin,
	) {
		super(leaf);
	}

	getViewType() {
		return PANEL_VIEW;
	}
	getDisplayText() {
		return "Clips for this note";
	}
	getIcon() {
		return "quote";
	}

	async onClose() {
		window.clearTimeout(this.timer);
		window.clearTimeout(this.typeTimer);
		// A draw still waiting on the note's text gives up.
		this.drawGen++;
	}

	async onOpen() {
		const root = this.contentEl;
		root.empty();
		root.addClass("oc-panel");
		if (Platform.isMobile) root.addClass("is-mobile");
		// The row of icon buttons at the top, the same as above the file list.
		const bar = root.createDiv({ cls: "nav-header" }).createDiv({ cls: "nav-buttons-container" });
		this.deeperBtn = this.navButton(bar, "telescope", "Search deeper with AI", () => {
			if (!this.searchDeeper()) this.searchEl.focus();
		});
		this.navButton(bar, "corner-down-left", "Insert a clip", () => this.plugin.openPicker());
		this.navButton(bar, "library", "Open library", () => this.plugin.openLibrary({}, true));
		this.filterBtn = this.navButton(bar, "list-filter", "Filter", (e) => filterMenu(this.plugin, this.q, e, () => this.changed(), (m) => this.showItems(m)));
		this.sortBtn = this.navButton(bar, "arrow-up-down", "Sort", (e) => sortMenu(this.q, e, () => this.changed(), true));
		this.groupBtn = this.navButton(bar, "stretch-horizontal", "Group", (e) => groupMenu(this.q, e, () => this.changed(), (fold) => this.foldAll(fold)));
		this.navButton(bar, "layout-list", "Card look", (e) => this.lookMenu(e));
		// Lit while the side bar follows the paragraph at the cursor, with your notes and words that fit it.
		this.followBtn = this.navButton(bar, "radar", "Follow the paragraph", () => this.setFollow(!this.plugin.settings.panelFollow));
		// Obsidian's own search box, under the buttons, as in the Search pane.
		const search = root.createDiv({ cls: "oc-panel-search" }).createDiv({ cls: "search-input-container" });
		this.searchEl = search.createEl("input", { attr: { type: "search", placeholder: "Search clips, #tag, is:unused", "aria-label": "Search clips", enterkeyhint: "search", spellcheck: "false" } });
		// Waits for a short pause in typing, so a big library does not redraw on every letter.
		this.searchEl.addEventListener("input", () => {
			window.clearTimeout(this.typeTimer);
			this.typeTimer = window.setTimeout(() => void this.draw(), this.plugin.store.clips.length > 1500 ? 140 : 40);
		});
		search.createDiv({ cls: "search-input-clear-button", attr: { "aria-label": "Clear search", role: "button" } }).addEventListener("click", () => {
			this.searchEl.value = "";
			void this.draw();
			this.searchEl.focus();
		});
		this.chipsEl = root.createDiv({ cls: "oc-chips tree-item is-hidden" });
		this.headEl = root.createDiv({ cls: "oc-panel-head" });
		// For Sidebar Jump: what scrolls, and the clip you were on. Its rows stay Obsidian's own, so a card keeps its Enter.
		this.bodyEl = root.createDiv({ cls: "oc-panel-body", attr: { "data-sidebar-jump-scroll": "" } });
		this.place = new ListPlace(this.bodyEl);
		this.registerDomEvent(this.bodyEl, "focusin", (e) => {
			this.lastId = (e.target as HTMLElement).closest<HTMLElement>(".oc-card")?.dataset.id ?? this.lastId;
			markCurrentCard(this.bodyEl, this.lastId);
		});
		// One cursor, and the keys of the row it is on (see nav.ts).
		this.nav = new Nav({
			plugin: this.plugin,
			view: this,
			root,
			toolbar: bar,
			search: this.searchEl,
			more: () => this.bodyEl.querySelector<HTMLElement>("button.oc-more:not(.oc-deeper)")?.click(),
			deeper: () => this.searchDeeper(),
			filter: () => this.filterBtn.click(),
			back: () => this.plugin.target.backToNote(),
			help: () => new KeysModal(this.app).open(),
		});
		this.registerDomEvent(this.searchEl, "keydown", searchKeys({
			plugin: this.plugin,
			search: this.searchEl,
			toList: () => this.nav.toList(),
			toTools: () => bar.querySelector<HTMLElement>(".clickable-icon:not(.is-hidden)")?.focus(),
			deeper: () => this.searchDeeper(),
			clear: () => {
				this.searchEl.value = "";
				void this.draw();
			},
		}));
		// The Esc that closed a menu is for the menu, not Obsidian's "back to the note".
		this.registerDomEvent(this.containerEl, "keydown", (e) => {
			if (e.key === "Escape" && menuOpenOrJustShut()) e.preventDefault();
		});

		this.registerEvent(this.app.workspace.on("active-leaf-change", (leaf) => {
			if (leaf?.view instanceof MarkdownView) this.follow(leaf.view.file);
		}));
		this.registerEvent(this.app.workspace.on("file-open", (f) => {
			if (f && f.extension === "md") this.follow(f);
		}));
		this.registerEvent(this.app.workspace.on("editor-change", (_e, info) => {
			if (!info.file || info.file !== this.file) return;
			// Following the paragraph, the paragraph's own reader redraws (see setFollow).
			if (this.plugin.settings.panelFollow) return;
			const when = this.plugin.settings.panelUpdate;
			if (when !== "switch") this.soon(when === "live" ? 1500 : 8000);
		}));
		this.registerEvent(this.plugin.store.on("change", () => this.soon(200)));
		this.registerEvent(this.plugin.store.on("state", () => this.soon(200)));
		this.follow(this.plugin.target.file());
		this.plugin.nearby.onChange = () => {
			if (this.plugin.settings.panelFollow && !this.browsing()) this.soon(60);
		};
		if (this.plugin.settings.panelFollow) this.plugin.nearby.start();
	}

	/** Follow the paragraph at the cursor, or the whole note. The vault is read the first time. */
	setFollow(on: boolean) {
		this.plugin.settings.panelFollow = on;
		this.plugin.saveSoon();
		if (on) {
			this.plugin.nearby.start();
			this.plugin.nearby.refresh(true);
		}
		void this.draw();
	}

	/** The filters, sort and groups of the side bar. The search words are in its text, and are not kept. */
	private get q(): Query {
		return this.plugin.settings.panelQuery;
	}

	/** The words of the search, without filters like #tag. */
	private words(): string {
		return splitSearch(this.searchEl?.value ?? "").words.trim();
	}

	/** The sort in use: a search goes by best match unless you picked another sort. */
	private get sort(): SortKey {
		const s = this.q.sort;
		if (s !== "fit" && s !== "relevance") return s;
		return this.words() ? "relevance" : "fit";
	}

	/** A search, a filter or a sort of all clips is on. Else the list is what fits the open note. */
	private browsing(): boolean {
		return !!this.searchEl.value.trim() || filterCount(this.q) > 0 || this.sort !== "fit";
	}

	/** After a filter, sort or group changed. */
	private changed() {
		// AI looked only at the clips the old filters let through.
		this.meaning = null;
		this.plugin.saveSoon();
		void this.draw();
	}

	/** At the top of the Filter menu: what fits this note, or every clip. */
	private showItems(m: Menu) {
		const item = (title: string, on: boolean, sort: SortKey) =>
			m.addItem((i) =>
				i
					.setTitle(title)
					.setChecked(on)
					.onClick(() => {
						this.searchEl.value = "";
						Object.assign(this.q, clearFilters(), { sort, reverse: false });
						this.changed();
					}),
			);
		item("For this note", !this.browsing(), "fit");
		item("All clips", this.browsing() && !filterCount(this.q) && !this.searchEl.value.trim(), "clipped");
		m.addItem((i) =>
			i
				.setTitle("Clips for today")
				.setChecked(/\bis:today\b/.test(this.searchEl.value))
				.onClick(() => {
					this.searchEl.value = "is:today";
					Object.assign(this.q, clearFilters());
					this.changed();
				}),
		);
		m.addSeparator();
	}

	/**
	 * The line under the title of a note with an analysis: the analysis, its map, and the people and ideas in it.
	 * Each opens its note; the people and ideas open from a menu, most linked first.
	 */
	private analysisRow(head: HTMLElement, info: AnalysisInfo) {
		// "tree-item": Sidebar Jump stops on buttons in one, so j and k reach these as they reach the clips.
		const row = head.createDiv({ cls: "oc-analysis-row tree-item" });
		const btn = (text: string, icon: string, path: string, title = "") => {
			const b = row.createEl("button", { cls: "oc-link-btn oc-analysis-btn", attr: { type: "button", title } });
			setIcon(b.createSpan({ cls: "oc-analysis-icon" }), icon);
			b.createSpan({ text });
			b.addEventListener("click", (e) => void this.plugin.openNote(path, e.ctrlKey || e.metaKey));
			return b;
		};
		if (info.path !== this.file?.path) btn("Analysis", "network", info.path, info.summary);
		if (info.map && info.map !== this.file?.path) btn("Map", "map", info.map);
		if (info.item !== this.file?.path) btn("Note", "file-text", info.item);
		const ents = info.entities;
		if (!ents.length) return;
		const people = row.createEl("button", { cls: "oc-link-btn oc-analysis-btn", text: plural(ents.length, "person or idea", "people and ideas"), attr: { type: "button" } });
		people.addEventListener("click", (e) => {
			const m = new Menu();
			const hub = (p: string) => this.plugin.analysis.hub(p);
			for (const k of ENTITY_KINDS) {
				const list = ents.filter((x) => x.kind === k.id).sort((a, b) => hub(b.path) - hub(a.path) || a.name.localeCompare(b.name));
				if (!list.length) continue;
				m.addItem((i) => i.setTitle(k.head).setIsLabel(true));
				for (const x of list.slice(0, 12)) m.addItem((i) => i.setTitle(hub(x.path) ? `${x.name} (${hub(x.path)})` : x.name).onClick(() => void this.plugin.openNote(x.path)));
			}
			showMenu(m, e, { from: people });
		});
	}

	/** Shows only the clips of one book, film or video. */
	private onlySource(path: string) {
		this.q.sources = [path];
		this.changed();
	}

	private foldAll(fold: boolean) {
		for (const k of this.groupKeys) {
			if (fold) this.folded.add(k);
			else this.folded.delete(k);
		}
		void this.draw();
	}

	private follow(f: TFile | null) {
		if (f === this.file && f) return;
		this.file = f;
		this.picks = null;
		this.picksTried = "";
		this.showUsed = this.plugin.settings.panelUsed === "open";
		if (this.showUsed) this.folded.delete(USED);
		else this.folded.add(USED);
		this.shown = 0;
		this.soon(50);
	}

	/** Also runs when the tab shows again. */
	onResize() {
		this.place?.shown();
	}

	private soon(ms: number) {
		window.clearTimeout(this.timer);
		this.timer = window.setTimeout(() => void this.draw(), ms);
	}

	/** The note's text without front matter, from the open editor when it is open. */
	private async noteText(): Promise<string> {
		const f = this.file;
		if (!f) return "";
		let body = "";
		const view = this.app.workspace.getLeavesOfType("markdown").map((l) => l.view).find((v): v is MarkdownView => v instanceof MarkdownView && v.file === f);
		body = view ? view.editor.getValue() : await this.app.vault.cachedRead(f);
		return body.replace(/^---\n[\s\S]*?\n---\n?/, "");
	}

	private relaterNow(): Relater {
		const store = this.plugin.store;
		// The clip list is a new array whenever clips change, so edited words are seen too.
		if (!this.relater || this.relaterFor !== store.clips) {
			this.relater = new Relater(store.clips.map((c) => ({ id: c.id, words: c.words, tags: c.tags })));
			this.relaterFor = store.clips;
		}
		return this.relater;
	}

	async draw() {
		if (!this.bodyEl) return;
		const back = holdFocus(this.contentEl);
		this.q.text = this.searchEl.value.trim();
		if (!this.drawing) this.top = this.place.get();
		// The same list again keeps its place. A new search, filter or note starts at the top.
		const key = JSON.stringify(this.q) + (this.browsing() ? "" : (this.file?.path ?? "") + (this.plugin.settings.panelFollow ? (this.plugin.nearby.context?.text ?? "") : ""));
		if (key !== this.pageFor) {
			this.pageFor = key;
			this.page = PAGE;
			this.top = 0;
			this.lastId = "";
		}
		this.drawing++;
		try {
			await this.drawNow();
		} finally {
			this.drawing--;
		}
		this.place.set(this.top);
		// The count under Search: every clip found, from matches, meaning search and AI.
		this.headEl.querySelector(".oc-search-count")?.setText(plural(this.total, "clip"));
		this.filterBtn.toggleClass("is-active", filterCount(this.q) > 0);
		this.sortBtn.toggleClass("is-active", this.sort !== "fit" && this.sort !== "relevance");
		this.groupBtn.toggleClass("is-active", this.q.group !== "source");
		this.followBtn.toggleClass("is-active", this.plugin.settings.panelFollow);
		this.followBtn.setAttr("aria-label", this.plugin.settings.panelFollow ? "Following the paragraph. Turn off to show clips for the whole note." : "Follow the paragraph");
		// The AI button shows only with AI set up, and is lit while AI's part is shown for this search.
		this.deeperBtn.toggleClass("is-hidden", !this.plugin.ai.usable());
		this.deeperBtn.toggleClass("is-active", !!this.meaning && this.meaning.query === this.words());
		// Buttons under the clips and the chips above them are rows the cursor stops on too.
		this.contentEl.querySelectorAll<HTMLElement>(".oc-jump-line button, .oc-empty button, .oc-chips [role='button'], .oc-chips button, .oc-analysis-row button").forEach((b) => {
			if (!b.hasAttribute("data-oc-stop")) stop(b, "button");
		});
		this.nav.keepHintsLast();
		back();
	}

	private async drawNow() {
		const gen = ++this.drawGen;
		const store = this.plugin.store;
		const body = this.bodyEl;
		const head = this.headEl;
		head.empty();
		body.empty();
		this.total = 0;
		this.groupKeys.clear();
		const f = this.file;
		const query = this.words();
		this.drawChips();

		if (this.plugin.store.needsFolders) {
			this.empty("No clip folders yet", "Pick the folders that hold your clips.", "Set up", () => this.plugin.openSetup());
			return;
		}
		if (!store.ready) {
			body.createDiv({ cls: "oc-loading", text: "Reading your clips…" });
			return;
		}

		// A search or a filter shows every clip that matches, from any note.
		if (this.browsing()) {
			const sort = this.sort;
			let hits = runQuery(store.clips, this.plugin.data.clips, { ...this.q, sort });
			// With filters only, the clips that fit the note you write in come first.
			if (sort === "fit" && f) {
				const text = await this.noteText();
				if (gen !== this.drawGen) return;
				hits = this.fitFirst(hits, f, text);
			}
			// "4 clips" under the search box, as Obsidian's Search pane says "265 results".
			head.addClass("search-results-info");
			head.createDiv({ cls: "search-results-result-count oc-search-count", text: plural(hits.length, "clip") });
			this.wordIds = new Set(hits.map((h) => h.clip.id));
			// What AI found comes first, at the top, where you look when it answers: you asked for it, and it read
			// the clips close in meaning too. Before, it sat below the word matches and the list stayed at the
			// bottom, where you clicked.
			const m = query && this.meaning?.query === query ? this.meaning : null;
			const found = m ? (m.clips ?? []).filter((c) => !this.wordIds.has(c.id)).slice(0, 40) : [];
			if (m) {
				const ai = this.plugin.ai;
				if (!m.clips) body.createDiv({ cls: "oc-loading oc-pad oc-ai-start", text: "AI is looking…" });
				else if (found.length) {
					body.createDiv({ cls: "oc-divider oc-ai-start", text: "Found by AI" });
					this.results(body, found.map((c) => ({ c })));
					if (hits.length) body.createDiv({ cls: "oc-divider", text: "Matching words" });
				} else body.createDiv({ cls: "oc-muted oc-pad oc-ai-start", text: ai.lastError ? "AI did not answer. " + ai.lastError : "AI found nothing more." });
			}
			this.browse(body, hits);
			if (!query) {
				if (!hits.length) this.empty("No clips match", "Try fewer filters.", "Clear filters", () => this.clearAll());
				return;
			}
			// Meaning search on this device: clips close in meaning, right away, with no AI.
			const meaning = this.plugin.meaning;
			if (meaning.usable("search")) {
				const pool = this.pool();
				const near = meaning.near(query, pool, new Set([...this.wordIds, ...found.map((c) => c.id)]), 40);
				if (near.length) {
					body.createDiv({ cls: "oc-divider", text: "Close in meaning" });
					this.results(body, near.map((n) => ({ c: n.clip })));
				} else if (meaning.waking) {
					body.createDiv({ cls: "oc-loading oc-pad", text: meaning.state === "getting" ? "Getting the meaning model…" : "Starting meaning search…" });
					return;
				}
				this.deeper(body, query, hits.length + near.length, found.length > 0);
				return;
			}
			if (m) {
				// What AI said is at the top.
			} else if (!hits.length) {
				const ai = this.plugin.ai.usable();
				const getting = meaning.waking;
				this.empty(
					"No clips match",
					ai ? "Try other words, or let AI look for clips that mean the same thing." : getting ? "Getting the meaning model…" : `Try other words. Or find clips that mean the same thing. This gets a small model once (${GET_MB} MB).`,
					getting ? "" : "Find by meaning",
					() => (ai ? void this.findByMeaning(query) : void this.plugin.getMeaning()),
				);
			}
			return;
		}

		if (!f) {
			if (!this.today(body)) this.empty("Open a note", "Clips that fit the note you are writing show here.", "", () => undefined);
			return;
		}

		head.removeClass("search-results-info");
		// A clip note: its clips, with how often each is used. Its analysis, or its map, shows the same clips.
		const info = this.plugin.analysis.forNote(f.path);
		const item = info?.item ?? f.path;
		const own = store.byPath.get(item);
		if (own?.length) {
			head.createDiv({ cls: "oc-panel-title", text: item === f.path ? "Clips in this note" : "Clips it is about" });
			const used = own.filter((c) => c.uses.length).length;
			head.createDiv({ cls: "oc-panel-sub", text: `${plural(own.length, "clip")} · ${used} used` });
			if (info) this.analysisRow(head, info);
			const sorted = [...own].sort((a, b) => store.place(a, item).line - store.place(b, item).line);
			// In book order, under each chapter, as the Outline shows headings. Pages and times are not chapters:
			// with those (or none), all of them sit under the note's name.
			const where = (c: Clip) => store.place(c, item).where.trim();
			const name = sorted[0].source || f.basename;
			const chapters = new Set(sorted.map(where));
			const byChapter = chapters.size > 1 && chapters.size <= sorted.length / 2 && ![...chapters].some((w) => /^(page|p\.)?\s*\d|^\d+:\d/i.test(w));
			this.results(body, sorted.map((c) => ({ c })), {
				keyOf: (c) => (byChapter && where(c) ? where(c) : name),
				card: (c) => ({ take: true, onOpen: () => void this.plugin.openPlace(c, store.place(c, item)) }),
			});
			return;
		}

		// A person, place or idea an analysis made a note for: every clip about it, from any app.
		const ent = this.plugin.analysis.entity(f.path);
		const about = ent ? this.plugin.analysis.clipsAbout(f.path).filter((c) => !store.state(c.id).arch) : [];
		if (ent && about.length) {
			head.createDiv({ cls: "oc-panel-title", text: `Clips about ${ent.name}` });
			const sources = new Set(about.map((c) => c.places[0]?.path));
			head.createDiv({ cls: "oc-panel-sub", text: `${plural(about.length, "clip")} from ${plural(sources.size, "source")}` });
			this.results(body, about.map((c) => ({ c })), { card: () => ({ take: true }) });
			return;
		}

		// A drawing is not writing: no clips for it, but search still works.
		const fm = this.app.metadataCache.getFileCache(f)?.frontmatter;
		if (!this.plugin.settings.panelDrawings && (f.path.endsWith(".excalidraw.md") || fm?.["excalidraw-plugin"] !== undefined)) {
			this.empty("A drawing", "Clips show for notes you write. Search above to find one.", "", () => undefined);
			return;
		}

		// Any other note: the clips that fit it, or, following the paragraph, the clips that fit the paragraph at the
		// cursor with your notes and words for it after them.
		const near = this.plugin.nearby;
		const para = this.plugin.settings.panelFollow && near.context?.path === f.path ? near.query() : "";
		const text = para || (await this.noteText());
		if (gen !== this.drawGen) return;
		if (this.file !== f) return;
		const usedHere = store.clips.filter((c) => c.uses.some((u) => u.path === f.path));
		const skip = new Set(usedHere.map((c) => c.id));
		for (const c of store.clips) if (store.state(c.id).arch) skip.add(c.id);
		const fits = this.fitting(f, text, store.clips, skip, this.plugin.settings.panelCount + 10);
		const { ranked, byMeaning } = fits;
		let order = fits.order;
		if (!byMeaning && this.picks && this.picksFor === f.path) {
			const pickSet = new Set(this.picks);
			order = [...this.picks.map((id) => ranked.find((r) => r.id === id)).filter((r): r is (typeof ranked)[number] => !!r), ...ranked.filter((r) => !pickSet.has(r.id))];
		}
		const max = Math.min(order.length, this.plugin.settings.panelCount);
		order = order.slice(0, Math.min(this.shown || this.step, max));

		head.createDiv({ cls: "oc-panel-title", text: para ? "For this paragraph" : "For this note" });
		head.createDiv({ cls: "oc-panel-sub", text: para ? (near.results?.label ?? para.replace(/\s+/g, " ").slice(0, 60)) : f.basename });

		// The clips you already put in this note: one group at the top, folded or open as set in Settings.
		if (usedHere.length && this.plugin.settings.panelUsed !== "hidden") this.results(body, usedHere.map((c) => ({ c })), { keyOf: () => USED });

		// What you saved for this note while you read, on the phone or here: before anything Clips guesses.
		const shownIds = new Set<string>();
		const saved = waitingHere(this.plugin, f.path);
		if (saved.length) {
			const gatherBtn = jumpLine(head).createEl("button", { cls: "oc-link-btn oc-analysis-btn", text: `Gather ${saved.length} saved`, attr: { type: "button", title: "Put the highlights saved for this note in, as an outline" } });
			gatherBtn.addEventListener("click", () => void gather(this.plugin));
			for (const c of saved) shownIds.add(c.id);
			this.results(body, saved.map((c) => ({ c })), { keyOf: () => "Saved for this note", card: () => ({ take: true }) });
		}

		// The note links to a person or idea an analysis has a note for: their clips, from every app, come first.
		const cache = this.app.metadataCache.getFileCache(f);
		const seenEnt = new Set<string>();
		for (const l of [...(cache?.links ?? []), ...(cache?.frontmatterLinks ?? [])]) {
			const dest = this.app.metadataCache.getFirstLinkpathDest(l.link.split("#")[0], f.path);
			const e = dest ? this.plugin.analysis.entity(dest.path) : undefined;
			if (!e || seenEnt.has(e.path) || seenEnt.size >= 3) continue;
			seenEnt.add(e.path);
			const list = this.plugin.analysis.clipsAbout(e.path).filter((c) => !skip.has(c.id) && !shownIds.has(c.id)).slice(0, 5);
			if (!list.length) continue;
			for (const c of list) shownIds.add(c.id);
			this.results(body, list.map((c) => ({ c })), { keyOf: () => `About ${e.name}`, card: () => ({ take: true }) });
		}
		order = order.filter((r) => !shownIds.has(r.id));

		if (!order.length && !shownIds.size) {
			body.createDiv({ cls: "oc-muted oc-pad", text: text.trim().split(/\s+/).length < 5 ? "Write a few lines, and clips that fit show here." : "No clips fit this note yet. Search above to find one." });
			this.today(body);
		}
		// Under each book or video, the best one first, as Obsidian's Search groups by note.
		const why = new Map(order.map((r) => [r.id, r.why]));
		this.results(body, order.map((r) => store.byId.get(r.id)).filter((c): c is Clip => !!c).map((c) => ({ c })), { card: (c) => this.look(why.get(c.id)) });
		if (order.length < max) {
			const more = jumpLine(body).createEl("button", { cls: "oc-link-btn oc-more", text: this.plugin.settings.panelMore === "all" ? `Show all ${max}` : `Show ${Math.min(this.step, max - order.length)} more`, attr: { type: "button" } });
			more.addEventListener("click", (e) => {
				this.shown = this.plugin.settings.panelMore === "all" ? max : (this.shown || this.step) + this.step;
				void this.drawMore(e);
			});
		}

		if (this.plugin.settings.panelFollow) drawNear(body, near, { opened: this.nearOpen, redraw: () => void this.draw(), app: this.app, hoverParent: this, source: PANEL_VIEW });

		// Quietly reorder by meaning when AI is set up: once per note, after the text settles. Not for a paragraph.
		if (!para &&
			!byMeaning && this.plugin.ai.usable() && this.plugin.settings.ai.meaning && this.plugin.settings.ai.order && !this.picks && this.picksTried !== f.path && ranked.length >= 3 && text.split(/\s+/).length >= 25) {
			const forPath = f.path;
			this.picksTried = forPath;
			const cands = ranked.slice(0, 16).map((r) => ({ id: r.id, text: store.byId.get(r.id)?.text ?? "" }));
			void this.plugin.ai.pickRelated(f.basename + ". " + text, cands).then((ids) => {
				if (!ids || this.file?.path !== forPath) return;
				this.picks = ids;
				this.picksFor = forPath;
				void this.draw();
			});
		}
	}

	/** A few clips you have not used for a while, the same all day. False when there are none. */
	private today(body: HTMLElement): boolean {
		const list = this.plugin.todayClips().filter((c) => !this.plugin.store.state(c.id).arch);
		if (!list.length) return false;
		this.results(body, list.map((c) => ({ c })), { keyOf: () => "From your clips today", card: () => ({ take: true }) });
		return true;
	}

	/** The clips that fit a note, best first: they share words with it, or are close in meaning. */
	private fitting(f: TFile, text: string, pool: Clip[], skip: Set<string>, limit: number) {
		const cache = this.app.metadataCache.getFileCache(f);
		const tags = [...(cache?.tags ?? []).map((t) => t.tag.slice(1)), ...toList(cache?.frontmatter?.tags), ...toList(cache?.frontmatter?.topics)];
		const ranked = this.relaterNow().rank(f.basename + "\n" + f.basename + "\n" + text, tags, [], skip, limit);
		// Meaning search on this device: clips close in meaning join the clips that share words.
		const byMeaning = this.plugin.meaning.usable("sidebar") && text.trim().split(/\s+/).length >= 5;
		const near = byMeaning ? this.plugin.meaning.near(f.basename + ". " + text, pool, skip, limit, 1024) : [];
		return { ranked, byMeaning, order: byMeaning ? blend(ranked, near.map((n) => n.clip.id)) : ranked };
	}

	/** The clips that fit the note first. The rest after them: one book or film in its own order, else the newest first. */
	private fitFirst(hits: Hit[], f: TFile, text: string): Hit[] {
		const key = f.path + "\n" + this.pageFor;
		if (this.fitOrder?.key !== key) {
			const ids = new Set(hits.map((h) => h.clip.id));
			const skip = new Set(this.plugin.store.clips.filter((c) => !ids.has(c.id)).map((c) => c.id));
			const { order } = this.fitting(f, text, hits.map((h) => h.clip), skip, hits.length);
			this.fitOrder = { key, rank: new Map(order.map((r, i) => [r.id, i])) };
		}
		const { rank } = this.fitOrder;
		const one = this.q.sources.length === 1 ? this.q.sources[0] : "";
		const line = (h: Hit) => (one ? this.plugin.store.place(h.clip, one).line : 0);
		// One change of order turns the whole list around, as in the library.
		const way = this.q.reverse ? -1 : 1;
		return [...hits].sort((a, b) => way * ((rank.get(a.clip.id) ?? Infinity) === (rank.get(b.clip.id) ?? Infinity) ? line(a) - line(b) || b.clip.clipped - a.clip.clipped : (rank.get(a.clip.id) ?? 1e9) - (rank.get(b.clip.id) ?? 1e9)));
	}

	/** The clips the filters let through, for meaning search and AI. */
	private pool(): Clip[] {
		return runQuery(this.plugin.store.clips, this.plugin.data.clips, { ...this.q, text: searchFilters(this.q.text), sort: "clipped" }).map((h) => h.clip);
	}

	private clearAll() {
		this.searchEl.value = "";
		Object.assign(this.q, clearFilters());
		this.changed();
	}

	/** The filters that are on. With none, the books and films this note is about: one click shows only their clips. */
	private drawChips() {
		filterChips(this.plugin, this.chipsEl, this.q, () => this.changed());
		const f = this.file;
		if (!f || filterCount(this.q) || this.searchEl.value.trim() || !this.plugin.store.ready || this.plugin.store.byPath.get(f.path)?.length || this.plugin.analysis.forNote(f.path) || this.plugin.analysis.entity(f.path)) return;
		const cache = this.app.metadataCache.getFileCache(f);
		const links = [...(cache?.links ?? []), ...(cache?.frontmatterLinks ?? [])].map((l) => l.link);
		const ideas = sourcesFor([f.basename, ...(cache?.headings ?? []).map((h) => h.heading)], links, this.plugin.store.allSources());
		for (const s of ideas) {
			const pill = this.chipsEl.createDiv({ cls: "multi-select-pill oc-pill is-idea", attr: { role: "button", tabindex: "0", "aria-label": `Only clips from ${s.title}` } });
			pill.createDiv({ cls: "multi-select-pill-content", text: `${s.title} · ${s.count}` });
			pill.addEventListener("click", () => this.onlySource(s.path));
			pill.addEventListener("keydown", (e) => {
				if (e.key !== "Enter" && e.key !== " ") return;
				e.preventDefault();
				pill.click();
			});
		}
		this.chipsEl.toggleClass("is-hidden", !this.chipsEl.childElementCount);
	}

	/** The clips of a search or a filter, in the groups you picked, a page at a time. */
	private browse(body: HTMLElement, hits: Hit[]) {
		let left = this.page;
		this.total += hits.length;
		for (const g of this.groups(hits)) {
			if (left <= 0) {
				this.groupKeys.add(g.key);
				continue;
			}
			const items = g.hits.map((h) => ({ c: h.clip, ranges: h.ranges }));
			const drawn = this.drawGroup(body, g.key, g.label, items, {}, left);
			left -= drawn;
		}
		if (left > 0 || hits.length <= this.page) return;
		const more = jumpLine(body).createEl("button", { cls: "oc-link-btn oc-more", text: "Show more", attr: { type: "button" } });
		more.addEventListener("click", (e) => {
			this.page += PAGE;
			void this.drawMore(e);
		});
	}

	/** Hits in groups. By best match or fit, the group with the best clip is first; else in the group's own order. */
	private groups(hits: Hit[]) {
		const groups = groupHits(hits, this.q.group, kindName);
		if (this.sort !== "fit" && this.sort !== "relevance") return groups;
		const at = new Map(hits.map((h, i) => [h, i]));
		return groups.sort((a, b) => (at.get(a.hits[0]) ?? 0) - (at.get(b.hits[0]) ?? 0));
	}

	/**
	 * Search results as Obsidian's Search pane shows them: under the name of each book or video, with an arrow to
	 * fold it and a count, and its clips in a box below. In the order found: the best group first.
	 */
	private results(body: HTMLElement, list: Found[], o: GroupOptions = {}) {
		this.total += list.length;
		const { keyOf } = o;
		if (!keyOf) {
			const ranges = new Map(list.map((x) => [x.c.id, x.ranges ?? []]));
			for (const g of this.groups(list.map((x) => ({ clip: x.c, score: 0, ranges: ranges.get(x.c.id) ?? [] })))) this.drawGroup(body, g.key, g.label, g.hits.map((h) => ({ c: h.clip, ranges: h.ranges })), o);
			return;
		}
		const groups = new Map<string, Found[]>();
		for (const x of list) {
			const key = keyOf(x.c);
			if (!groups.has(key)) groups.set(key, []);
			groups.get(key)?.push(x);
		}
		for (const [key, items] of groups) this.drawGroup(body, key, key, items, o);
	}

	/** One group: its name with an arrow and a count, and its clips. Gives how many clips were drawn, at most `max`. */
	private drawGroup(body: HTMLElement, key: string, label: string, items: Found[], o: GroupOptions, max = Infinity): number {
		// Words a clip found by meaning or AI is shown around: the search, then AI's other words for it.
		const query = this.words();
		const focus = query ? [...query.split(/\s+/), ...this.plugin.ai.knownWords(query)] : undefined;
		const show = items.slice(0, max);
		// Under its own book or film, a clip does not say it again.
		const here = !!o.keyOf || this.q.group === "source";
		const cards = (into: HTMLElement) => {
			for (const x of show) {
				const card = clipCard(into, this.plugin, x.c, { ...this.look(), here, ranges: x.ranges, focus, onOpen: () => this.plugin.pickPart(x.c), ...o.card?.(x.c) });
				card.addClass("search-result-file-match");
				if (x.c.id === this.lastId) card.setAttr("data-sidebar-jump-current", "");
				// The matched words in Obsidian's own highlight.
				card.querySelectorAll(".oc-hit").forEach((h) => h.addClass("search-result-file-matched-text"));
			}
		};
		const shut = !!label && this.folded.has(key);
		const group = body.createDiv({ cls: "search-result tree-item oc-result" + (shut ? " is-collapsed" : "") });
		if (!label) {
			cards(group.createDiv({ cls: "search-result-file-matches" }));
			return show.length;
		}
		this.groupKeys.add(key);
		const title = stop(group.createDiv({ cls: "search-result-file-title tree-item-self is-clickable", attr: { role: "button", tabindex: "0", "aria-expanded": String(!shut), "data-oc-key": "group:" + key } }), "group");
		const arrow = title.createDiv({ cls: "tree-item-icon collapse-icon" + (shut ? " is-collapsed" : "") });
		setIcon(arrow, "right-triangle");
		title.createDiv({ cls: "tree-item-inner", text: label });
		title.createDiv({ cls: "tree-item-flair-outer" }).createSpan({ cls: "tree-item-flair", text: String(items.length) });
		const matches = group.createDiv({ cls: "search-result-file-matches" });
		// The clips of a folded group are made when it opens.
		let made = !shut;
		if (made) cards(matches);
		// Folds in place, with no redraw, so the keyboard cursor stays on the group.
		title.addEventListener("click", () => {
			const fold = !this.folded.has(key);
			if (fold) this.folded.add(key);
			else this.folded.delete(key);
			if (!fold && !made) {
				made = true;
				cards(matches);
			}
			group.toggleClass("is-collapsed", fold);
			arrow.toggleClass("is-collapsed", fold);
			title.setAttr("aria-expanded", String(!fold));
		});
		// Enter or Space folds, as in Obsidian's own tree. h and l are in nav.ts.
		onKeys(title, (e) => {
			if (e.key !== "Enter" && e.key !== " ") return false;
			title.click();
			return true;
		});
		const from = items[0].c.places[0]?.path;
		if (!o.keyOf && this.q.group === "source" && from)
			onMenu(title, (e) => {
				const m = new Menu();
				m.addItem((i) => i.setTitle("Only clips from this one").setIcon("list-filter").onClick(() => this.onlySource(from)));
				m.addItem((i) => i.setTitle("Open its note").setIcon("file-text").onClick(() => void this.plugin.openPlace(items[0].c)));
				showMenu(m, e, { from: title });
			});
		return shut ? 0 : show.length;
	}

	/**
	 * Draws more clips after Show more. Pressed from the keyboard (a click with no mouse behind it), the cursor goes
	 * to the first new clip, since the button is gone.
	 */
	private async drawMore(e: MouseEvent) {
		const had = this.bodyEl.querySelectorAll(".oc-card").length;
		await this.draw();
		if (e.detail !== 0) return;
		const cards = this.bodyEl.querySelectorAll<HTMLElement>(".oc-card");
		const first = cards[Math.min(had, cards.length - 1)];
		first?.focus();
		first?.scrollIntoView({ block: "nearest" });
	}

	/** An icon button in the top row, as Obsidian makes them above the file list. */
	private navButton(bar: HTMLElement, icon: string, label: string, click: (e: MouseEvent) => void): HTMLElement {
		const b = bar.createDiv({ cls: "clickable-icon nav-action-button", attr: { "aria-label": label, role: "button", tabindex: "0" } });
		setIcon(b, icon);
		b.addEventListener("click", click);
		onKeys(b, (e) => {
			if (e.key !== "Enter" && e.key !== " ") return false;
			const r = b.getBoundingClientRect();
			click(new MouseEvent("click", { clientX: r.left, clientY: r.bottom, view: b.win }));
			return true;
		});
		return b;
	}

	/** The card look, picked from a menu like the sort menu above the file list. */
	private lookMenu(e: MouseEvent) {
		const m = new Menu();
		const names = { calm: "Calm", detailed: "Detailed", text: "Text only" } as const;
		for (const look of ["calm", "detailed", "text"] as const) {
			m.addItem((i) =>
				i
					.setTitle(names[look])
					.setChecked(this.plugin.settings.panelLook === look)
					.onClick(() => {
						this.plugin.settings.panelLook = look;
						void this.plugin.saveNow();
						void this.draw();
					}),
			);
		}
		showMenu(m, e);
	}

	/** How many clips show at first and with each Show more. */
	private get step(): number {
		return Math.max(1, this.plugin.settings.panelFirst || 5);
	}

	/** Card options for the look picked in Settings. */
	private look(why?: string[]): CardOptions {
		const look = this.plugin.settings.panelLook;
		if (look === "detailed") return { compact: true, why };
		if (look === "text") return { quiet: true, textOnly: true };
		return { quiet: true };
	}

	/** The cursor in the search box, from the command. */
	focusSearch() {
		this.searchEl.focus();
		this.searchEl.select();
	}

	/** Something is typed in the search box. */
	hasSearch(): boolean {
		return !!this.words();
	}

	/**
	 * Search deeper with AI for what is in the search box, from Enter or the command. The list moves to the part
	 * AI fills, so there is no scrolling down. False when there is no search, no AI, or AI has looked already.
	 */
	searchDeeper(): boolean {
		const query = this.words();
		if (!query || !this.plugin.ai.usable()) return false;
		if (this.meaning?.query === query) {
			this.showAi();
			return true;
		}
		void this.findByMeaning(query, true);
		return true;
	}

	/**
	 * Moves the list to where AI's part starts, at the top. When you are in the side bar (you clicked to ask), the
	 * keyboard goes to the first clip AI found, so j/k and Sidebar Jump start there, not at the bottom.
	 */
	private showAi(fromHere = false) {
		const start = this.bodyEl.querySelector<HTMLElement>(".oc-ai-start");
		if (!start) return;
		this.bodyEl.scrollTop = 0;
		start.scrollIntoView({ block: "start" });
		const doc = this.contentEl.doc;
		// Not while you type in the search box, and never away from the note you write in.
		const at = doc.activeElement;
		if (!fromHere && (!this.contentEl.contains(at) || at === this.searchEl)) return;
		const first = Array.from(this.bodyEl.querySelectorAll<HTMLElement>(".oc-card")).find((c) => start.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING);
		if (!first || !start.hasClass("oc-divider")) return;
		markCurrentCard(this.bodyEl, first.dataset.id ?? "");
		first.focus({ preventScroll: true });
	}

	private async findByMeaning(query: string, jump = false) {
		// Asked from the side bar (the telescope or the link under the results, not the search box): the keyboard
		// goes to what AI found. The link is gone once the list redraws, so this is read now.
		const at = this.contentEl.doc.activeElement;
		const fromHere = this.contentEl.contains(at) && at !== this.searchEl;
		this.meaning = { query, clips: null };
		await this.draw();
		if (jump) this.showAi();
		const clips = await aiFind(this.plugin, query, this.pool(), new Set(this.wordIds));
		if (this.meaning?.query !== query) return;
		this.meaning = { query, clips: clips ?? [] };
		await this.draw();
		// Wherever you asked from (the telescope, or the link under the results), the answer is where you look.
		this.showAi(fromHere);
	}

	/**
	 * Under the results from this device: AI can look deeper, when it is set up. With nothing found, a box with a
	 * button. With results, a small link under them. AI's finds go right after the word matches, without repeats.
	 */
	private deeper(body: HTMLElement, query: string, shownCount: number, drawn: boolean) {
		const m = this.meaning?.query === query ? this.meaning : null;
		const ai = this.plugin.ai;
		const none = shownCount === 0;
		// AI ran: what it found, or that it found nothing, is at the top already.
		if (m || drawn) return;
		if (!ai.usable()) {
			if (none) this.empty("No clips match", "Nothing close in meaning either. Try other words.", "", () => undefined);
			return;
		}
		if (none) this.empty("No clips match", "Nothing close in meaning either. AI can look deeper.", "Search deeper with AI", () => void this.findByMeaning(query));
		else jumpLine(body).createEl("button", { cls: "oc-link-btn oc-more oc-deeper", text: "Search deeper with AI", attr: { type: "button" } }).addEventListener("click", () => void this.findByMeaning(query));
	}

	private empty(title: string, text: string, button: string, onClick: () => void) {
		const box = this.bodyEl.createDiv({ cls: "oc-empty is-small" });
		box.createDiv({ cls: "oc-empty-title", text: title });
		box.createDiv({ cls: "oc-empty-text", text });
		if (button) box.createEl("button", { cls: "mod-cta", text: button }).addEventListener("click", onClick);
	}
}

/**
 * A box with no look of its own around buttons under the clips. Sidebar Jump stops on buttons inside a
 * "tree-item", so j and k reach them, as they reach the clips; buttons side by side are one stop, h and l move.
 */
function jumpLine(parent: HTMLElement): HTMLElement {
	return parent.createDiv({ cls: "tree-item oc-jump-line" });
}

function toList(v: unknown): string[] {
	if (Array.isArray(v)) return v.filter((x): x is string => typeof x === "string").map((s) => s.replace(/\[\[|\]\]/g, ""));
	if (typeof v === "string") return v.split(/[,\s]+/).filter(Boolean);
	return [];
}

