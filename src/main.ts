import { cleanSettings as cleanNearby } from "./nearby/settings";
import { EditorView, type ViewUpdate } from "@codemirror/view";
import { NearbyEngine } from "./nearby/engine";
import { ItemView, MarkdownRenderer, MarkdownView, Menu, Notice, Platform, Plugin, TFile, TFolder, type Editor, type ViewStateResult, type WorkspaceLeaf } from "obsidian";
import CHANGELOG from "../CHANGELOG.md";
import { Ai } from "./ai";
import { badgeExtension, badgePostProcessor, redrawBadges } from "./badges";
import { appendTo, originalLink, Target, wayById, wayString, wayText, wayTextNow } from "./insert";
import { LIBRARY_VIEW, LibraryView } from "./library";
import { ClipSuggest, SetupModal, TidyModal } from "./modals";
import { queryCtx, setFlag, type Clip, type ClipState, type Entity, type Place, type Query, type StateFlag } from "./model";
import { AnalysisIndex } from "./analysisIndex";
import { dailyPicks, dayKey } from "./review";
import { noteName, obsiNote, readObsi } from "./obsiFile";
import { PANEL_VIEW, PanelView } from "./panel";
import { Relater } from "./relate";
import { mergeData, PHONE_SECRET, type PluginData, type Settings } from "./settings";
import { PartPicker } from "./picker";
import { ClipsSettingTab } from "./settingsTab";
import { AiSetupModal, finishPhoneLink } from "./aiSetup";
import type { AiTarget } from "./ai";
import { ClipStore } from "./store";
import { MeaningIndex } from "./meaning";
import { hashId, keywords, normalize, plural } from "./text";
import { linkToOpen, originalToOpen } from "./links";
import { addKeepItems, NotePicker, UsesModal } from "./ui";
import { clipAtCursor, colourFor, ColourKeys, gather, goToEntity, isWebNote, makeClipNote, nameColours, openWriting, recolour, saveFor, waitingHere, watchWritingNotes } from "./tools";
import { colourLabel } from "./colours";
import { openFind } from "./findModal";
import { KnowledgeStore } from "./knowledgeStore";
import { entityKind, isKnowledgePath, takeFor } from "./knowledge";
import { AskModal, EverythingModal, hubUnderCursor, pickEverything } from "./knowledgeUi";

export default class ClipsPlugin extends Plugin {
	data!: PluginData;
	store!: ClipStore;
	ai!: Ai;
	meaning!: MeaningIndex;
	/** Follow the paragraph (was the Nearby plugin): reads nothing until the side bar first follows one. */
	nearby!: NearbyEngine;
	analysis!: AnalysisIndex;
	/** What the Obsi apps learned about each item: Obsi/<App>/Knowledge/*.json. */
	knowledge!: KnowledgeStore;
	/** The words you gave your highlight colours, here and in the Obsi apps. */
	colours!: ColourKeys;
	target!: Target;
	private saveTimer = 0;
	/** data.json has changes not yet written. */
	private unsaved = false;
	private unloaded = false;
	private settingTab!: ClipsSettingTab;
	private autoTagging = false;

	/** The same object as data.settings. */
	settings!: Settings;

	async onload() {
		this.data = mergeData(await this.loadSafely());
		this.settings = this.data.settings;
		void this.bringNearby();
		this.target = new Target(this.app);
		this.ai = new Ai(this.app, () => this.data, () => this.saveSoon());
		const dir = this.manifest.dir ?? `${this.app.vault.configDir}/plugins/clips`;
		this.analysis = new AnalysisIndex(this.app, () => this.store.clips);
		const vault = this.app.vault;
		this.knowledge = new KnowledgeStore(
			{
				files: () => vault.getFiles().filter((f) => isKnowledgePath(f.path)).map((f) => ({ path: f.path, size: f.stat.size })),
				read: async (path) => {
					const f = vault.getFileByPath(path);
					return f ? vault.cachedRead(f) : null;
				},
				size: (path) => vault.getFileByPath(path)?.stat.size ?? -1,
			},
			// Takes from a record go on its clips, and every list draws again.
			() => this.analysis.trigger("change"),
		);
		this.analysis.fromRecord = (item, block) => {
			const rec = this.knowledge.forNote(item);
			const t = rec ? takeFor(rec, block) : null;
			if (!t) return null;
			const about: Entity[] = [];
			for (const e of t.ents) {
				const f = e.note ? vault.getFileByPath(e.note) : null;
				if (f) about.push({ path: f.path, name: e.n, kind: entityKind(e.k) });
			}
			return { take: t.take, about };
		};
		this.store = new ClipStore({ app: this.app, data: this.data, saveSoon: () => this.saveSoon(), dir, onMerged: (clips) => this.analysis.join(clips) });
		this.meaning = new MeaningIndex(this.app, dir, () => this.settings.index, () => this.store.clips);
		this.nearby = new NearbyEngine(this);
		// The paragraph you write: read again when you stop typing, or soon after the cursor moves to another one.
		this.registerEditorExtension(
			EditorView.updateListener.of((u: ViewUpdate) => {
				if (!this.settings.panelFollow) return;
				if (u.docChanged) this.nearby.edited(true);
				else if (u.selectionSet || u.focusChanged) this.nearby.edited(false);
			}),
		);
		queryCtx.today = () => new Set(this.todayClips().map((c) => c.id));
		this.colours = new ColourKeys(this);
		queryCtx.colourOf = (w) => colourFor(this, w);
		queryCtx.colourName = (id) => this.colourLabel(id);

		this.registerView(LIBRARY_VIEW, (leaf) => new LibraryView(leaf, this));
		this.registerView(PANEL_VIEW, (leaf) => new PanelView(leaf, this));
		this.registerView(WHATS_NEW_VIEW, (leaf) => new WhatsNewView(leaf, this));
		this.settingTab = new ClipsSettingTab(this.app, this);
		this.addSettingTab(this.settingTab);
		// An Obsi app on the phone answers a link request here.
		this.registerObsidianProtocolHandler("clips-ai", (params) => void this.handleLink(params));
		this.registerEditorExtension(badgeExtension(this));
		this.registerMarkdownPostProcessor(badgePostProcessor(this));

		this.addRibbonIcon("quote", "Open clip library", () => this.openLibrary());
		this.addCommands();
		this.addMenus();

		this.registerEvent(this.app.workspace.on("active-leaf-change", (leaf) => {
			this.target.track(leaf);
			// You went back to the note by yourself: Clips stays where it is.
			if (leaf?.view instanceof MarkdownView) this.under = null;
		}));
		this.target.onBack = () => void this.backUnder(this.under);
		this.registerEvent(this.app.vault.on("modify", (f) => {
			if (f instanceof TFile && f.extension === "json") this.knowledge.changed(f.path);
			if (!(f instanceof TFile) || f.extension !== "md") return;
			this.store.noteChanged(f.path);
			this.colours.changed(f.path);
		}));
		this.registerEvent(this.app.vault.on("create", (f) => {
			if (f instanceof TFile && f.extension === "json") this.knowledge.changed(f.path);
			if (!(f instanceof TFile) || f.extension !== "md") return;
			this.store.noteChanged(f.path);
			this.colours.changed(f.path);
		}));
		this.registerEvent(this.app.vault.on("delete", (f) => {
			if (!(f instanceof TFile)) return;
			this.knowledge.removed(f.path);
			this.store.noteDeleted(f.path);
			this.colours.changed(f.path);
			this.analysis.noteGone(f.path);
		}));
		watchWritingNotes(this);
		this.registerEvent(this.app.vault.on("rename", (f, old) => {
			if (f instanceof TFile) {
				this.knowledge.renamed(f.path, old);
				this.store.noteRenamed(f.path, old);
				this.colours.changed(f.path);
				this.colours.changed(old);
				this.analysis.noteGone(old);
				this.analysis.noteChanged(f);
			} else if (f instanceof TFolder) this.folderRenamed(f.path, old);
		}));
		this.registerEvent(this.app.metadataCache.on("resolved", () => {
			this.store.metaReady();
			this.store.usesSoon();
			// Analyses are found by their type, so the first full read of the notes' details finds them all.
			if (!this.analysisFound && this.store.ready) {
				this.analysisFound = true;
				void this.analysis.build();
			}
		}));
		// A clip note's details (title, author, tags) can change without its clips changing.
		this.registerEvent(this.app.metadataCache.on("changed", (f) => {
			if (this.store.isSource(f.path)) this.store.noteChanged(f.path);
			this.analysis.noteChanged(f);
		}));
		this.registerEvent(this.store.on("change", () => redrawBadges(this)));
		// An analysis came or changed: its clips get their take, and every list draws again.
		this.registerEvent(this.analysis.on("change", () => {
			this.analysis.join(this.store.clips);
			this.today = null;
			this.store.trigger("change");
		}));
		this.registerEvent(this.app.workspace.on("file-menu", (menu, file) => {
			if (file instanceof TFile && file.extension === "md" && isWebNote(this, file)) {
				menu.addItem((i) => i.setTitle("Make this a clip").setIcon("quote").onClick(() => void makeClipNote(this, file)));
			}
			if (!(file instanceof TFile) || file.extension !== "obsi") return;
			menu.addItem((i) => i.setTitle("Make a clip note").setIcon("quote").onClick(() => void this.importObsi(file)));
		}));
		this.registerEvent(this.meaning.on("state", () => {
			this.settingTab.update();
			this.redrawMeaning();
		}));
		this.registerEvent(this.app.secretStorage.on("changed", () => this.settingTab.update()));

		this.app.workspace.onLayoutReady(() => void this.start());
	}

	/**
	 * Once: the Nearby plugin's settings come over, and someone who used Nearby gets the side bar following the
	 * paragraph, so nothing is lost when Nearby goes.
	 */
	private async bringNearby() {
		if (this.settings.nearbyImported) return;
		this.settings.nearbyImported = true;
		try {
			const file = `${this.app.vault.configDir}/plugins/nearby/data.json`;
			if (await this.app.vault.adapter.exists(file)) this.settings.nearby = cleanNearby(JSON.parse(await this.app.vault.adapter.read(file)));
			const enabled = (this.app as unknown as { plugins?: { enabledPlugins?: Set<string> } }).plugins?.enabledPlugins;
			if (enabled?.has("nearby")) this.settings.panelFollow = true;
		} catch {
			// Nearby's settings could not be read: the defaults stay.
		}
		this.saveSoon();
	}

	onunload() {
		this.unloaded = true;
		this.store.stop();
		this.colours.stop();
		this.meaning.stop();
		this.nearby.stop();
		this.analysis.stop();
		this.knowledge.stop();
		window.clearTimeout(this.saveTimer);
		// Only write what changed here: an untouched copy must not undo what another device synced.
		if (this.unsaved) void this.saveData(this.data);
	}

	/**
	 * Reads data.json. A file that is there but cannot be read (a broken sync) is kept as data.json.bak
	 * before anything is written over it, and you are told.
	 */
	private async loadSafely(): Promise<unknown> {
		let raw: unknown = null;
		try {
			raw = await this.loadData();
		} catch {
			raw = null;
		}
		if (raw && typeof raw === "object") return raw;
		const dir = this.manifest.dir ?? `${this.app.vault.configDir}/plugins/clips`;
		const file = `${dir}/data.json`;
		try {
			const adapter = this.app.vault.adapter;
			if (await adapter.exists(file)) {
				const text = await adapter.read(file);
				if (text.trim()) {
					await adapter.write(`${dir}/data.json.bak`, text);
					new Notice("Clips could not read its saved settings. A copy is kept as data.json.bak in the plugin folder. Clips starts with its defaults.", 15000);
				}
			}
		} catch {
			// Nothing to keep.
		}
		return raw;
	}

	/** data.json was changed by sync from another device: use it, and show it. */
	async onExternalSettingsChange() {
		let raw: unknown;
		try {
			raw = await this.loadData();
		} catch {
			return;
		}
		if (!raw || typeof raw !== "object") return;
		const before = this.data.settings;
		const fresh = mergeData(raw);
		window.clearTimeout(this.saveTimer);
		this.unsaved = false;
		// The same object stays in use everywhere, so its contents are swapped in place.
		Object.assign(this.data, fresh);
		this.settings = this.data.settings;
		const changed = (k: keyof Settings) => JSON.stringify(before[k]) !== JSON.stringify(this.settings[k]);
		if ((["scope", "folders", "ignoreFolders", "marks", "plainQuotes", "minWords", "countQuotes"] as const).some(changed)) void this.store.rebuild();
		else this.store.trigger("change");
		this.settingTab.update();
		this.redrawPanel();
		redrawBadges(this);
	}

	/** A folder was renamed: clip folders and folders left out follow it. */
	private folderRenamed(path: string, old: string) {
		const move = (list: string[]) => list.map((d) => (d === old ? path : d.startsWith(old + "/") ? path + d.slice(old.length) : d));
		const folders = move(this.settings.folders);
		const ignore = move(this.settings.ignoreFolders);
		if (folders.join("\n") === this.settings.folders.join("\n") && ignore.join("\n") === this.settings.ignoreFolders.join("\n")) return;
		this.settings.folders = folders;
		this.settings.ignoreFolders = ignore;
		this.saveSoon();
		this.settingTab.update();
	}

	private async start() {
		this.target.track(this.app.workspace.getMostRecentLeaf());
		const fresh = !this.data.welcomed;
		if (fresh) new SetupModal(this).open();
		if (!this.store.needsFolders) await this.store.rebuild();
		this.afterBuild(fresh);
		// Built again once Obsidian has read every note's details (the resolved event), in case some were missing now.
		void this.analysis.build();
		// What the apps learned: read a few files at a time, after everything else has started.
		void this.knowledge.load();
		void this.colours.load();
		// A .obsi file dropped into the vault: offer to make its clip note. Only from now on: Obsidian sends a
		// create for every file while it opens the vault.
		this.registerEvent(this.app.vault.on("create", (f) => {
			if (f instanceof TFile && f.extension === "obsi") void this.offerObsi(f);
		}));
		void this.meaning.start();
		if (this.settings.panelOnStart) void this.openPanel(false);
		this.whatsNewAfterUpdate(fresh);
	}

	private afterBuild(fresh: boolean) {
		if (!this.store.ready || fresh) return;
		void this.autoTags();
	}

	saveSoon() {
		if (this.unloaded) return;
		this.unsaved = true;
		window.clearTimeout(this.saveTimer);
		this.saveTimer = window.setTimeout(() => void this.saveNow(), 600);
	}

	async saveNow() {
		if (this.unloaded) return;
		window.clearTimeout(this.saveTimer);
		this.unsaved = false;
		await this.saveData(this.data);
	}

	/** Called after a setting changes in Settings. */
	settingChanged(key: string) {
		if (key === "panelFollow") for (const v of this.app.workspace.getLeavesOfType(PANEL_VIEW).map((l) => l.view)) if (v instanceof PanelView) v.setFollow(this.settings.panelFollow);
		if (["nearby.words", "nearby.wordTag", "nearby.obsiWords", "nearby.knownWords"].includes(key) && this.nearby.progress.ready) void this.nearby.loadWords().then(() => this.nearby.refresh(true));
		if (["nearby.near", "nearby.notes"].includes(key)) this.nearby.refresh(true);
		if (["marks", "plainQuotes", "minWords", "countQuotes", "scope", "ignoreFolders"].includes(key)) void this.store.rebuild();
		if (key === "scope" && this.store.needsFolders) this.openSetup();
		if (key === "badges" || key === "hideIds") redrawBadges(this);
		if (key.startsWith("colourNames.")) this.colours.update();
		if (key.startsWith("panel") || key === "ai.order") this.redrawPanel();
		if (key === "libraryLook") for (const leaf of this.app.workspace.getLeavesOfType(LIBRARY_VIEW)) if (leaf.view instanceof LibraryView) leaf.view.redraw();
		if (key === "index.on") void this.meaning.turned(this.settings.index.on);
		if (key.startsWith("index.")) this.redrawMeaning();
		if (key.startsWith("ai.") || key.startsWith("index.") || key === "folders") this.settingTab.update();
	}

	/** Saves an AI choice that has passed its test, and turns AI on. */
	useAi(t: AiTarget) {
		this.settings.ai = { ...this.settings.ai, ...t, on: true };
		void this.saveNow();
		this.settingTab.update();
	}

	/** The answer from an Obsi app on this phone, by obsidian://clips-ai. */
	handleLink(params: Record<string, string>) {
		return finishPhoneLink(this, params);
	}

	openAiSetup() {
		new AiSetupModal(this).open();
	}

	/** Turns AI off and removes its key and phone link from this device. */
	forgetAi() {
		const s = this.settings.ai;
		try {
			this.app.secretStorage.setSecret(s.keyName, "");
			this.app.secretStorage.setSecret(PHONE_SECRET, "");
		} catch {
			// Nothing saved.
		}
		this.settings.ai = { ...s, on: false };
		void this.saveNow();
		this.settingTab.update();
		new Notice("AI is off. Its key and links are removed from this device.");
	}

	/** Clips are read from every note. */
	async useWholeVault(openAfter = false) {
		this.settings.scope = "vault";
		this.data.welcomed = true;
		await this.saveNow();
		await this.store.rebuild();
		if (openAfter) {
			new Notice(`Found ${plural(this.store.clips.length, "clip")}`);
			this.openLibrary();
			void this.openPanel(false);
		}
		this.settingTab.update();
	}

	async setFolders(folders: string[], openAfter = false) {
		this.settings.scope = "folders";
		this.settings.folders = folders;
		this.data.welcomed = true;
		await this.saveNow();
		await this.store.rebuild();
		if (openAfter) {
			new Notice(`Found ${plural(this.store.clips.length, "clip")}`);
			this.openLibrary();
			void this.openPanel(false);
		}
	}

	// -----------------------------------------------------------------------
	// Commands and menus
	// -----------------------------------------------------------------------

	// Each command is complete on its own. What acts on one clip also sits in its menu and the editor's
	// right-click menu, and every command can have a key in Settings > Hotkeys.
	private addCommands() {
		this.addCommand({ id: "put-clip", name: "Insert a clip", callback: () => this.openPicker() });
		this.addCommand({ id: "find-and-cite", name: "Find and cite", icon: "text-search", callback: () => this.openFind() });
		this.addCommand({ id: "open-library", name: "Open library", callback: () => this.openLibrary({}, true) });
		this.addCommand({ id: "open-panel", name: "Search in side bar", callback: () => void this.searchPanel() });
		// No key by default: set one in Settings > Hotkeys. Works while the cursor is in a search box.
		this.addCommand({ id: "search-deeper", name: "Search deeper with AI", checkCallback: (checking) => this.searchDeeper(checking) });
		this.addCommand({ id: "save-copied", name: "Save copied text as a clip", callback: () => void this.saveCopied() });
		this.addCommand({ id: "gather", name: "Gather highlights for this note", callback: () => void gather(this) });
		this.addCommand({ id: "writing", name: "Show notes with highlights saved for them", callback: () => openWriting(this) });
		this.addCommand({
			id: "save-for-here",
			name: "Save the clip at the cursor for a note",
			checkCallback: (checking) => {
				const at = clipAtCursor(this);
				if (!at) return false;
				if (!checking) saveFor(this, [at.clip]);
				return true;
			},
		});
		this.addCommand({ id: "go-to-person", name: "Go to a person, place or idea", callback: () => goToEntity(this) });
		this.addCommand({ id: "everything-about", name: "Show everything about a person, place or idea", callback: () => {
			const view = this.app.workspace.getActiveViewOfType(MarkdownView);
			if (view) this.target.track(view.leaf);
			pickEverything(this);
		} });
		this.addCommand({
			id: "ask",
			name: "Ask a question",
			icon: "message-circle-question",
			checkCallback: (checking) => {
				if (!this.ai.usable()) return false;
				if (!checking) {
					const view = this.app.workspace.getActiveViewOfType(MarkdownView);
					if (view) this.target.track(view.leaf);
					new AskModal(this, view?.getMode() === "source" ? view.editor.getSelection().trim().slice(0, 300) : "").open();
				}
				return true;
			},
		});
		this.addCommand({
			id: "open-original-here",
			name: "Open the original of the clip at the cursor",
			checkCallback: (checking) => {
				const at = clipAtCursor(this);
				if (!at || !this.originalFor(at.clip, at.place)) return false;
				if (!checking) this.openOriginal(at.clip, at.place);
				return true;
			},
		});
		this.addCommand({
			id: "open-clip-here",
			name: "Open the clip at the cursor where it was clipped",
			checkCallback: (checking) => {
				const at = clipAtCursor(this);
				if (!at || at.place.path === this.app.workspace.getActiveFile()?.path) return false;
				if (!checking) void this.openPlace(at.clip, at.place);
				return true;
			},
		});
		this.addCommand({
			id: "uses-here",
			name: "Show where the clip at the cursor is used",
			checkCallback: (checking) => {
				const at = clipAtCursor(this);
				if (!at?.clip.uses.length) return false;
				if (!checking) new UsesModal(this, at.clip).open();
				return true;
			},
		});
		this.addCommand({
			id: "colour-here",
			name: "Change the colour of the clip at the cursor",
			checkCallback: (checking) => {
				const at = clipAtCursor(this);
				if (!at || at.place.path !== this.app.workspace.getActiveFile()?.path) return false;
				if (!checking) recolour(this, at.clip, at.place);
				return true;
			},
		});
		this.addCommand({ id: "name-colours", name: "Name highlight colours", callback: () => nameColours(this) });
		// The Undo in the last notice (star, archive, colour, tags), for ten minutes after.
		this.addCommand({
			id: "undo-last",
			name: "Undo the last change",
			icon: "undo-2",
			checkCallback: (checking) => {
				const u = this.undoLast;
				if (!u || Date.now() - u.at > 10 * 60000) return false;
				if (!checking) u.run();
				return true;
			},
		});
		this.addCommand({
			id: "make-clip-note",
			name: "Make this Web Clipper note a clip",
			checkCallback: (checking) => {
				const f = this.app.workspace.getActiveFile();
				if (!f || f.extension !== "md" || !isWebNote(this, f)) return false;
				if (!checking) void makeClipNote(this, f);
				return true;
			},
		});
	}

	/** "Yellow · Idea": a colour and your word for it. */
	colourLabel(id: string): string {
		return colourLabel(id, this.colours.words);
	}

	/** Gives a colour your word. An empty word takes yours away, so the app's word or the colour guide's shows. */
	setColourWord(id: string, word: string) {
		const next = { ...this.settings.colourNames };
		const w = word.trim();
		const app = this.colours.appWords()[id];
		if (w && w !== app) next[id] = w;
		else if (!w && app) next[id] = "";
		else delete next[id];
		this.settings.colourNames = next;
		this.saveSoon();
		this.colours.update();
		this.settingTab.update();
	}

	// -----------------------------------------------------------------------
	// Today's clips, analyses, .obsi files and copied text
	// -----------------------------------------------------------------------

	/** The analyses were read after Obsidian had every note's details. */
	private analysisFound = false;
	private today: { key: string; of: Clip[]; list: Clip[] } | null = null;

	/** A few clips you have not used for a while, the same all day. Clips with an analysis that links much come up more. */
	todayClips(): Clip[] {
		const key = dayKey();
		const clips = this.store.clips;
		if (this.today?.key === key && this.today.of === clips) return this.today.list;
		const list = dailyPicks(clips, (id) => this.store.state(id), (p) => this.analysis.hub(p), 3);
		this.today = { key, of: clips, list };
		return list;
	}

	/** Opens a note, in its open tab or a new one. */
	async openNote(path: string, newTab = false) {
		const f = this.app.vault.getFileByPath(path);
		if (!f) return void new Notice("That note is not in the vault any more.");
		const leaf = newTab ? this.app.workspace.getLeaf("tab") : this.leafFor(f);
		await leaf.openFile(f, { active: true });
	}

	/** The clip note of a .obsi file already in the vault, found by the item's id. */
	private noteForObsi(id: string): TFile | null {
		for (const f of this.app.vault.getMarkdownFiles()) {
			const v = this.app.metadataCache.getFileCache(f)?.frontmatter?.obsi_id as unknown;
			if ((typeof v === "string" || typeof v === "number") && String(v) === id) return f;
		}
		return null;
	}

	/** A .obsi file came into the vault: a notice offers to make its clip note, unless there is one. */
	private async offerObsi(f: TFile) {
		const item = await readObsi(await this.app.vault.readBinary(f)).catch(() => null);
		if (!item || this.noteForObsi(item.id)) return;
		const n = new Notice(`${item.title || f.basename} has ${plural(item.highlights?.length ?? 0, "highlight")}. `, 12000);
		const make = n.messageEl.createEl("a", { text: "Make a clip note", href: "#" });
		make.addEventListener("click", (e) => {
			e.preventDefault();
			n.hide();
			void this.importObsi(f);
		});
	}

	/** Makes a clip note from a .obsi file, next to it, in the shape the Obsi apps write. Opens it when it is there. */
	async importObsi(f: TFile) {
		let item;
		try {
			item = await readObsi(await this.app.vault.readBinary(f));
		} catch {
			item = null;
		}
		if (!item) return void new Notice("This is not a .obsi file Clips can read.");
		const have = this.noteForObsi(item.id);
		if (have) {
			new Notice("This item has a note already. It opens now.");
			return void this.openNote(have.path);
		}
		const folder = f.parent?.path && f.parent.path !== "/" ? f.parent.path + "/" : "";
		let path = `${folder}${noteName(item)}.md`;
		for (let n = 2; this.app.vault.getAbstractFileByPath(path); n++) path = `${folder}${noteName(item)} ${n}.md`;
		try {
			await this.app.vault.create(path, obsiNote(item, dayKey()));
		} catch (e) {
			return void new Notice("Could not make the note: " + errorText(e));
		}
		this.makeSource(path);
		new Notice(`Made ${path.split("/").pop()} with ${plural(item.highlights?.length ?? 0, "highlight")}`);
		await this.openNote(path);
	}

	/** With clip folders set, a note Clips wrote outside them gets its folder added, so its clips count. */
	private makeSource(path: string) {
		if (this.store.isSource(path) || this.settings.scope !== "folders") return;
		const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "/";
		this.settings.folders = [...this.settings.folders, dir];
		this.saveSoon();
		this.settingTab.update();
		new Notice(`${dir} is now one of your clip folders.`);
	}

	/** Where copied text goes: one note of clips, next to the Obsi apps' notes. */
	static readonly INBOX = "Obsi/Clips/Inbox.md";

	/**
	 * Saves the text you copied as a clip, in Obsi/Clips/Inbox.md, with a link back when the copied text has one
	 * (a browser copy often ends with the page's address). Copied text that is a clip already is not saved twice.
	 */
	async saveCopied() {
		let raw = "";
		try {
			raw = await activeWindow.navigator.clipboard.readText();
		} catch {
			// Read below as nothing.
		}
		const url = /(?:^|\s)(https?:\/\/[^\s<>"']+)\s*$/.exec(raw.trim())?.[1] ?? "";
		const text = (url ? raw.trim().slice(0, raw.trim().length - url.length) : raw).replace(/\s+/g, " ").replace(/==/g, "").trim();
		if (!text) return void new Notice("Copy some text first, then save it as a clip.");
		const id = hashId(normalize(text));
		const known = this.store.byId.get(id);
		if (known) {
			new Notice("That is a clip already.");
			return this.openLibrary({ text: likeWords(known.text) }, true);
		}
		const block = `> ==${text}==${url ? ` [↗](${url})` : ""}\n\n^hl-${id}\n`;
		const path = ClipsPlugin.INBOX;
		try {
			const f = this.app.vault.getFileByPath(path);
			if (f) await this.app.vault.process(f, (b) => b.replace(/\s*$/, "\n\n") + block);
			else {
				const dir = path.slice(0, path.lastIndexOf("/"));
				if (!this.app.vault.getAbstractFileByPath(dir)) await this.app.vault.createFolder(dir);
				await this.app.vault.create(path, `---\ntype: clips-inbox\ntitle: Copied clips\ntags:\n  - clips\n---\n\n${block}`);
			}
		} catch (e) {
			return void new Notice("Could not save the clip: " + errorText(e));
		}
		this.makeSource(path);
		new Notice("Saved as a clip" + (url ? ", with its link" : ""));
	}

	/** The open library or side bar searches deeper with AI: the one in use first. */
	private searchDeeper(checking: boolean): boolean {
		const ws = this.app.workspace;
		const views = [ws.getActiveViewOfType(LibraryView), ws.getActiveViewOfType(PanelView), ...ws.getLeavesOfType(LIBRARY_VIEW).map((l) => l.view), ...ws.getLeavesOfType(PANEL_VIEW).map((l) => l.view)];
		const view = views.find((v): v is LibraryView | PanelView => (v instanceof LibraryView || v instanceof PanelView) && v.hasSearch());
		if (!view || !this.ai.usable()) return false;
		if (!checking) view.searchDeeper();
		return true;
	}

	/**
	 * The clip picker. With text selected, it searches for clips like that text and puts the pick
	 * after the selection. With no search, it lists the clips that fit the open note first.
	 */
	openPicker() {
		if (!this.store.ready) {
			new Notice(this.store.needsFolders ? "Pick your clip folders first." : "Still reading your clips. Try again in a moment.");
			if (this.store.needsFolders) this.openSetup();
			return;
		}
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (view) this.target.track(view.leaf);
		const sel = view?.getMode() === "source" ? view.editor.getSelection().trim() : "";
		new ClipSuggest(this, sel ? this.likeText(sel) : "").open();
	}

	/** Find and cite: clips, and what Reel and Spaced Writing answer with, in one list. */
	openFind() {
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (view) this.target.track(view.leaf);
		const sel = view?.getMode() === "source" && this.store.ready ? view.editor.getSelection().trim() : "";
		openFind(this, sel ? this.likeText(sel) : "");
	}

	private addMenus() {
		this.registerEvent(
			this.app.workspace.on("editor-menu", (menu: Menu, editor: Editor, info) => {
				const sel = editor.getSelection().trim();
				menu.addItem((i) =>
					i
						.setSection("action")
						.setTitle(sel ? "Insert a clip like this" : "Insert a clip")
						.setIcon("quote")
						.onClick(() => this.openPicker()),
				);
				// A clip's actions in the order its own menu has them: open, uses, then star, tags, saved for and colour.
				const c = info.file ? this.store.clipAt(info.file.path, editor.getCursor().line) : null;
				const at = c ? null : clipAtCursor(this);
				const here = c ? { clip: c, place: c.places.find((p) => p.path === info.file?.path) ?? c.places[0] } : at;
				if (at) menu.addItem((i) => i.setSection("action").setTitle("Open where it was clipped").setIcon("file-search").onClick(() => void this.openPlace(at.clip, at.place)));
				if (here && this.originalFor(here.clip, here.place)) menu.addItem((i) => i.setSection("action").setTitle(here.place.where ? `Open the original at ${here.place.where}` : "Open the original").setIcon("external-link").onClick(() => this.openOriginal(here.clip, here.place)));
				if (c) menu.addItem((i) => i.setSection("action").setTitle(c.uses.length ? `Show uses of this clip (${c.uses.length})` : "This clip is not used yet").setIcon("list").onClick(() => c.uses.length && new UsesModal(this, c).open()));
				// A highlight in a Web Clipper or app note: star it, tag it, save it for the note you write, recolour it.
				if (c && here) addKeepItems(this, menu, c, here.place, "action");
				// A note you write with highlights saved for it: gather them here.
				const waiting = !c && info.file ? waitingHere(this, info.file.path).length : 0;
				if (waiting) menu.addItem((i) => i.setSection("action").setTitle(`Gather ${waiting} saved for this note`).setIcon("list-plus").onClick(() => void gather(this)));
				// A name the apps know, selected or under the cursor: everything about it, in one step.
				const hub = hubUnderCursor(this, editor);
				if (hub) menu.addItem((i) => i.setSection("action").setTitle(`Everything about ${hub.name}`).setIcon("user-round-search").onClick(() => {
					const view = this.app.workspace.getActiveViewOfType(MarkdownView);
					if (view) this.target.track(view.leaf);
					new EverythingModal(this, hub).open();
				}));
				// A selected question or phrase: ask about it, when AI is set up.
				if (sel && this.ai.usable() && this.knowledge.size) menu.addItem((i) => i.setSection("action").setTitle("Ask about this").setIcon("message-circle-question").onClick(() => {
					const view = this.app.workspace.getActiveViewOfType(MarkdownView);
					if (view) this.target.track(view.leaf);
					new AskModal(this, sel.slice(0, 300)).open();
				}));
			}),
		);
	}

	private relater: { n: number; r: Relater } | null = null;

	/** The clips that fit a note, best first, by their words and tags. Clips already used there are left out. */
	async rankForNote(f: TFile, limit = 40): Promise<string[]> {
		const store = this.store;
		if (!store.ready || store.byPath.get(f.path)?.length) return [];
		if (!this.relater || this.relater.n !== store.clips.length) {
			this.relater = { n: store.clips.length, r: new Relater(store.clips.map((c) => ({ id: c.id, words: c.words, tags: c.tags }))) };
		}
		const open = this.app.workspace.getLeavesOfType("markdown").map((l) => l.view).find((v): v is MarkdownView => v instanceof MarkdownView && v.file === f);
		const body = (open ? open.editor.getValue() : await this.app.vault.cachedRead(f)).replace(/^---\n[\s\S]*?\n---\n?/, "");
		const cache = this.app.metadataCache.getFileCache(f);
		const fm = cache?.frontmatter?.tags as unknown;
		const tags = [...(cache?.tags ?? []).map((t) => t.tag.slice(1)), ...(Array.isArray(fm) ? fm.map(String) : typeof fm === "string" ? [fm] : [])];
		const skip = new Set(store.clips.filter((c) => store.state(c.id).arch || c.uses.some((u) => u.path === f.path)).map((c) => c.id));
		return this.relater.r.rank(f.basename + "\n" + f.basename + "\n" + body, tags, [], skip, limit).map((r) => r.id);
	}

	/** A search made from selected text: its few strongest words. */
	private likeText(text: string): string {
		const words = [...new Set(keywords(text))];
		if (words.length <= 2) return words.join(" ");
		// Every search word must match, so keep the two that say most: words your clips use, but rarely.
		const df = new Map<string, number>();
		for (const c of this.store.clips) for (const w of new Set(c.words)) df.set(w, (df.get(w) ?? 0) + 1);
		const known = words.filter((w) => df.has(w)).sort((a, b) => (df.get(a) ?? 0) - (df.get(b) ?? 0) || b.length - a.length);
		return (known.length ? known : words.sort((a, b) => b.length - a.length)).slice(0, 2).join(" ");
	}

	// -----------------------------------------------------------------------
	// Views
	// -----------------------------------------------------------------------

	/** Opens the library, or goes to it when it is open. With focus, the cursor goes to its search. */
	openLibrary(part: Partial<Query> = {}, focus = false) {
		const ws = this.app.workspace;
		let leaf = ws.getLeavesOfType(LIBRARY_VIEW)[0];
		const done = () => {
			const view = leaf?.view;
			if (view instanceof LibraryView && Object.keys(part).length) view.setQuery(part);
			if (leaf) void ws.revealLeaf(leaf).then(() => {
				if (focus && leaf) ws.setActiveLeaf(leaf, { focus: true });
				if (focus && view instanceof LibraryView) view.focusSearch();
			});
		};
		if (leaf) return done();
		leaf = ws.getLeaf("tab");
		void leaf.setViewState({ type: LIBRARY_VIEW, active: true }).then(done);
	}

	/** Draws the side bar again, after its look changes. */
	redrawPanel() {
		for (const leaf of this.app.workspace.getLeavesOfType(PANEL_VIEW)) if (leaf.view instanceof PanelView) void leaf.view.draw();
	}

	/** Side bar and library again, after meaning search changes. */
	redrawMeaning() {
		this.redrawPanel();
		for (const leaf of this.app.workspace.getLeavesOfType(LIBRARY_VIEW)) if (leaf.view instanceof LibraryView) leaf.view.meaningChanged();
	}

	/** Gets the meaning model on this device and turns meaning search on. */
	async getMeaning() {
		this.settings.index.on = true;
		await this.saveNow();
		await this.meaning.start();
		await (this.meaning.present ? this.meaning.load() : this.meaning.get());
		if (this.meaning.ready) new Notice(`Meaning search is on. ${plural(this.store.clips.length, "clip")} can be found by meaning.`);
		else if (this.meaning.error) new Notice("Could not get the meaning model. " + this.meaning.error);
	}

	/** Deletes the model from this device and turns meaning search off. */
	async removeMeaning() {
		this.settings.index.on = false;
		await this.saveNow();
		await this.meaning.remove();
		new Notice("Meaning search is removed from this device.");
	}

	/** The side bar tab that was up before the command put Clips over it. */
	private under: WorkspaceLeaf | null = null;

	/** The tabs you can see in the right side bar now. */
	private shownRight(): WorkspaceLeaf[] {
		const out: WorkspaceLeaf[] = [];
		const ws = this.app.workspace;
		ws.iterateAllLeaves((l) => {
			if (l.getRoot() === ws.rightSplit && l.view.containerEl.isShown()) out.push(l);
		});
		return out;
	}

	/** Back to the side bar tab that was up before Clips, with the cursor in your note. */
	private async backUnder(leaf: WorkspaceLeaf | null) {
		this.under = null;
		if (!leaf) return;
		let there = false;
		this.app.workspace.iterateAllLeaves((l) => {
			if (l === leaf) there = true;
		});
		if (!there) return;
		await this.app.workspace.revealLeaf(leaf);
		this.target.focus();
	}

	/**
	 * Opens the side bar with the cursor in its search. Escape there goes back to the note. When Clips came over
	 * another side bar tab, that tab comes back after you put a clip in, or press Escape.
	 */
	async searchPanel() {
		const before = Platform.isMobile ? [] : this.shownRight();
		await this.openPanel(true);
		const mine = this.app.workspace.getLeavesOfType(PANEL_VIEW)[0];
		const over = before.find((l) => l !== mine && l.parent === mine?.parent);
		if (over) this.under = over;
		else if (!before.includes(mine)) this.under = null;
		const view = this.app.workspace.getLeavesOfType(PANEL_VIEW)[0]?.view;
		if (view instanceof PanelView) view.focusSearch();
	}

	async openPanel(reveal: boolean) {
		const ws = this.app.workspace;
		let leaf: WorkspaceLeaf | null = ws.getLeavesOfType(PANEL_VIEW)[0] ?? null;
		if (!leaf) {
			leaf = ws.getRightLeaf(false);
			if (!leaf) return;
			await leaf.setViewState({ type: PANEL_VIEW, active: false });
		}
		if (reveal) await ws.revealLeaf(leaf);
	}

	openTidy() {
		if (!this.store.ready) return void new Notice("Still reading your clips.");
		new TidyModal(this).open();
	}

	openSetup() {
		new SetupModal(this).open();
	}

	openSettings() {
		const setting = (this.app as unknown as { setting?: { open(): void; openTabById(id: string): void } }).setting;
		setting?.open();
		setting?.openTabById(this.manifest.id);
	}

	// -----------------------------------------------------------------------
	// Clip actions
	// -----------------------------------------------------------------------

	/** Enter on a clip: the part picker, or the whole clip at once when that is turned off in Settings. */
	pickPart(c: Clip, place?: Place) {
		if (this.settings.enterPicks) new PartPicker(this, c, place).open();
		else void this.putClip(c, undefined, place);
	}

	/** Puts a clip in the note you write in. `way` is a way's id (default: Enter's way); `part` the picked words. */
	async putClip(c: Clip, way?: string, place?: Place, part = "") {
		// No note to put it in: pick one, rather than stop. The words and the way picked go with it.
		if (!this.target.file()) {
			this.putInOther(c, way, place, part);
			return false;
		}
		// Read first: putting the clip in makes the note active, and that forgets it.
		const under = this.under;
		try {
			const ok = await this.target.put(c, wayById(this.settings, way), this.settings, place, part);
			if (ok) {
				this.store.setState(c.id, { ...this.store.state(c.id), put: Date.now() });
				new Notice("Clip put in " + (this.target.file()?.basename ?? "the note"));
				await this.backUnder(under);
			}
			return ok;
		} catch (e) {
			new Notice("Could not put the clip in: " + errorText(e));
			return false;
		}
	}

	/** Puts a clip at the end of a note that may not be open. */
	async putInFile(c: Clip, f: TFile, way?: string, place?: Place, part = ""): Promise<boolean> {
		if (c.places.some((p) => p.path === f.path)) {
			new Notice("This clip is already in that note.");
			return false;
		}
		try {
			const open = this.app.workspace.getLeavesOfType("markdown").map((l) => l.view).find((v): v is MarkdownView => v instanceof MarkdownView && v.file === f && v.getMode() === "source");
			const body = open ? open.editor.getValue() : await this.app.vault.read(f);
			const t = await wayText(this.app, c, wayById(this.settings, way), f.path, this.settings, place, part, body);
			if (open) {
				// At the end of the note, never at a cursor left somewhere in a tab you are not looking at.
				const now = open.editor.getValue();
				const next = appendTo(now, t);
				const keep = commonStart(now, next);
				open.editor.replaceRange(next.slice(keep), open.editor.offsetToPos(keep), open.editor.offsetToPos(now.length));
			} else await this.app.vault.process(f, (b) => appendTo(b, t));
			this.store.setState(c.id, { ...this.store.state(c.id), put: Date.now() });
			new Notice("Clip put in " + f.basename);
			return true;
		} catch (e) {
			new Notice("Could not put the clip in: " + errorText(e));
			return false;
		}
	}

	putInOther(c: Clip, way?: string, place?: Place, part = "") {
		new NotePicker(this.app, (f) => void this.putInFile(c, f, way, place, part)).open();
	}

	/** The quote text, used for drag and drop. Footnotes number on from the note you write in. */
	quoteText(c: Clip, fromPath: string): string {
		return wayTextNow(this.app, c, wayById(this.settings), fromPath, this.settings, undefined, this.target.view()?.editor.getValue() ?? "");
	}

	/** Copies text, from whichever window you are in. */
	private async copyText(text: string): Promise<boolean> {
		try {
			await activeWindow.navigator.clipboard.writeText(text);
			return true;
		} catch {
			try {
				await navigator.clipboard.writeText(text);
				return true;
			} catch (e) {
				new Notice("Could not copy: " + errorText(e));
				return false;
			}
		}
	}

	/** Copies a clip: "text" is the words only; any other value is a way's id ("" = Enter's way). */
	async copyClip(c: Clip, how = "", part = "", place?: Place) {
		const from = this.target.file()?.path ?? "";
		const way = wayById(this.settings, how);
		const body = this.target.view()?.editor.getValue() ?? "";
		let text: string;
		try {
			text = how === "text" ? part || c.text : await wayString(this.app, c, way, from, this.settings, place, part, body);
		} catch (e) {
			new Notice("Could not copy: " + errorText(e));
			return;
		}
		if (await this.copyText(text)) new Notice(how === "text" ? "Clip text copied" : `Copied as ${way.name.toLowerCase()}`);
	}

	async copyMany(clips: Clip[]) {
		const from = this.target.file()?.path ?? "";
		// Each footnote takes the next number: the text so far counts.
		let done = this.target.view()?.editor.getValue() ?? "";
		const parts: string[] = [];
		for (const c of clips) {
			const t = wayTextNow(this.app, c, wayById(this.settings), from, this.settings, undefined, done);
			parts.push(t);
			done += "\n\n" + t;
		}
		if (await this.copyText(parts.join("\n\n"))) new Notice(`Copied ${plural(clips.length, "clip")}`);
	}

	toggleStar(c: Clip) {
		const st = { ...this.store.state(c.id) };
		if (st.star) delete st.star;
		else st.star = 1;
		this.store.setState(c.id, st);
	}

	toggleArchive(c: Clip) {
		const was = !!this.store.state(c.id).arch;
		this.setFlagUndo([c.id], "arch", !was, was ? "Clip brought back." : "Clip archived.");
	}

	/**
	 * Stars or archives clips (or takes it off), then says so in a notice with Undo, which puts back only the clips
	 * that changed. Returns how many changed.
	 */
	setFlagUndo(ids: Iterable<string>, flag: StateFlag, on: boolean, text: string | ((n: number) => string)): number {
		const get = (id: string) => this.store.state(id);
		const set = (id: string, next: ClipState) => this.store.setState(id, next);
		const changed = setFlag(get, set, ids, flag, on);
		const msg = typeof text === "string" ? text : text(changed.length);
		if (!changed.length) {
			new Notice(msg);
			return 0;
		}
		this.undoIn(new Notice(msg + " ", 6000), () => setFlag(get, set, changed, flag, !on));
		return changed.length;
	}

	/** The Undo of the last notice that had one, for the command: the keyboard needs no trip to the notice. */
	private undoLast: { run: () => void; at: number } | null = null;

	/** Puts Undo in a notice, and makes it what the command "Undo the last change" runs. */
	undoIn(n: Notice, run: () => void): void {
		const go = () => {
			if (this.undoLast?.run === go) this.undoLast = null;
			n.hide();
			run();
		};
		n.messageEl.createEl("a", { text: "Undo", href: "#" }).addEventListener("click", (e) => {
			e.preventDefault();
			go();
		});
		this.undoLast = { run: go, at: Date.now() };
	}

	/** Opens the clip's note at the clip. */
	async openPlace(c: Clip, p: Place = c.places[0]) {
		const f = this.app.vault.getFileByPath(p.path);
		if (!f) return;
		const leaf = this.leafFor(f);
		await leaf.openFile(f, { eState: { line: p.line }, active: true });
		const view = leaf.view;
		if (view instanceof MarkdownView && view.getMode() === "source") {
			const end = view.editor.getLine(p.line)?.length ?? 0;
			view.editor.setSelection({ line: p.line, ch: 0 }, { line: p.line, ch: end });
			view.editor.scrollIntoView({ from: { line: p.line, ch: 0 }, to: { line: Math.min(p.endLine, view.editor.lineCount() - 1), ch: 0 } }, true);
		}
	}

	/** Opens a note that uses the clip, at the place it is used. */
	async openUse(c: Clip, path: string) {
		const f = this.app.vault.getFileByPath(path);
		if (!f) return;
		const body = await this.app.vault.cachedRead(f);
		const lines = body.split("\n");
		const first = normalize(c.text).split(" ").slice(0, 5).join(" ");
		let line = lines.findIndex((l) => normalize(l).includes(first));
		if (line < 0) line = lines.findIndex((l) => c.places.some((p) => p.blockId && l.includes("^" + p.blockId)));
		const leaf = this.leafFor(f);
		await leaf.openFile(f, { eState: line >= 0 ? { line } : undefined, active: true });
	}

	/** An open tab of the note, else a new tab (on phones, the current one). */
	private leafFor(f: TFile): WorkspaceLeaf {
		const ws = this.app.workspace;
		const open = ws.getLeavesOfType("markdown").find((l) => l.view instanceof MarkdownView && l.view.file === f);
		if (open) return open;
		if (Platform.isMobile) return ws.getLeaf(false);
		const recent = this.target.view()?.leaf;
		return recent && recent.view instanceof MarkdownView ? ws.getLeaf("tab") : ws.getLeaf(false);
	}

	/** The link to a clip's original on this device, or null when there is nothing to open here. */
	originalFor(c: Clip, p: Place = c.places[0]): string | null {
		const fallbacks = [c.url, c.film?.imdb ? `https://www.imdb.com/title/${c.film.imdb}/` : ""];
		return originalToOpen(originalLink(p, c), Platform.isMobile, this.settings.openInApp, fallbacks);
	}

	openOriginal(c: Clip, p: Place = c.places[0]) {
		const url = this.originalFor(c, p);
		if (url) window.open(url, "_blank");
	}

	/** Opens a clip's original. On a phone, an Obsi app's link (and, with the setting on, a YouTube video) opens in the app. */
	openUrl(url: string) {
		window.open(linkToOpen(url, Platform.isMobile, this.settings.openInApp), "_blank");
	}

	// -----------------------------------------------------------------------
	// Tag ideas by themselves
	// -----------------------------------------------------------------------

	/** New clips with no tags get tag ideas in the background, a few at a time. Only when chosen in Settings. */
	private async autoTags() {
		const s = this.settings.ai;
		if (this.autoTagging || !this.ai.usable() || s.tags !== "auto") return;
		this.autoTagging = true;
		try {
			const done = new Set(this.data.memo.tagged);
			const todo = this.store.clips.filter((c) => !c.tags.length && !done.has(c.id) && !this.store.state(c.id).arch).slice(0, 24);
			if (!todo.length) return;
			const ideas = await this.ai.tagIdeas(todo.map((c) => ({ id: c.id, text: c.text, note: c.places[0].note })), this.store.allTags().map((t) => t.tag));
			for (const c of todo) {
				// Only clips AI answered for are done; the rest are asked again next time (offline, too many asks).
				if (!(c.id in ideas)) continue;
				this.data.memo.tagged.push(c.id);
				const tags = ideas[c.id];
				if (tags?.length) {
					this.store.setState(c.id, { ...this.store.state(c.id), tags });
					this.store.refreshTags(c.id);
				}
			}
			this.saveSoon();
		} finally {
			this.autoTagging = false;
		}
	}

	// -----------------------------------------------------------------------
	// What's new
	// -----------------------------------------------------------------------

	async openWhatsNew(since = "") {
		const ws = this.app.workspace;
		let leaf = ws.getLeavesOfType(WHATS_NEW_VIEW)[0];
		if (!leaf) leaf = ws.getLeaf("tab");
		await leaf.setViewState({ type: WHATS_NEW_VIEW, active: true, state: { since } });
		await ws.revealLeaf(leaf);
	}

	private whatsNewAfterUpdate(fresh: boolean) {
		const now = this.manifest.version;
		const was = this.data.seenVersion;
		this.data.seenVersion = now;
		this.saveSoon();
		if (!fresh && was && was !== now && this.settings.showWhatsNew && compareVersions(now, was) > 0) void this.openWhatsNew(was);
	}
}

// ---------------------------------------------------------------------------
// What's new
// ---------------------------------------------------------------------------

export const WHATS_NEW_VIEW = "clips-whats-new";

function compareVersions(a: string, b: string): number {
	const x = a.split(".").map(Number);
	const y = b.split(".").map(Number);
	for (let i = 0; i < Math.max(x.length, y.length); i++) {
		const d = (x[i] ?? 0) - (y[i] ?? 0);
		if (d) return Math.sign(d);
	}
	return 0;
}

function releases(): { version: string; body: string }[] {
	return CHANGELOG.split(/^## /m)
		.slice(1)
		.map((part) => ({ version: /^[0-9.]+/.exec(part)?.[0] ?? "", body: "## " + part.trim() }))
		.filter((r) => r.version);
}

class WhatsNewView extends ItemView {
	private since = "";

	constructor(
		leaf: WorkspaceLeaf,
		private plugin: ClipsPlugin,
	) {
		super(leaf);
	}

	getViewType() {
		return WHATS_NEW_VIEW;
	}
	getDisplayText() {
		return "What's new in Clips";
	}
	getIcon() {
		return "gift";
	}

	async setState(state: unknown, result: ViewStateResult) {
		const since = (state as { since?: unknown } | null)?.since;
		this.since = typeof since === "string" ? since : "";
		await super.setState(state, result);
		await this.draw();
	}

	getState(): Record<string, unknown> {
		return { since: this.since };
	}

	async onOpen() {
		await this.draw();
	}

	private async draw() {
		const root = this.contentEl;
		root.empty();
		root.addClass("oc-whats-new");
		// For Sidebar Jump: the page scrolls, and { } step from one release to the next.
		root.setAttr("data-sidebar-jump-scroll", "");
		const page = root.createDiv({ cls: "oc-wn-page" });
		page.createEl("h1", { text: "What's new" });
		const list = releases();
		const latest = list[0]?.version ?? "";
		const fresh = list.filter((r) => this.since && compareVersions(r.version, this.since) > 0);
		page.createEl("p", { cls: "oc-wn-lead", text: fresh.length ? `Clips is now ${latest}. Here is what changed since ${this.since}.` : `Clips ${latest}.` });
		for (const r of list) {
			const isNew = fresh.includes(r);
			const box = page.createDiv({ cls: isNew ? "oc-wn-release is-new" : "oc-wn-release", attr: { "data-sidebar-jump-group-box": "" } });
			await MarkdownRenderer.render(this.app, r.body, box, "", this);
			box.querySelector("h2")?.setAttr("data-sidebar-jump-group", "");
			if (isNew) box.querySelector("h2")?.createSpan({ cls: "oc-wn-badge", text: "New" });
		}
		if (this.plugin.settings.showWhatsNew) {
			const off = page.createDiv({ cls: "oc-wn-foot" }).createEl("button", { text: "Do not open this after updates" });
			off.addEventListener("click", () => {
				this.plugin.settings.showWhatsNew = false;
				this.plugin.saveSoon();
				off.remove();
				new Notice("Turn it on again in Settings, Clips");
			});
		}
	}
}

/** The first few words of a clip, for a search that finds it. */
function likeWords(text: string): string {
	return text.split(/\s+/).slice(0, 6).join(" ");
}

/** The text of an error, for a notice. */
function errorText(e: unknown): string {
	return e instanceof Error ? e.message : String(e);
}

/** How many characters two texts share at the start. */
function commonStart(a: string, b: string): number {
	let i = 0;
	while (i < a.length && i < b.length && a[i] === b[i]) i++;
	return i;
}
