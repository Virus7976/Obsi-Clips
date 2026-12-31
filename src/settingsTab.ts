import { Notice, Platform, PluginSettingTab, type App, type SettingDefinition, type SettingDefinitionItem, type SettingDefinitionPage } from "obsidian";
import type ClipsPlugin from "./main";
import { FolderPicker } from "./ui";
import { PROVIDERS } from "./settings";
import { plural } from "./text";
import { GET_MB, KEEP_MB } from "./meaning";
import { KeysModal } from "./vim";
import { wayById, wayTextNow } from "./insert";
import { PRESET_WAYS, WAY_FIELDS, type Way } from "./ways";
import WEB_CLIPPER_TEMPLATE from "../web-clipper/obsi-template.json";
import { APP_COLOURS } from "./colours";
import { memberDesc, otherMembers } from "./obsiFamily";

type Obj = Record<string, unknown>;

export class ClipsSettingTab extends PluginSettingTab {
	constructor(
		app: App,
		private plugin: ClipsPlugin,
	) {
		super(app, plugin);
	}

	// Keys like "ai.model" reach inside the settings.
	getControlValue(key: string): unknown {
		return key.split(".").reduce<unknown>((o, k) => (o as Obj | undefined)?.[k], this.plugin.settings);
	}

	async setControlValue(key: string, value: unknown) {
		const parts = key.split(".");
		let o = this.plugin.settings as unknown as Obj;
		for (const p of parts.slice(0, -1)) o = o[p] as Obj;
		o[parts[parts.length - 1]] = value;
		await this.plugin.saveNow();
		this.plugin.settingChanged(key);
		// A way's preview and name follow its template, once you stop typing.
		if (key.startsWith("ways.") || key === "linkText") this.refreshSoon();
	}

	private refreshTimer = 0;
	private refreshSoon() {
		window.clearTimeout(this.refreshTimer);
		this.refreshTimer = window.setTimeout(() => {
			const a = activeDocument.activeElement;
			// Never while the cursor is in a text box: a redraw would take it out.
			if (a && (a.instanceOf(HTMLInputElement) || a.instanceOf(HTMLTextAreaElement))) {
				a.addEventListener("blur", () => this.update(), { once: true });
			} else this.update();
		}, 400);
	}

	/** "Putting clips in": Enter's way, the link text, and the list of ways, each one a template you can edit. */
	private waysPage(): SettingDefinitionPage {
		const s = this.plugin.settings;
		const save = async () => {
			await this.plugin.saveNow();
			this.update();
		};
		const sample = () => {
			const c = this.plugin.store.clips.find((x) => x.places[0]?.where && x.author) ?? this.plugin.store.clips[0];
			return c;
		};
		const preview = (w: () => Way): SettingDefinition => ({
			name: "Preview",
			desc: "One of your clips, put in this way.",
			render: (setting) => {
				setting.settingEl.addClass("oc-way-preview");
				const c = sample();
				const pre = setting.settingEl.createEl("pre", { cls: "oc-way-sample" });
				pre.setText(c ? wayTextNow(this.app, c, w(), "", s) : "No clips yet.");
			},
		});
		const fields = createFragment((f) => {
			f.appendText("Fields: ");
			WAY_FIELDS.forEach(([k, d], i) => {
				if (i) f.appendText(", ");
				f.createEl("code", { text: `{{${k}}}`, attr: { title: d } });
			});
			f.appendText(". A part shows only when its field has a value: ");
			f.createEl("code", { text: "{{#page}}, p. {{page}}{{/page}}" });
			f.appendText(".");
		});
		const wayPage = (w: Way, i: number): SettingDefinitionPage => ({
			type: "page",
			name: w.name,
			desc: (i < 9 ? `Key ${i + 1} in the picker. ` : "") + (w.id === s.defaultWay ? "Enter uses this way." : ""),
			items: [
				{
					type: "group",
					items: [
						{ name: "Name", control: { type: "text", key: `ways.${i}.name` } },
						{ name: "Template", desc: fields, control: { type: "textarea", key: `ways.${i}.template` } },
						{ name: "In the line", desc: "Goes into the sentence you are writing, not on lines of its own.", control: { type: "toggle", key: `ways.${i}.inline` } },
						{ name: "Footnote line", desc: createFragment((f) => {
							f.appendText("Goes at the end of the note, after any footnotes there. Leave empty for no footnote. Use ");
							f.createEl("code", { text: "[^{{fn}}]" });
							f.appendText(" in both lines.");
						}), control: { type: "textarea", key: `ways.${i}.footnote` } },
						preview(() => s.ways[i] ?? w),
						{ name: "Use for Enter", desc: "Make this the way Enter uses.", visible: () => s.defaultWay !== w.id, action: () => { s.defaultWay = w.id; void save(); } },
					],
				},
			],
		});
		return {
			type: "page",
			name: "Putting clips in",
			desc: "The ways a clip can go into a note, and which one Enter uses.",
			displayValue: () => wayById(s).name,
			items: [
				{
					type: "group",
					items: [
						{ name: "Enter puts in as", desc: "Other ways are on the number keys in the picker.", control: { type: "dropdown", key: "defaultWay", options: Object.fromEntries(s.ways.map((w) => [w.id, w.name])) } },
						{ name: "Pick words first", desc: "Enter on a clip opens a picker to choose the words and the way. Off: Enter puts all of it in at once.", control: { type: "toggle", key: "enterPicks" } },
						{ name: "Link text", desc: createFragment((f) => {
							f.appendText("The text of a link to the clip's note, as ");
							f.createEl("code", { text: "{{linktext}}" });
							f.appendText(" in the ways. For example ");
							f.createEl("code", { text: "{{source}}{{#page}}, p. {{page}}{{/page}}" });
							f.appendText(". The same fields work here.");
						}), control: { type: "text", key: "linkText", placeholder: "{{source}}" } },
						{ name: "Hide clip ids in the editor", desc: "A link or embed adds a short id like ^clip-abc to the clip's line. Hidden unless the cursor is on that line.", control: { type: "toggle", key: "hideIds" } },
					],
				},
				{
					type: "list",
					heading: "Ways",
					items: s.ways.map(wayPage),
					emptyState: "No ways. Add one, or reset them.",
					onReorder: (from, to) => {
						const [w] = s.ways.splice(from, 1);
						s.ways.splice(to, 0, w);
						void save();
					},
					onDelete: (i) => {
						s.ways.splice(i, 1);
						if (!s.ways.some((w) => w.id === s.defaultWay)) s.defaultWay = s.ways[0]?.id ?? "callout";
						void save();
					},
					addItem: {
						name: "Add a way",
						action: () => {
							s.ways.push({ id: "way-" + Date.now().toString(36), name: "New way", template: "> {{text}}\n>\n> {{link}}" });
							void save();
						},
					},
				},
				{
					type: "group",
					items: [
						{
							name: "Reset the ways",
							desc: "Puts back the ways Clips comes with. Your own ways are removed.",
							action: () => {
								s.ways = PRESET_WAYS.map((w) => ({ ...w }));
								s.defaultWay = "callout";
								new Notice("Ways reset");
								void save();
							},
						},
					],
				},
			],
		};
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		const s = this.plugin.settings;
		const toggle = (name: string, desc: string, key: string): SettingDefinition => ({ name, desc, control: { type: "toggle", key } });
		const slider = (name: string, desc: string, key: string, min: number, max: number, step = 1): SettingDefinition => ({ name, desc, control: { type: "slider", key, min, max, step } });
		const dropdown = (name: string, desc: string, key: string, options: Record<string, string>): SettingDefinition => ({ name, desc, control: { type: "dropdown", key, options } });
		const store = this.plugin.store;
		const ai = this.plugin.ai;
		const meaning = this.plugin.meaning;

		return [
			{
				type: "group",
				items: [
					{ name: "Open the library", desc: "Every clip, with search, sort and filters.", action: () => this.plugin.openLibrary() },
					{ name: "Tidy clips", desc: "Clips saved twice, near copies, clips with no tags, broken links.", action: () => this.plugin.openTidy() },
					{ name: "What's new", desc: "What changed in each version.", action: () => void this.plugin.openWhatsNew() },
					{
						name: "Web Clipper template",
						desc: "Copies a template for Obsidian Web Clipper. Paste it with Import in Web Clipper's settings. Your highlights on a page then go to Obsi/Web in the Obsi apps' shape: a colour, a link back to the words, and room for your note.",
						action: () => {
							void navigator.clipboard.writeText(JSON.stringify(WEB_CLIPPER_TEMPLATE, null, 2));
							new Notice("Web Clipper template copied");
						},
					},
				],
			},
			{
				type: "group",
				items: [
					{
						type: "page",
						name: "Where clips are",
						desc: "Your whole vault, or only some folders.",
						displayValue: () => (s.scope === "vault" ? "Whole vault" : s.folders.length ? s.folders.join(", ") : "Not set"),
						status: () => (store.needsFolders ? "warning" : null),
						items: [
							{
								type: "group",
								items: [
									{
										name: "Read clips from",
										desc: "Whole vault: every note with highlights counts. Only these folders: only notes in the folders below.",
										control: { type: "dropdown", key: "scope", options: { vault: "Whole vault", folders: "Only these folders" } },
									},
								],
							},
							{
								type: "list",
								visible: () => s.scope === "folders",
								heading: "Folders",
								emptyState: "No folders yet. Add one, or find them for you.",
								items: s.folders.map((f) => ({ name: f, desc: store.ready ? plural(store.allSources().filter((x) => x.path === f || x.path.startsWith(f + "/")).reduce((n, x) => n + x.count, 0), "clip") : "" })),
								onDelete: (i) => {
									const next = s.folders.filter((_, j) => j !== i);
									void this.plugin.setFolders(next).then(() => this.update());
								},
								addItem: {
									name: "Add folder",
									action: () =>
										new FolderPicker(this.app, (f) => {
											if (s.folders.includes(f.path)) return;
											void this.plugin.setFolders([...s.folders, f.path]).then(() => this.update());
										}).open(),
								},
							},
							{
								type: "group",
								items: [
									{ name: "Find my clip folders", desc: "Look through the vault and pick from the folders that hold clips.", action: () => this.plugin.openSetup(), visible: () => s.scope === "folders" },
									toggle("Marked text counts", "==Marked text== inside a normal paragraph counts as a clip.", "marks"),
									toggle("Plain quotes count", "A > quote with no marks counts as a clip. Off: in a saved article these are the author's quotes.", "plainQuotes"),
									slider("Shortest clip", "Marked text and quotes with fewer words are left out. Highlights from the Obsi apps and Readest are always kept.", "minWords", 1, 10),
									toggle("Open Obsi links in the app", "On a phone or tablet, Open the original plays a YouTube video in ObsiTube. Leave it off if ObsiTube is not on the phone.", "openInApp"),
								],
							},
						],
					},
					this.waysPage(),
					{
						type: "page",
						name: "Counting uses",
						desc: "What counts as using a clip.",
						items: [
							{
								type: "group",
								items: [
									toggle("Pasted text counts", "A note that holds the clip's words counts as a use, not only embeds and links. 8 words in a row is enough for a long clip. A clip's own note never counts.", "countQuotes"),
									toggle("Show uses in clip notes", "\"Used 3×\" after each used clip in your clip notes.", "badges"),
									{ name: "Count uses again", desc: "Read every note again now.", action: () => void store.rebuild(true).then(() => new Notice("Uses counted")) },
								],
							},
							{
								type: "list",
								heading: "Never count notes in",
								emptyState: "Every note counts.",
								items: s.ignoreFolders.map((f) => ({ name: f })),
								onDelete: (i) => {
									s.ignoreFolders = s.ignoreFolders.filter((_, j) => j !== i);
									void this.plugin.saveNow().then(() => {
										void store.rebuild();
										this.update();
									});
								},
								addItem: {
									name: "Add folder",
									action: () =>
										new FolderPicker(this.app, (f) => {
											if (s.ignoreFolders.includes(f.path)) return;
											s.ignoreFolders = [...s.ignoreFolders, f.path];
											void this.plugin.saveNow().then(() => {
												void store.rebuild();
												this.update();
											});
										}).open(),
								},
							},
						],
					},
					{
						type: "page",
						name: "Highlight colours",
						desc: "Your own word for each colour, like Idea for Yellow. Search it with color:idea.",
						displayValue: () => APP_COLOURS.filter((c) => this.plugin.colours.words[c.id]).map((c) => this.plugin.colours.words[c.id]).join(", ") || "Not named",
						items: [
							{
								type: "group",
								items: APP_COLOURS.map((c) => ({
									name: c.emoji + " " + c.name,
									desc: this.plugin.colours.appWords()[c.id] ? `${this.plugin.colours.appWords()[c.id]} in the Obsi apps. A word here wins.` : `Empty: ${c.job}, from the colour guide.`,
									control: { type: "text", key: `colourNames.${c.id}`, placeholder: this.plugin.colours.appWords()[c.id] ?? c.job },
								})),
							},
						],
					},
					{
						type: "page",
						name: "Library",
						desc: "How clips look in the library.",
						displayValue: () => ({ full: "Full", compact: "Compact", text: "Text only" })[s.libraryLook],
						items: [
							{
								type: "group",
								items: [
									dropdown("Card look", "Full: the whole clip, your note, tags and details. Compact: shorter cards. Text only: just the words.", "libraryLook", { full: "Full", compact: "Compact", text: "Text only" }),
								],
							},
						],
					},
					{
						type: "page",
						name: "Side bar",
						desc: "Clips for the note you are writing.",
						displayValue: () => ({ calm: "Calm", detailed: "Detailed", text: "Text only" })[s.panelLook],
						items: [
							{
								type: "group",
								heading: "Look",
								items: [
									dropdown("Card look", "Calm: two lines and the source. Detailed: more text, uses and why it fits. Text only: just the words.", "panelLook", { calm: "Calm", detailed: "Detailed", text: "Text only" }),
									dropdown("Clips used in this note", "The clips you already put in this note, at the top. Folded: one line you can open.", "panelUsed", { folded: "Folded", open: "Open", hidden: "Hidden" }),
								],
							},
							{
								type: "group",
								heading: "How many",
								items: [
									slider("Clips at first", "How many clips show before Show more.", "panelFirst", 3, 20, 1),
									dropdown("Show more shows", "All the rest: every clip that fits, up to the most below. A few more: the same number again.", "panelMore", { all: "All the rest", step: "A few more" }),
									slider("Most clips listed", "The most clips the side bar lists for one note.", "panelCount", 5, 60, 5),
								],
							},
							{
								type: "group",
								heading: "When",
								items: [
									dropdown("Find clips again", "When I pause: a few seconds after you stop typing. As I type: often while you write. On another note: only when you open a different note.", "panelUpdate", { pause: "When I pause", live: "As I type", switch: "On another note" }),
									toggle("Clips for drawings", "Show clips for Excalidraw drawings too.", "panelDrawings"),
									toggle("Open when Obsidian starts", "Show the side bar on start.", "panelOnStart"),
								],
							},
							{
								type: "group",
								heading: "Follow the paragraph",
								items: [
									toggle("Follow the paragraph", "Clips for the paragraph at the cursor, not the whole note, with your notes and words that fit it under them. The radar button in the side bar turns it on and off.", "panelFollow"),
									toggle("Your notes", "Show your own notes that fit the paragraph.", "nearby.notes"),
									toggle("Words", "Show words you saved that fit the paragraph. A word is a note tagged with a word tag, or with a word property.", "nearby.words"),
									{ name: "Word tags", desc: "Notes with one of these tags are words: the name is the word, the first lines its meaning.", control: { type: "text", key: "nearby.wordTag", placeholder: "word, vocab" } },
									toggle("Obsi word lists", "Also the words you saved in the Obsi apps.", "nearby.obsiWords"),
									toggle("Known words too", "Also the words marked Known in the Obsi apps.", "nearby.knownWords"),
									dropdown("How close", "How close in meaning a note must be. Loose shows more.", "nearby.near", { close: "Close", some: "Some", loose: "Loose" }),
									slider("Wait after typing", "Seconds after you stop typing before the paragraph is read again.", "nearby.wait", 1, 5, 1),
								],
							},
						],
					},
				],
			},
			{
				type: "group",
				items: [
					{
						type: "page",
						name: "Keys",
						desc: "Move and act on clips without the mouse.",
						displayValue: () => (s.vimKeys ? "Vim keys" : "Arrow keys"),
						items: [
							{
								type: "group",
								items: [
									toggle("Vim keys", "j and k move between clips. h and l fold and open groups. gg and G go to the first and last, gi to the search. y copies, m opens the menu, Esc goes back to your note. Arrow keys always work.", "vimKeys"),
									...(Platform.isMobile ? [] : [toggle("Key hints", "A line at the bottom of the side bar and the library with the keys of the row you are on.", "keyHints")]),
									{ name: "Show all keys", desc: "The list of keys. Press ? on a clip to see it too.", action: () => new KeysModal(this.app).open() },
								],
							},
						],
					},
				],
			},
			{
				type: "group",
				items: [
					{
						type: "page",
						name: "Meaning search",
						desc: "Finds clips close in meaning, on this device. No AI app, no key, no cost.",
						displayValue: () => meaningLabel(this.plugin),
						status: () => (s.index.on && meaning.state === "failed" ? "warning" : null),
						items: [
							{
								type: "group",
								items: [
									{
										name: "Get the meaning model",
										desc:
											meaning.state === "failed" && meaning.error
												? "Last problem: " + meaning.error
												: `Downloads a small model once (${GET_MB} MB) from Hugging Face and keeps ${KEEP_MB} MB in the plugin folder. Then a search for "fear" also finds a clip about courage.`,
										action: () => void this.plugin.getMeaning(),
										visible: () => !meaning.present && meaning.state !== "getting",
									},
									{
										name: "Getting the meaning model…",
										desc: `${GET_MB} MB. This takes a few seconds on a fast connection.`,
										visible: () => meaning.state === "getting",
									},
									{ ...toggle("Use meaning search", "Off: search finds the same words only. The model stays on this device.", "index.on"), visible: () => meaning.present },
								],
							},
							{
								type: "group",
								heading: "Where",
								visible: () => meaning.present && s.index.on,
								items: [
									toggle("In search", "Under the matches, clips close in meaning. In the side bar and the library.", "index.search"),
									toggle("In the side bar", "For this note also lists clips close in meaning, not only clips with the same words.", "index.sidebar"),
									dropdown("How close", "Close: fewer clips, very near in meaning. Loose: more clips, some only a bit near.", "index.near", { close: "Close", some: "Some", loose: "Loose" }),
								],
							},
							{
								type: "group",
								heading: "Other devices",
								visible: () => meaning.present || s.index.on,
								items: [
									toggle("Get it on other devices", `A phone or computer that syncs these settings gets the model by itself (${GET_MB} MB, once). Each device finds meanings for new clips by itself, in a moment.`, "index.auto"),
									{
										name: "Remove from this device",
										desc: `Turns meaning search off and deletes the model (${KEEP_MB} MB) from this device.`,
										action: () => void this.plugin.removeMeaning(),
										visible: () => meaning.present,
									},
								],
							},
						],
					},
					{
						type: "page",
						name: "AI",
						desc: "Optional. Finds clips close in meaning and suggests tags. Off by default.",
						displayValue: () => (ai.usable() ? aiLabel(this.plugin) : s.ai.on ? "Not ready" : "Off"),
						status: () => (s.ai.on && !ai.usable() ? "warning" : null),
						items: [
							{
								type: "group",
								items: [
									{
										name: s.ai.baseUrl ? "Change the AI" : "Set up AI",
										desc: ai.lastError && s.ai.on ? "Last problem: " + ai.lastError : s.ai.baseUrl ? "Now: " + aiLabel(this.plugin) + "." : "Pick a model on this device, or a service with a key.",
										action: () => this.plugin.openAiSetup(),
									},
									{
										...toggle("Use AI", "It never writes text for you. It only helps find your own clips and suggests tags.", "ai.on"),
										visible: () => !!s.ai.baseUrl,
									},
									{ ...toggle("Find by meaning", "Search and the side bar also find clips close in meaning, not only the same words.", "ai.meaning"), visible: () => s.ai.on },
									{
										...dropdown(
											"Search deeper reads",
											`Every clip: AI skims all your clips, then reads the ones that may fit. About ${Math.max(1, Math.round((store.clips.length * 35) / 1000)).toLocaleString()},000 tokens a search for your ${store.clips.length.toLocaleString()} clips. Likely clips: AI reads only the 60 clips this device thinks fit best. About 3,000 tokens, but it can miss some.`,
											"ai.depth",
											{ all: "Every clip", likely: "Likely clips" },
										),
										visible: () => s.ai.on,
									},
									{ ...toggle("Enter searches deeper", "Enter in a search box asks AI to look deeper, and the list moves to what it finds. To use a key of your own, set one for Search deeper with AI in Hotkeys.", "ai.enter"), visible: () => s.ai.on },
									{ ...toggle("Sort the side bar", "AI puts the clips that fit your note best at the top. Once per note.", "ai.order"), visible: () => s.ai.on && s.ai.meaning },
									{
										name: "Tag ideas",
										desc: "When I tap: ideas show in Edit tags. By themselves: new clips with no tags get tags in the background.",
										control: { type: "dropdown", key: "ai.tags", options: { tap: "When I tap", auto: "By themselves" } },
										visible: () => s.ai.on,
									},
									{
										name: "Remove AI from this device",
										desc: "Turns AI off and deletes its key and phone link from Obsidian's key store.",
										action: () => this.plugin.forgetAi(),
										visible: () => s.ai.on || !!ai.savedKey(),
									},
								],
							},
						],
					},
					toggle("Show what's new after an update", "Open the list of changes once after each update.", "showWhatsNew"),
				],
			},
			{
				type: "group",
				heading: "Part of the Obsi family",
				items: otherMembers("clips").map((m): SettingDefinition => ({
					name: m.name,
					desc: memberDesc(m),
					aliases: ["Obsi"],
					render: (setting) => {
						setting.addButton((b) => b.setButtonText("Get it").onClick(() => window.open(m.url, "_blank")));
					},
				})),
			},
		];
	}
}

/** "On", "Getting…", "Off" for the Meaning search row. */
function meaningLabel(plugin: ClipsPlugin): string {
	const m = plugin.meaning;
	if (m.state === "getting") return "Getting…";
	if (m.state === "loading") return "Starting…";
	if (m.ready || m.state === "idle") return "On";
	if (plugin.settings.index.on && m.state === "failed") return "Not ready";
	if (plugin.settings.index.on && !m.present) return "Not on this device";
	return "Off";
}

/** "llama3.2:3b in Ollama", "ObsiTube on this phone", "gpt-4.1-mini on OpenAI". */
export function aiLabel(plugin: ClipsPlugin): string {
	const a = plugin.settings.ai;
	if (a.provider === "phone") return `${a.app || "Obsi app"} on this phone`;
	if (a.provider === "local") return `${a.model} in ${a.app || "a model app"}`;
	return `${a.model} on ${a.app || PROVIDERS[a.provider].name}`;
}
