// The clip library: every clip, with search, sort (and reverse), filters, groups and select-many.
import { ItemView, Menu, Platform, setIcon, type WorkspaceLeaf } from "obsidian";
import type ClipsPlugin from "./main";
import { GROUPS, SORTS, clearFilters, filterCount, groupHits, runQuery, splitSearch, type Clip, type Hit, type Query } from "./model";
import { aiFind, clipCard, iconButton, kindName, menuOpenOrJustShut, showMenu, TagsModal } from "./ui";
import { filterChips, filterMenu, groupMenu, sortMenu } from "./queryUi";
import { fuzzyMatch, plural } from "./text";
import { GET_MB } from "./meaning";
import { holdFocus, KeysModal, ListPlace, searchKeys } from "./vim";
import { Nav, stop } from "./nav";
import { jumpGroup, markCurrentCard } from "./jump";
import { openWriting } from "./tools";

export const LIBRARY_VIEW = "clips-library";
const PAGE = 60;

export class LibraryView extends ItemView {
	private q: Query;
	private searchEl!: HTMLInputElement;
	private listEl!: HTMLElement;
	private chipsEl!: HTMLElement;
	private countEl!: HTMLElement;
	private totalBtn!: ToolButton;
	private sortBtn!: ToolButton;
	private filterBtn!: ToolButton;
	private groupBtn!: ToolButton;
	private selectBar!: HTMLElement;
	private place!: ListPlace;
	private nav!: Nav;
	/** The clip that had the cursor last in this search. */
	private lastId = "";
	private hits: Hit[] = [];
	private extra: Hit[] = [];
	/** What AI found when asked to search deeper, after the results from this device. */
	private deep: Hit[] = [];
	private shown = 0;
	private typeTimer = 0;
	private closed = false;
	private selecting = false;
	private selected = new Set<string>();
	private collapsed = new Set<string>();
	private observer: IntersectionObserver | null = null;
	private redrawTimer = 0;
	private meaningTimer = 0;
	private meaningFor = "";
	/** The search AI is looking at after Find by meaning was pressed. */
	private meaningLooking = "";
	/** The search AI looked deeper for, so meaning search on this device does not draw over its results. */
	private deepFor = "";

	constructor(
		leaf: WorkspaceLeaf,
		private plugin: ClipsPlugin,
	) {
		super(leaf);
		this.q = { ...plugin.settings.query };
	}

	getViewType() {
		return LIBRARY_VIEW;
	}
	getDisplayText() {
		return "Clips";
	}
	getIcon() {
		return "quote";
	}

	/** Sets the search (and optional filters) from outside, like a tag tapped on a card. */
	setQuery(part: Partial<Query>) {
		this.q = { ...this.q, ...part };
		if (this.searchEl) this.searchEl.value = this.q.text;
		this.saveQuery();
		this.refresh(true);
	}

	async onOpen() {
		const root = this.contentEl;
		root.empty();
		root.addClass("oc-library");
		if (Platform.isMobile) root.addClass("is-mobile");

		// The top, as Obsidian's Bases view has it: one slim toolbar, then a search row.
		const head = root.createDiv({ cls: "bases-header oc-lib-head" });
		const bar = head.createDiv({ cls: "bases-toolbar oc-lib-bar" });
		this.totalBtn = toolButton(bar, "oc-lib-total", "quote", "Clips", (e) => this.totalMenu(e));
		bar.createDiv({ cls: "oc-spacer" });
		this.sortBtn = toolButton(bar, "oc-lib-sort", "arrow-up-down", "Sort", (e) => sortMenu(this.q, e, () => this.changed()));
		this.groupBtn = toolButton(bar, "oc-lib-group", "stretch-horizontal", "Group", (e) => groupMenu(this.q, e, () => {
			this.collapsed.clear();
			this.changed();
		}, (fold) => this.foldAll(fold)));
		this.filterBtn = toolButton(bar, "oc-lib-filter", "list-filter", "Filter", (e) => filterMenu(this.plugin, this.q, e, () => this.changed()));
		const more = bar.createDiv({ cls: "bases-toolbar-item" });
		iconButton(more, "more-vertical", "More", (e) => this.moreMenu(e), "clickable-icon");

		const row = root.createDiv({ cls: "bases-search-row oc-lib-search" });
		const search = row.createDiv({ cls: "search-input-container document-search-input" });
		this.searchEl = search.createEl("input", { attr: { type: "search", placeholder: "Search clips, #tag, is:unused", "aria-label": "Search clips", enterkeyhint: "search", spellcheck: "false" } });
		this.searchEl.value = this.q.text;
		const clear = search.createDiv({ cls: "search-input-clear-button", attr: { "aria-label": "Clear search", role: "button" } });
		clear.addEventListener("click", () => {
			this.searchEl.value = "";
			this.onSearch();
			this.searchEl.focus();
		});
		this.countEl = search.createDiv({ cls: "document-search-count" });
		// Waits for a short pause in typing, so a big library does not redraw on every letter.
		this.searchEl.addEventListener("input", () => {
			window.clearTimeout(this.typeTimer);
			this.typeTimer = window.setTimeout(() => this.onSearch(), this.plugin.store.clips.length > 1500 ? 140 : 40);
		});

		this.chipsEl = root.createDiv({ cls: "oc-chips" });
		this.selectBar = root.createDiv({ cls: "oc-select-bar is-hidden" });
		this.listEl = root.createDiv({ cls: "oc-list", attr: { role: "feed", "aria-label": "Clips", "data-sidebar-jump-scroll": "" } });
		this.place = new ListPlace(this.listEl);
		this.registerDomEvent(this.listEl, "focusin", (e) => {
			this.lastId = (e.target as HTMLElement).closest<HTMLElement>(".oc-card")?.dataset.id ?? this.lastId;
			// The clip you were on is where Sidebar Jump starts.
			markCurrentCard(this.listEl, this.lastId);
		});
		// One cursor, and the keys of the card it is on (see nav.ts). Cards sit side by side: h j k l move as they look.
		this.nav = new Nav({
			plugin: this.plugin,
			view: this,
			root,
			toolbar: bar,
			search: this.searchEl,
			grid: () => this.listEl.hasClass("is-grid"),
			all: () => this.more?.(1000),
			load: () => {
				const had = this.shown;
				this.more?.();
				return this.shown > had;
			},
			deeper: () => this.searchDeeper(),
			escape: () => this.stopSelecting(),
			filter: () => this.filterBtn.el.querySelector<HTMLElement>(".text-icon-button")?.click(),
			back: () => this.plugin.target.backToNote(),
			help: () => new KeysModal(this.app).open(),
		});
		this.registerDomEvent(this.searchEl, "keydown", searchKeys({
			plugin: this.plugin,
			search: this.searchEl,
			toList: () => this.nav.toList(),
			toTools: () => bar.querySelector<HTMLElement>(".text-icon-button")?.focus(),
			deeper: () => this.searchDeeper(),
			flush: () => this.flushSearch(),
			clear: () => {
				this.searchEl.value = "";
				this.onSearch();
			},
		}));

		this.registerEvent(this.plugin.store.on("change", () => this.refreshSoon()));
		this.registerEvent(this.plugin.store.on("state", () => this.refreshSoon()));
		this.registerDomEvent(this.containerEl, "keydown", (e) => {
			// The Esc that closed a menu is for the menu. Left alone, Obsidian takes it to mean "back to the
			// note" and shows the note's tab, so the library and your place in it go out of sight.
			if (e.key === "Escape" && menuOpenOrJustShut()) {
				e.preventDefault();
				return;
			}
			if (e.key === "/" && activeDocument.activeElement !== this.searchEl && !(e.target as HTMLElement).closest("input, textarea")) {
				e.preventDefault();
				this.searchEl.focus();
			}
		});
		this.refresh(true);
	}

	/** Also runs when the tab shows again. */
	onResize() {
		this.place?.shown();
	}

	async onClose() {
		this.closed = true;
		this.observer?.disconnect();
		window.clearTimeout(this.redrawTimer);
		window.clearTimeout(this.meaningTimer);
		window.clearTimeout(this.typeTimer);
	}

	/** Runs a search that is waiting for a pause in typing, now. */
	private flushSearch() {
		if (this.searchEl.value === this.q.text) return;
		window.clearTimeout(this.typeTimer);
		this.onSearch();
	}

	/** After a filter, sort or group changed. */
	private changed() {
		this.saveQuery();
		this.refresh(true);
	}

	private saveQuery() {
		this.plugin.settings.query = { ...this.q };
		this.plugin.saveSoon();
	}

	private onSearch() {
		// Starting a search sorts by best match; the chosen sort comes back when the search is cleared.
		const had = !!splitSearch(this.q.text).words.trim();
		const has = !!splitSearch(this.searchEl.value).words.trim();
		if (!had && has && this.q.sort === "clipped") this.q.sort = "relevance";
		if (had && !has && this.q.sort === "relevance") this.q.sort = "clipped";
		this.q.text = this.searchEl.value;
		this.saveQuery();
		this.refresh(true);
	}

	private refreshSoon() {
		if (this.closed) return;
		window.clearTimeout(this.redrawTimer);
		this.redrawTimer = window.setTimeout(() => this.refresh(), 150);
	}

	/** Runs the query and draws. Keeps the scroll place unless the search changed. */
	refresh(reset = false) {
		if (!this.listEl) return;
		const store = this.plugin.store;
		this.hits = runQuery(store.clips, this.plugin.data.clips, this.q);
		const words = splitSearch(this.q.text).words.trim();
		if (words !== this.meaningFor && words !== this.deepFor) {
			this.extra = [];
			this.deep = [];
			this.deepFor = "";
		}
		// Meaning search on this device is fast, so it runs before the list is drawn.
		if (words && words !== this.deepFor && this.plugin.meaning.usable("search")) this.nearLocal(words);
		this.drawHead();
		const scroll = this.place.get();
		if (reset) this.lastId = "";
		// A redraw that is not a new search keeps as many cards as were drawn, so the place is kept too.
		this.draw(!reset);
		this.place.set(reset ? 0 : scroll);
		if (words && this.plugin.ai.usable() && this.plugin.settings.ai.meaning && words !== this.meaningFor && !this.plugin.meaning.usable("search")) {
			window.clearTimeout(this.meaningTimer);
			this.meaningTimer = window.setTimeout(() => void this.addMeaning(words), 700);
		}
	}

	/** Clips close in meaning, from meaning search on this device. */
	private nearLocal(words: string) {
		// While the model loads, the list waits; it draws again when the model is ready.
		if (!this.plugin.meaning.ready) {
			void this.plugin.meaning.wake();
			this.extra = [];
			return;
		}
		this.meaningFor = words;
		const have = new Set(this.hits.map((h) => h.clip.id));
		const base = runQuery(this.plugin.store.clips, this.plugin.data.clips, { ...this.q, text: this.q.text.replace(words, "").trim() });
		this.extra = this.plugin.meaning.near(words, base.map((h) => h.clip), have, 40).map((n) => ({ clip: n.clip, score: n.sim, ranges: [] }));
	}

	/** After meaning search is turned on or off, or its model arrives. */
	meaningChanged() {
		this.meaningFor = "";
		this.extra = [];
		this.refresh(false);
	}

	/** Also finds clips close in meaning: other words for the search, matched against your clips. */
	private async addMeaning(words: string) {
		// Search deeper: AI reads every clip but the close word matches, also the ones close in meaning, and keeps
		// the ones that fit. Its finds go right after the close word matches.
		if (this.deepFor === words) {
			const have = new Set(strongHits(this.hits, words).map((h) => h.clip.id));
			const base = runQuery(this.plugin.store.clips, this.plugin.data.clips, { ...this.q, text: this.q.text.replace(words, "").trim() });
			const found = await aiFind(this.plugin, words, base.map((h) => h.clip), have);
			if (splitSearch(this.q.text).words.trim() !== words) return;
			this.deep = (found ?? []).slice(0, 40).map((c) => ({ clip: c, score: 0, ranges: [] }));
			this.draw();
			return;
		}
		const extraWords = await this.plugin.ai.meaningWords(words, this.meaningLooking === words);
		if (splitSearch(this.q.text).words.trim() !== words) return;
		this.meaningFor = words;
		if (!extraWords.length) return;
		// Searching deeper keeps the results from this device and adds AI's finds after them.
		const deep = this.deepFor === words;
		const have = new Set([...this.hits.map((h) => h.clip.id), ...(deep ? this.extra.map((h) => h.clip.id) : [])]);
		const base = runQuery(this.plugin.store.clips, this.plugin.data.clips, { ...this.q, text: this.q.text.replace(words, "").trim() });
		const out: Hit[] = [];
		for (const h of base) {
			if (have.has(h.clip.id)) continue;
			let best = 0;
			for (const w of extraWords) {
				const m = fuzzyMatch(w, h.clip.text + " " + h.clip.tags.join(" "));
				if (m && m.score >= 8) best += m.score;
			}
			if (best) out.push({ clip: h.clip, score: best, ranges: [] });
		}
		out.sort((a, b) => b.score - a.score);
		// AI's words also find clips close in meaning on this device.
		if (this.plugin.meaning.ready) {
			const seen = new Set([...have, ...out.map((h) => h.clip.id)]);
			for (const n of this.plugin.meaning.near(extraWords.join(" "), base.map((h) => h.clip), seen, 40)) out.push({ clip: n.clip, score: n.sim, ranges: [] });
		}
		if (deep) this.deep = out.slice(0, 40);
		else this.extra = out.slice(0, 40);
		this.draw();
	}

	private drawHead() {
		const store = this.plugin.store;
		const all = store.clips.filter((c) => !store.state(c.id).arch);
		const used = all.filter((c) => c.uses.length).length;
		const week = Date.now() - 7 * 86400000;
		const thisWeek = all.filter((c) => c.uses.some((u) => u.since >= week)).length;
		this.totalBtn.label.setText(!store.ready ? (store.needsFolders ? "Clips" : "Reading your clips…") : `${plural(all.length, "clip")} · ${used.toLocaleString()} used${store.scanning ? " · counting…" : ""}`);
		this.stats = { all: all.length, used, thisWeek };

		const sort = SORTS.find((s) => s.id === this.q.sort) ?? SORTS[1];
		const searching = !!splitSearch(this.q.text).words;
		const shownSort = this.q.sort === "relevance" && !searching ? SORTS[1] : sort;
		this.sortBtn.label.setText(shownSort.name + (this.q.reverse ? ", reversed" : ""));

		const n = filterCount(this.q);
		this.filterBtn.badge(n);
		this.filterBtn.el.toggleClass("is-active", n > 0);
		this.groupBtn.label.setText(this.q.group === "none" ? "Group" : GROUPS.find((g) => g.id === this.q.group)?.name ?? "Group");
		this.groupBtn.el.toggleClass("is-active", this.q.group !== "none");

		filterChips(this.plugin, this.chipsEl, this.q, () => this.changed());
		this.drawSelectBar();
	}

	private stats = { all: 0, used: 0, thisWeek: 0 };

	/** The clip count opens the numbers behind it, each one a filter. */
	private totalMenu(e: MouseEvent) {
		const { all, used, thisWeek } = this.stats;
		const m = new Menu();
		m.addItem((i) => i.setTitle(`All clips (${all.toLocaleString()})`).setIcon("quote").onClick(() => this.setQuery({ use: "any" })));
		m.addItem((i) => i.setTitle(`Used (${used.toLocaleString()}, ${all ? Math.round((used / all) * 100) : 0}%)`).setIcon("check").onClick(() => this.setQuery({ use: "used", sort: "lastUsed", reverse: false })));
		m.addItem((i) => i.setTitle(`Not used yet (${(all - used).toLocaleString()})`).setIcon("circle-dashed").onClick(() => this.setQuery({ use: "unused" })));
		if (thisWeek) m.addItem((i) => i.setTitle(`Used this week (${thisWeek})`).setIcon("calendar").onClick(() => this.setQuery({ use: "used", sort: "lastUsed", reverse: false })));
		showMenu(m, e);
	}

	/** Draws the list again, after a look changes in Settings. */
	redraw() {
		this.shown = 0;
		this.draw();
	}

	/** Draws more of the list: a page, or every card left. */
	private more: ((n?: number) => void) | null = null;

	private draw(keep = true) {
		const back = holdFocus(this.contentEl);
		this.drawNow(keep ? this.shown : 0);
		this.contentEl.querySelectorAll<HTMLElement>(".oc-empty button, .oc-deeper, .oc-chips [role='button'], .oc-select-bar button").forEach((b) => {
			if (!b.hasAttribute("data-oc-stop")) stop(b, "button");
		});
		back();
	}

	private drawNow(keepShown = 0) {
		const list = this.listEl;
		this.observer?.disconnect();
		list.empty();
		// Cards fill the width in columns, as a Bases cards view; "Text only" stays one list of rows.
		list.toggleClass("is-grid", this.plugin.settings.libraryLook !== "text");
		this.shown = 0;
		const store = this.plugin.store;
		const total = this.hits.length;
		this.countEl.setText(store.ready ? (total === 0 && !this.extra.length && !this.deep.length ? "" : plural(total, "clip")) : "");

		if (this.plugin.store.needsFolders) {
			this.empty("No clip folders yet", "Pick the folders that hold your clips.", "Set up", () => this.plugin.openSetup());
			return;
		}
		if (!store.ready) {
			list.createDiv({ cls: "oc-loading", text: "Reading your clips…" });
			return;
		}
		if (!store.clips.length) {
			this.empty("No clips found", "Your clip folders have no highlights yet. Clip something in ObsiTube, ObsiRead, Readest or the Web Clipper.", "Change folders", () => this.plugin.openSettings());
			return;
		}
		const words = splitSearch(this.q.text).words.trim();
		if (!total && !this.extra.length && !this.deep.length && words && !filterCount(this.q)) {
			const clear = () => {
				this.searchEl.value = "";
				this.setQuery({ ...clearFilters(), text: "" });
			};
			if (this.meaningLooking === words) {
				this.empty("AI is looking…", "For clips that mean the same thing.", "", () => undefined);
				return;
			}
			if (this.meaningFor === words) {
				const err = this.plugin.ai.lastError;
				if (this.deepFor !== words && this.plugin.ai.usable()) {
					this.empty("No clips match", "Nothing close in meaning either. AI can look deeper.", "Search deeper with AI", () => void this.findByMeaning(words));
					return;
				}
				this.empty("No clips match", this.deepFor === words ? (err ? "AI did not answer. " + err : "AI found nothing either. Try other words.") : "Nothing close in meaning either. Try other words.", "Clear search", clear);
				return;
			}
			const ai = this.plugin.ai.usable();
			const m = this.plugin.meaning;
			if (m.waking && this.plugin.settings.index.search) {
				this.empty(m.state === "getting" ? "Getting the meaning model…" : "Starting meaning search…", "Then clips that mean the same thing show here.", "", () => undefined);
				return;
			}
			this.empty(
				"No clips match",
				ai ? "Try other words, or let AI look for clips that mean the same thing." : `Try other words. Or find clips that mean the same thing. This gets a small model once (${GET_MB} MB).`,
				"Find by meaning",
				() => (ai ? void this.findByMeaning(words) : void this.plugin.getMeaning()),
			);
			return;
		}
		if (!total && !this.extra.length && !this.deep.length) {
			this.empty("No clips match", filterCount(this.q) ? "Try fewer filters." : "Try other words.", filterCount(this.q) || this.q.text ? "Clear search and filters" : "", () => {
				this.searchEl.value = "";
				this.setQuery({ ...clearFilters(), text: "" });
			});
			return;
		}

		// With results by meaning, they go right after the close matches and before the loose ones.
		// AI's finds are shown once, in their own part right after the close matches.
		const deepIds = new Set(this.deep.map((h) => h.clip.id));
		const notDeep = (h: Hit) => !deepIds.has(h.clip.id);
		const strongOnes = strongHits(this.hits, splitSearch(this.q.text).words);
		const strong = (this.extra.length || this.deep.length ? strongOnes : this.hits).filter(notDeep);
		const loose = this.extra.length || this.deep.length ? this.hits.filter((h) => !strongOnes.includes(h) && notDeep(h)) : [];
		const extra = this.extra.filter(notDeep);
		const groups = groupHits(strong, this.q.group, kindName);
		// Cards are drawn a page at a time as you scroll, so a big library opens fast.
		const queue: (() => void)[] = [];
		// What AI found comes first, at the top, where you look when it answers.
		const aiLooked = this.plugin.settings.ai.meaning && !this.plugin.meaning.usable("search");
		const aiOn = !!words && this.plugin.ai.usable() && !aiLooked;
		if (this.deep.length) {
			queue.push(() => jumpGroup(list.createDiv({ cls: "oc-divider oc-ai-start", text: "Found by AI" })));
			for (const h of this.deep) queue.push(() => this.card(list, h));
			if (groups.length) queue.push(() => jumpGroup(list.createDiv({ cls: "oc-divider", text: "Matching words" })));
		} else if (aiOn && this.meaningLooking === words) queue.push(() => list.createDiv({ cls: "oc-muted oc-pad oc-ai-start", text: "AI is looking…" }));
		else if (aiOn && this.deepFor === words)
			queue.push(() => list.createDiv({ cls: "oc-muted oc-pad oc-ai-start", text: this.plugin.ai.lastError ? "AI did not answer. " + this.plugin.ai.lastError : "AI found nothing more." }));
		for (const g of groups) {
			let body: HTMLElement = list;
			if (g.label) {
				const sec = list.createDiv({ cls: "oc-group" + (this.collapsed.has(g.key) ? " is-collapsed" : ""), attr: { "data-sidebar-jump-group-box": "" } });
				// As Bases shows a group: what it is grouped by, its value, and an arrow to fold it.
				const h = stop(sec.createEl("button", { cls: "bases-group-heading mod-collapsible oc-group-head", attr: { type: "button", "aria-expanded": String(!this.collapsed.has(g.key)), "data-oc-key": "group:" + g.key } }), "group");
				// A heading Sidebar Jump stops on and folds: h folds, l opens.
				jumpGroup(h, true);
				h.setAttr("data-sidebar-jump-label", g.label);
				h.createSpan({ cls: "bases-group-property", text: (GROUPS.find((x) => x.id === this.q.group)?.name ?? "").toLowerCase() });
				h.createSpan({ cls: "bases-group-value", text: g.label });
				h.createSpan({ cls: "oc-group-count", text: String(g.hits.length) });
				setIcon(h.createSpan({ cls: "collapse-indicator collapse-icon" + (this.collapsed.has(g.key) ? " is-collapsed" : "") }), "right-triangle");
				h.addEventListener("click", () => {
					if (this.collapsed.has(g.key)) this.collapsed.delete(g.key);
					else this.collapsed.add(g.key);
					this.draw();
				});
				body = sec.createDiv({ cls: "oc-group-body" });
				if (this.collapsed.has(g.key)) continue;
			}
			for (const h of g.hits) queue.push(() => this.card(body, h));
		}
		if (extra.length) {
			queue.push(() => jumpGroup(list.createDiv({ cls: "oc-divider", text: "Close in meaning" })));
			for (const h of extra) queue.push(() => this.card(list, h));
		}
		if (loose.length) {
			queue.push(() => jumpGroup(list.createDiv({ cls: "oc-divider", text: "Loose matches" })));
			for (const h of loose) queue.push(() => this.card(list, h));
		}
		// Under the results: AI can look deeper, when it is set up and has not looked already.
		if (aiOn && this.deepFor !== words)
			queue.push(() => list.createEl("button", { cls: "oc-link-btn oc-deeper", text: "Search deeper with AI", attr: { type: "button" } }).addEventListener("click", () => void this.findByMeaning(words)));
		const more = (n = PAGE) => {
			const until = Math.min(queue.length, this.shown + n);
			for (; this.shown < until; this.shown++) queue[this.shown]();
			sentinel.remove();
			if (this.shown < queue.length) list.appendChild(sentinel);
		};
		const sentinel = createDiv({ cls: "oc-sentinel" });
		this.observer = new IntersectionObserver((entries) => {
			if (entries.some((e) => e.isIntersecting)) more();
		}, { root: list, rootMargin: "600px" });
		this.observer.observe(sentinel);
		this.more = more;
		more(Math.max(PAGE, keepShown));
	}

	private card(parent: HTMLElement, h: Hit) {
		const look = this.plugin.settings.libraryLook;
		const card = clipCard(parent, this.plugin, h.clip, {
			jump: true,
			compact: look === "compact",
			props: look !== "text",
			quiet: look === "text",
			textOnly: look === "text",
			ranges: h.ranges,
			selected: this.selected.has(h.clip.id),
			onSelect: this.selecting
				? (on) => {
						if (on) this.selected.add(h.clip.id);
						else this.selected.delete(h.clip.id);
						this.drawSelectBar();
					}
				: undefined,
		});
		if (h.clip.id === this.lastId) card.setAttr("data-sidebar-jump-current", "");
	}

	private empty(title: string, text: string, button: string, onClick: () => void) {
		const box = this.listEl.createDiv({ cls: "oc-empty" });
		setIcon(box.createDiv({ cls: "oc-empty-icon" }), "quote");
		box.createDiv({ cls: "oc-empty-title", text: title });
		box.createDiv({ cls: "oc-empty-text", text });
		if (button) box.createEl("button", { cls: "mod-cta", text: button }).addEventListener("click", onClick);
	}

	/** Something is typed in the search box. */
	hasSearch(): boolean {
		return !!splitSearch(this.q.text).words.trim();
	}

	/**
	 * Search deeper with AI for the words in the search box, from Enter or the command. The list moves to the part
	 * AI fills, so there is no scrolling down. False when there is no search or no AI.
	 */
	searchDeeper(): boolean {
		const words = splitSearch(this.q.text).words.trim();
		if (!words || !this.plugin.ai.usable()) return false;
		if (this.deepFor === words && !this.meaningLooking) this.showAi();
		else if (this.deepFor !== words) void this.findByMeaning(words, true);
		return true;
	}

	/** Draws the whole list, then moves it to where AI's part starts. */
	private showAi(fromHere = false) {
		// Draws only as far as AI's part, never the whole library at once.
		for (let n = 0; n < 60 && !this.listEl.querySelector(".oc-ai-start"); n++) {
			const before = this.shown;
			this.more?.(PAGE);
			if (this.shown === before) break;
		}
		const start = this.listEl.querySelector<HTMLElement>(".oc-ai-start");
		if (!start) return;
		start.scrollIntoView({ block: "start" });
		// You clicked to ask, so the keyboard goes to the first clip AI found: j/k and Sidebar Jump start there.
		const at = this.containerEl.doc.activeElement;
		if (!this.deep.length || (!fromHere && (!this.containerEl.contains(at) || at === this.searchEl))) return;
		const first = Array.from(this.listEl.querySelectorAll<HTMLElement>(".oc-card")).find((c) => start.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING);
		if (!first) return;
		markCurrentCard(this.listEl, first.dataset.id ?? "");
		first.focus({ preventScroll: true });
	}

	private async findByMeaning(words: string, jump = false) {
		// Asked from the library itself (not its search box): the keyboard goes to what AI found. Read now, as the
		// button you clicked is gone once the list redraws.
		const at = this.containerEl.doc.activeElement;
		const fromHere = this.containerEl.contains(at) && at !== this.searchEl;
		this.meaningLooking = words;
		this.deepFor = words;
		this.draw();
		if (jump) this.showAi();
		try {
			await this.addMeaning(words);
		} finally {
			this.meaningLooking = "";
			this.meaningFor = words;
			if (!this.closed) {
				this.draw();
				// Wherever you asked from, the answer is where you look.
				if (this.deepFor === words) this.showAi(fromHere);
			}
		}
	}

	focusSearch() {
		this.searchEl.focus();
		this.searchEl.select();
	}

	private foldAll(fold: boolean) {
		this.collapsed.clear();
		if (fold) for (const g of groupHits(this.hits, this.q.group, kindName)) this.collapsed.add(g.key);
		this.draw();
	}

	private moreMenu(e: MouseEvent) {
		const m = new Menu();
		m.addItem((i) => i.setTitle(this.selecting ? "Stop selecting" : "Select clips").setIcon("check-square").onClick(() => this.toggleSelect()));
		m.addItem((i) => i.setTitle("Tidy clips").setIcon("wand").onClick(() => this.plugin.openTidy()));
		m.addItem((i) => i.setTitle("Clips for today").setIcon("sunrise").onClick(() => this.setQuery({ text: "is:today" })));
		m.addItem((i) => i.setTitle("Save copied text as a clip").setIcon("clipboard-paste").onClick(() => void this.plugin.saveCopied()));
		m.addItem((i) => i.setTitle("Notes with highlights saved for them").setIcon("pen-line").onClick(() => openWriting(this.plugin)));
		m.addSeparator();
		m.addItem((i) => i.setTitle("Count uses again").setIcon("refresh-cw").onClick(() => void this.plugin.store.rebuild(true)));
		m.addItem((i) => i.setTitle("Settings").setIcon("settings").onClick(() => this.plugin.openSettings()));
		showMenu(m, e);
	}

	/** Esc while selecting stops selecting, and the cursor stays on the clip. */
	private stopSelecting(): boolean {
		if (!this.selecting) return false;
		this.toggleSelect();
		return true;
	}

	private toggleSelect() {
		this.selecting = !this.selecting;
		this.selected.clear();
		this.containerEl.toggleClass("is-selecting", this.selecting);
		this.drawSelectBar();
		this.draw();
	}

	private drawSelectBar() {
		const bar = this.selectBar;
		bar.empty();
		bar.toggleClass("is-hidden", !this.selecting);
		if (!this.selecting) return;
		const n = this.selected.size;
		bar.createSpan({ cls: "oc-select-count", text: n ? `${n} selected` : Platform.isMobile ? "Tap clips to select" : "Click clips or press Space to select" });
		const picked = (): Clip[] => [...this.selected].map((id) => this.plugin.store.byId.get(id)).filter((c): c is Clip => !!c);
		const btn = (icon: string, label: string, run: () => void) => {
			const b = iconButton(bar, icon, label, run, "oc-tool oc-tool-icon");
			b.disabled = !n;
		};
		const allBtn = bar.createEl("button", { cls: "oc-tool", text: "All", attr: { type: "button" } });
		allBtn.addEventListener("click", () => {
			const every = this.hits.every((h) => this.selected.has(h.clip.id));
			this.selected.clear();
			if (!every) for (const h of this.hits) this.selected.add(h.clip.id);
			this.draw();
			this.drawSelectBar();
		});
		btn("star", "Star", () => {
			this.plugin.setFlagUndo(picked().map((c) => c.id), "star", true, (k) => (k ? `Starred ${plural(k, "clip")}.` : "These clips are starred already."));
		});
		btn("tags", "Tags", () => new TagsModal(this.plugin, picked()).open());
		btn("copy", "Copy as quotes", () => void this.plugin.copyMany(picked()));
		btn(this.q.saved === "archived" ? "archive-restore" : "archive", this.q.saved === "archived" ? "Bring back" : "Archive", () => {
			const back = this.q.saved === "archived";
			this.plugin.setFlagUndo(picked().map((c) => c.id), "arch", !back, (k) => `${back ? "Brought back" : "Archived"} ${plural(k, "clip")}.`);
			this.selected.clear();
		});
		iconButton(bar, "x", "Stop selecting", () => this.toggleSelect(), "oc-tool oc-tool-icon");
	}
}

/** Matches that fit every word of the search well, not only loosely. */
function strongHits(hits: Hit[], words: string): Hit[] {
	const n = words.split(/\s+/).filter(Boolean).length;
	return hits.filter((h) => h.score >= 8 * n);
}

interface ToolButton {
	el: HTMLElement;
	label: HTMLElement;
	/** Shows a number after the label, or hides it for 0. */
	badge(n: number): void;
}

/** A button in the toolbar, made as Obsidian's Bases makes them: an icon and a word, with no box. */
function toolButton(bar: HTMLElement, cls: string, icon: string, label: string, click: (e: MouseEvent) => void): ToolButton {
	const item = bar.createDiv({ cls: "bases-toolbar-item " + cls });
	const b = item.createDiv({ cls: "text-icon-button tappable", attr: { role: "button", tabindex: "0", "aria-label": label } });
	setIcon(b.createSpan({ cls: "text-button-icon" }), icon);
	const text = b.createSpan({ cls: "text-button-label", text: label });
	const flair = b.createSpan({ cls: "flair toolbar-badge is-hidden" });
	// Menus open under the button, from a click or from the keyboard, in the window the button is in.
	const open = () => {
		const r = b.getBoundingClientRect();
		click(new MouseEvent("click", { clientX: r.left, clientY: r.bottom, view: b.win }));
	};
	b.addEventListener("click", open);
	b.addEventListener("keydown", (e) => {
		if (e.key !== "Enter" && e.key !== " ") return;
		e.preventDefault();
		open();
	});
	return {
		el: item,
		label: text,
		badge: (n) => {
			flair.setText(String(n));
			flair.toggleClass("is-hidden", !n);
		},
	};
}
