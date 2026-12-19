// The side bar: clips that fit the note you are writing. In a clip note it lists that note's clips and their uses.
import { ItemView, MarkdownView, Menu, Platform, setIcon, TFile, type WorkspaceLeaf } from "obsidian";
import type ClipsPlugin from "./main";
import { blend, Relater } from "./relate";
import { GET_MB } from "./meaning";
import { aiFind, clipCard, type CardOptions } from "./ui";
import type { Clip } from "./model";
import { fuzzyMatch, plural } from "./text";
import { holdFocus, listKeys, searchKeys, viewScope } from "./vim";

export const PANEL_VIEW = "clips-panel";

/** The name of the group of clips already used in the open note. */
const USED = "Used in this note";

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
		this.navButton(bar, "corner-down-left", "Put a clip in", () => this.plugin.openPicker());
		this.navButton(bar, "library", "Open library", () => this.plugin.openLibrary({}, true));
		this.navButton(bar, "layout-list", "Card look", (e) => this.lookMenu(e));
		// Obsidian's own search box, under the buttons, as in the Search pane.
		const search = root.createDiv({ cls: "oc-panel-search" }).createDiv({ cls: "search-input-container" });
		this.searchEl = search.createEl("input", { attr: { type: "search", placeholder: "Search all clips", "aria-label": "Search all clips", enterkeyhint: "search", spellcheck: "false" } });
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
		this.headEl = root.createDiv({ cls: "oc-panel-head" });
		this.bodyEl = root.createDiv({ cls: "oc-panel-body" });
		const keys = { plugin: this.plugin, list: this.bodyEl, search: this.searchEl, deeper: () => this.searchDeeper() };
		this.registerDomEvent(this.searchEl, "keydown", searchKeys(keys, () => {
			this.searchEl.value = "";
			void this.draw();
		}));
		this.registerDomEvent(this.bodyEl, "keydown", listKeys(keys));
		viewScope(this, keys);

		this.registerEvent(this.app.workspace.on("active-leaf-change", (leaf) => {
			if (leaf?.view instanceof MarkdownView) this.follow(leaf.view.file);
		}));
		this.registerEvent(this.app.workspace.on("file-open", (f) => {
			if (f && f.extension === "md") this.follow(f);
		}));
		this.registerEvent(this.app.workspace.on("editor-change", (_e, info) => {
			if (!info.file || info.file !== this.file) return;
			const when = this.plugin.settings.panelUpdate;
			if (when !== "switch") this.soon(when === "live" ? 1500 : 8000);
		}));
		this.registerEvent(this.plugin.store.on("change", () => this.soon(200)));
		this.registerEvent(this.plugin.store.on("state", () => this.soon(200)));
		this.follow(this.plugin.target.file());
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
		const back = holdFocus(this.bodyEl);
		await this.drawNow();
		// The count under Search: every clip shown, from matches, meaning search and AI.
		this.headEl.querySelector(".oc-search-count")?.setText(plural(this.bodyEl.querySelectorAll(".oc-card").length, "clip"));
		// The AI button shows only with AI set up, and is lit while AI's part is shown for this search.
		this.deeperBtn.toggleClass("is-hidden", !this.plugin.ai.usable());
		this.deeperBtn.toggleClass("is-active", !!this.meaning && this.meaning.query === this.searchEl.value.trim());
		back();
	}

	private async drawNow() {
		const gen = ++this.drawGen;
		const store = this.plugin.store;
		const body = this.bodyEl;
		const head = this.headEl;
		head.empty();
		body.empty();
		const f = this.file;
		const query = this.searchEl.value.trim();

		if (this.plugin.store.needsFolders) {
			this.empty("No clip folders yet", "Pick the folders that hold your clips.", "Set up", () => this.plugin.openSetup());
			return;
		}
		if (!store.ready) {
			body.createDiv({ cls: "oc-loading", text: "Reading your clips…" });
			return;
		}

		// Searching shows every clip that matches, in any note.
		if (query) {
			const hits = store.clips
				.filter((c) => !store.state(c.id).arch)
				.map((c) => ({ c, m: fuzzyMatch(query, c.text + "\n" + c.source + "\n" + c.tags.map((t) => "#" + t).join(" ")) }))
				.filter((x) => x.m)
				.sort((a, b) => (b.m?.score ?? 0) - (a.m?.score ?? 0) || b.c.clipped - a.c.clipped)
				.slice(0, 60);
			// "4 clips" under the search box, as Obsidian's Search pane says "265 results".
			head.addClass("search-results-info");
			head.createDiv({ cls: "search-results-result-count oc-search-count", text: plural(hits.length, "clip") });
			this.wordIds = new Set(hits.map((h) => h.c.id));
			this.results(body, hits.map((h) => ({ c: h.c, ranges: h.m?.ranges.filter((r) => r[1] <= h.c.text.length) })));
			// AI's finds come right after the word matches: AI read the clips close in meaning too, and judged them better.
			const found = this.meaning?.query === query ? (this.meaning.clips ?? []).filter((c) => !this.wordIds.has(c.id)).slice(0, 40) : [];
			if (found.length) {
				body.createDiv({ cls: "oc-divider oc-ai-start", text: "Found by AI" });
				this.results(body, found.map((c) => ({ c })));
			}
			// Meaning search on this device: clips close in meaning, right away, with no AI.
			const meaning = this.plugin.meaning;
			if (meaning.usable("search")) {
				const pool = store.clips.filter((c) => !store.state(c.id).arch);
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
			const m = this.meaning?.query === query ? this.meaning : null;
			if (m) {
				if (!m.clips) body.createDiv({ cls: "oc-loading oc-pad oc-ai-start", text: "AI is looking…" });
				else if (!found.length)
					body.createDiv({ cls: "oc-muted oc-pad oc-ai-start", text: this.plugin.ai.lastError ? "AI did not answer. " + this.plugin.ai.lastError : "Nothing close in meaning either. Try other words." });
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
			this.empty("Open a note", "Clips that fit the note you are writing show here.", "", () => undefined);
			return;
		}

		// A clip note: its clips, with how often each is used.
		const own = store.byPath.get(f.path);
		if (own?.length) {
			head.createDiv({ cls: "oc-panel-title", text: "Clips in this note" });
			const used = own.filter((c) => c.uses.length).length;
			head.createDiv({ cls: "oc-panel-sub", text: `${plural(own.length, "clip")} · ${used} used` });
			const sorted = [...own].sort((a, b) => store.place(a, f.path).line - store.place(b, f.path).line);
			// In book order, under each chapter, as the Outline shows headings. Pages and times are not chapters:
			// with those (or none), all of them sit under the note's name.
			const where = (c: Clip) => store.place(c, f.path).where.trim();
			const name = sorted[0].source || f.basename;
			const chapters = new Set(sorted.map(where));
			const byChapter = chapters.size > 1 && chapters.size <= sorted.length / 2 && ![...chapters].some((w) => /^(page|p\.)?\s*\d|^\d+:\d/i.test(w));
			this.results(body, sorted.map((c) => ({ c })), {
				keyOf: (c) => (byChapter && where(c) ? where(c) : name),
				card: (c) => ({ onOpen: () => void this.plugin.openPlace(c, store.place(c, f.path)) }),
			});
			return;
		}

		// A drawing is not writing: no clips for it, but search still works.
		const fm = this.app.metadataCache.getFileCache(f)?.frontmatter;
		if (!this.plugin.settings.panelDrawings && (f.path.endsWith(".excalidraw.md") || fm?.["excalidraw-plugin"] !== undefined)) {
			this.empty("A drawing", "Clips show for notes you write. Search above to find one.", "", () => undefined);
			return;
		}

		// Any other note: the clips that fit it.
		const text = await this.noteText();
		if (gen !== this.drawGen) return;
		if (this.file !== f) return;
		const cache = this.app.metadataCache.getFileCache(f);
		const tags = [...(cache?.tags ?? []).map((t) => t.tag.slice(1)), ...toList(cache?.frontmatter?.tags), ...toList(cache?.frontmatter?.topics)];
		const usedHere = store.clips.filter((c) => c.uses.some((u) => u.path === f.path));
		const skip = new Set(usedHere.map((c) => c.id));
		for (const c of store.clips) if (store.state(c.id).arch) skip.add(c.id);
		const ranked = this.relaterNow().rank(f.basename + "\n" + f.basename + "\n" + text, tags, [], skip, this.plugin.settings.panelCount + 10);
		let order = ranked;
		// Meaning search on this device: clips close in meaning join the clips that share words.
		const byMeaning = this.plugin.meaning.usable("sidebar") && text.trim().split(/\s+/).length >= 5;
		if (byMeaning) {
			const near = this.plugin.meaning.near(f.basename + ". " + text, store.clips, skip, this.plugin.settings.panelCount + 10, 1024);
			order = blend(ranked, near.map((n) => n.clip.id));
		}
		if (!byMeaning && this.picks && this.picksFor === f.path) {
			const pickSet = new Set(this.picks);
			order = [...this.picks.map((id) => ranked.find((r) => r.id === id)).filter((r): r is (typeof ranked)[number] => !!r), ...ranked.filter((r) => !pickSet.has(r.id))];
		}
		const max = Math.min(order.length, this.plugin.settings.panelCount);
		order = order.slice(0, Math.min(this.shown || this.step, max));

		head.createDiv({ cls: "oc-panel-title", text: "For this note" });
		head.createDiv({ cls: "oc-panel-sub", text: f.basename });

		// The clips you already put in this note: one group at the top, folded or open as set in Settings.
		if (usedHere.length && this.plugin.settings.panelUsed !== "hidden") this.results(body, usedHere.map((c) => ({ c })), { keyOf: () => USED });

		if (!order.length) {
			body.createDiv({ cls: "oc-muted oc-pad", text: text.trim().split(/\s+/).length < 5 ? "Write a few lines, and clips that fit show here." : "No clips fit this note yet. Search above to find one." });
		}
		// Under each book or video, the best one first, as Obsidian's Search groups by note.
		const why = new Map(order.map((r) => [r.id, r.why]));
		this.results(body, order.map((r) => store.byId.get(r.id)).filter((c): c is Clip => !!c).map((c) => ({ c })), { card: (c) => this.look(why.get(c.id)) });
		if (order.length < max) {
			const more = body.createEl("button", { cls: "oc-link-btn oc-more", text: this.plugin.settings.panelMore === "all" ? `Show all ${max}` : `Show ${Math.min(this.step, max - order.length)} more`, attr: { type: "button" } });
			more.addEventListener("click", () => {
				this.shown = this.plugin.settings.panelMore === "all" ? max : (this.shown || this.step) + this.step;
				void this.draw();
			});
		}

		// Quietly reorder by meaning when AI is set up: once per note, after the text settles.
		if (!byMeaning && this.plugin.ai.usable() && this.plugin.settings.ai.meaning && this.plugin.settings.ai.order && !this.picks && this.picksTried !== f.path && ranked.length >= 3 && text.split(/\s+/).length >= 25) {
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

	/**
	 * Search results as Obsidian's Search pane shows them: under the name of each book or video, with an arrow to
	 * fold it and a count, and its clips in a box below. In the order found: the best group first.
	 */
	private results(body: HTMLElement, list: { c: Clip; ranges?: CardOptions["ranges"] }[], o: GroupOptions = {}) {
		// Words a clip found by meaning or AI is shown around: the search, then AI's other words for it.
		const query = this.searchEl.value.trim();
		const focus = query ? [...query.split(/\s+/), ...this.plugin.ai.knownWords(query)] : undefined;
		const keyOf = o.keyOf ?? ((c: Clip) => c.source || "—");
		const groups = new Map<string, typeof list>();
		for (const x of list) {
			const key = keyOf(x.c);
			if (!groups.has(key)) groups.set(key, []);
			groups.get(key)?.push(x);
		}
		for (const [source, items] of groups) {
			const shut = this.folded.has(source);
			const group = body.createDiv({ cls: "search-result tree-item oc-result" + (shut ? " is-collapsed" : "") });
			const title = group.createDiv({ cls: "search-result-file-title tree-item-self is-clickable", attr: { role: "button", tabindex: "0", "aria-expanded": String(!shut) } });
			const arrow = title.createDiv({ cls: "tree-item-icon collapse-icon" + (shut ? " is-collapsed" : "") });
			setIcon(arrow, "right-triangle");
			title.createDiv({ cls: "tree-item-inner", text: source });
			title.createDiv({ cls: "tree-item-flair-outer" }).createSpan({ cls: "tree-item-flair", text: String(items.length) });
			// Folds in place, with no redraw, so the keyboard cursor stays on the group.
			title.addEventListener("click", () => {
				const fold = !this.folded.has(source);
				if (fold) this.folded.add(source);
				else this.folded.delete(source);
				group.toggleClass("is-collapsed", fold);
				arrow.toggleClass("is-collapsed", fold);
				title.setAttr("aria-expanded", String(!fold));
			});
			// Enter or Space folds, as in Obsidian's own tree; left folds and right opens.
			title.addEventListener("keydown", (e) => {
				const fold = this.folded.has(source);
				if (e.key === "Enter" || e.key === " " || (e.key === "ArrowLeft" && !fold) || (e.key === "ArrowRight" && fold)) {
					e.preventDefault();
					title.click();
				}
			});
			const matches = group.createDiv({ cls: "search-result-file-matches" });
			for (const x of items) {
				const card = clipCard(matches, this.plugin, x.c, { ...this.look(), here: true, ranges: x.ranges, focus, onOpen: () => this.plugin.pickPart(x.c), ...o.card?.(x.c) });
				card.addClass("search-result-file-match");
				// The matched words in Obsidian's own highlight.
				card.querySelectorAll(".oc-hit").forEach((h) => h.addClass("search-result-file-matched-text"));
			}
		}
	}

	/** An icon button in the top row, as Obsidian makes them above the file list. */
	private navButton(bar: HTMLElement, icon: string, label: string, click: (e: MouseEvent) => void): HTMLElement {
		const b = bar.createDiv({ cls: "clickable-icon nav-action-button", attr: { "aria-label": label, role: "button", tabindex: "0" } });
		setIcon(b, icon);
		b.addEventListener("click", click);
		b.addEventListener("keydown", (e) => {
			if (e.key !== "Enter" && e.key !== " ") return;
			e.preventDefault();
			const r = b.getBoundingClientRect();
			click(new MouseEvent("click", { clientX: r.left, clientY: r.bottom, view: b.win }));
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
		m.showAtMouseEvent(e);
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
		return !!this.searchEl?.value.trim();
	}

	/**
	 * Search deeper with AI for what is in the search box, from Enter or the command. The list moves to the part
	 * AI fills, so there is no scrolling down. False when there is no search, no AI, or AI has looked already.
	 */
	searchDeeper(): boolean {
		const query = this.searchEl?.value.trim();
		if (!query || !this.plugin.ai.usable()) return false;
		if (this.meaning?.query === query) {
			this.showAi();
			return true;
		}
		void this.findByMeaning(query, true);
		return true;
	}

	/** Moves the list to where AI's part starts. */
	private showAi() {
		this.bodyEl.querySelector(".oc-ai-start")?.scrollIntoView({ block: "start" });
	}

	private async findByMeaning(query: string, jump = false) {
		this.meaning = { query, clips: null };
		await this.draw();
		if (jump) this.showAi();
		const store = this.plugin.store;
		const pool = store.clips.filter((c) => !store.state(c.id).arch);
		const clips = await aiFind(this.plugin, query, pool, new Set(this.wordIds));
		if (this.meaning?.query !== query) return;
		this.meaning = { query, clips: clips ?? [] };
		await this.draw();
		if (jump) this.showAi();
	}

	/**
	 * Under the results from this device: AI can look deeper, when it is set up. With nothing found, a box with a
	 * button. With results, a small link under them. AI's finds go right after the word matches, without repeats.
	 */
	private deeper(body: HTMLElement, query: string, shownCount: number, drawn: boolean) {
		const m = this.meaning?.query === query ? this.meaning : null;
		const ai = this.plugin.ai;
		const none = shownCount === 0;
		if (m && !m.clips) {
			body.createDiv({ cls: "oc-loading oc-pad oc-ai-start", text: "AI is looking…" });
			return;
		}
		if (m) {
			// AI's finds are drawn already, right after the word matches.
			if (drawn) return;
			if (none) this.empty("No clips match", ai.lastError ? "AI did not answer. " + ai.lastError : "AI found nothing either. Try other words.", "", () => undefined);
			else body.createDiv({ cls: "oc-muted oc-pad oc-ai-start", text: ai.lastError ? "AI did not answer. " + ai.lastError : "AI found nothing more." });
			return;
		}
		if (!ai.usable()) {
			if (none) this.empty("No clips match", "Nothing close in meaning either. Try other words.", "", () => undefined);
			return;
		}
		if (none) this.empty("No clips match", "Nothing close in meaning either. AI can look deeper.", "Search deeper with AI", () => void this.findByMeaning(query));
		else body.createEl("button", { cls: "oc-link-btn oc-more oc-deeper", text: "Search deeper with AI", attr: { type: "button" } }).addEventListener("click", () => void this.findByMeaning(query));
	}

	private empty(title: string, text: string, button: string, onClick: () => void) {
		const box = this.bodyEl.createDiv({ cls: "oc-empty is-small" });
		box.createDiv({ cls: "oc-empty-title", text: title });
		box.createDiv({ cls: "oc-empty-text", text });
		if (button) box.createEl("button", { cls: "mod-cta", text: button }).addEventListener("click", onClick);
	}
}

function toList(v: unknown): string[] {
	if (Array.isArray(v)) return v.filter((x): x is string => typeof x === "string").map((s) => s.replace(/\[\[|\]\]/g, ""));
	if (typeof v === "string") return v.split(/[,\s]+/).filter(Boolean);
	return [];
}

