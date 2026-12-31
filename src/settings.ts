import { DEFAULTS as NEARBY_DEFAULTS, type NearbySettings } from "./nearby/settings";
import { EMPTY_QUERY, type ClipState, type Query } from "./model";
import { DEFAULT_LINK_TEXT, PRESET_WAYS, waysFrom, waysFromOld, type Way } from "./ways";
import { answersFrom, type SavedAnswer } from "./ask";

export type InsertFormat = "quote" | "embed" | "plain";
export type PanelLook = "calm" | "detailed" | "text";
export type LibraryLook = "full" | "compact" | "text";
/** Where AI runs: a service with a key, a model app on this device, or the model in an Obsi app on this phone. */
export type AiProvider =
	| "openrouter" | "anthropic" | "openai" | "gemini" | "groq" | "mistral" | "deepseek" | "xai" | "custom"
	| "local" | "network" | "phone";

export interface AiSettings {
	on: boolean;
	provider: AiProvider;
	/** The app that runs a local model, like "Ollama" or "ObsiTube", for Settings to show. */
	app: string;
	baseUrl: string;
	model: string;
	/** The name of the key in Obsidian's key store. The key itself is never in data.json. */
	keyName: string;
	/** Search and "For this note" also find clips close in meaning. */
	meaning: boolean;
	/** The side bar puts the clips that fit best first, with AI. */
	order: boolean;
	/** Enter in a search box searches deeper with AI. */
	enter: boolean;
	/** Search deeper reads every clip, or only the 60 likely ones (fewer tokens). */
	depth: "all" | "likely";
	/** Tag ideas: only when you ask, or for new untagged clips by themselves. */
	tags: "tap" | "auto";
}

/** Meaning search on this device, with a small model and no AI app. */
export interface IndexSettings {
	/** Use it. Turned on when the model is got. The model itself is kept per device. */
	on: boolean;
	/** Search also lists clips close in meaning. */
	search: boolean;
	/** "For this note" also lists clips close in meaning. */
	sidebar: boolean;
	/** How close a clip must be to count. */
	near: "close" | "some" | "loose";
	/** A device that has these settings but no model gets the model by itself. */
	auto: boolean;
}

export interface Settings {
	/** Where clips are: anywhere in the vault, or only in some folders. */
	scope: "vault" | "folders";
	/** Folders that hold clips, when scope is "folders". */
	folders: string[];
	/** ==marked text== inside normal paragraphs counts as a clip. */
	marks: boolean;
	/** Plain > quotes with no marks count as clips. */
	plainQuotes: boolean;
	minWords: number;
	/** On a phone or tablet, a YouTube video's original opens in ObsiTube (obsitube://watch?v=…). */
	openInApp: boolean;

	/** Before 0.15.0: one fixed way. Kept only to carry old choices over to ways. */
	insertFormat: InsertFormat;
	calloutType: string;
	insertNote: boolean;
	insertWhere: boolean;
	/** The ways to put a clip in, in the order of their number keys. */
	ways: Way[];
	/** The id of the way Enter uses. */
	defaultWay: string;
	/** The text of a link to the clip's note. */
	linkText: string;
	/** Enter on a clip opens the part picker first. Off: Enter puts the whole clip in at once. */
	enterPicks: boolean;

	/** Pasted clip text counts as a use, not only embeds and links. */
	countQuotes: boolean;
	/** Notes in these folders never count as uses (templates, archives). */
	ignoreFolders: string[];
	/** "Used 3×" after each clip in your clip notes. */
	badges: boolean;


	panelCount: number;
	/** How many clips the side bar shows at first, and adds with Show more. */
	panelFirst: number;
	/** The side bar's look: calm two-line clips, detailed cards, or the words alone. */
	panelLook: PanelLook;
	/** Show more: all the rest, or the same number again. */
	panelMore: "all" | "step";
	/** When the side bar finds clips again: when you pause typing, as you type, or only on another note. */
	panelUpdate: "pause" | "live" | "switch";
	/** The clips already used in this note, at the top of the side bar. */
	panelUsed: "folded" | "open" | "hidden";
	/** Clips for Excalidraw drawings too. */
	panelDrawings: boolean;
	/** The side bar follows the paragraph at the cursor, with your notes and words that fit it (was the Nearby plugin). */
	panelFollow: boolean;
	/** What the paragraph view reads: your notes, words, how close in meaning. */
	nearby: NearbySettings;
	/** Nearby's own settings were brought over once. */
	nearbyImported: boolean;
	/** How cards look in the library. */
	libraryLook: LibraryLook;
	/** Hide the " ^clip-abc" id an embed adds, except on the line with the cursor. */
	hideIds: boolean;
	/** Open "For this note" in the side bar when Obsidian starts. */
	panelOnStart: boolean;
	/** j, k, gg, G and other Vim letters move and act on clips in the side bar and the library. */
	vimKeys: boolean;
	/** A line at the bottom of the side bar and the library with the keys of the row you are on. Desktop only. */
	keyHints: boolean;

	/** Your own word for each highlight colour, like { yellow: "Idea" }. Wins over the Obsi apps' colour key notes. */
	colourNames: Record<string, string>;
	/** The notes you saved clips for lately, newest first, so Save for a note offers them first. */
	writingRecent: string[];
	/** How Gather grouped clips last time, so it opens the same way. "" until you pick one. */
	gatherBy: string;

	query: Query;
	/** The side bar's own filters, sort and groups. */
	panelQuery: Query;
	showWhatsNew: boolean;
	ai: AiSettings;
	index: IndexSettings;
}

export const DEFAULT_SETTINGS: Settings = {
	scope: "vault",
	folders: [],
	marks: true,
	plainQuotes: false,
	minWords: 3,
	openInApp: false,
	insertFormat: "quote",
	calloutType: "quote",
	insertNote: false,
	insertWhere: true,
	ways: PRESET_WAYS.map((w) => ({ ...w })),
	defaultWay: "callout",
	linkText: DEFAULT_LINK_TEXT,
	enterPicks: true,
	countQuotes: true,
	ignoreFolders: [],
	badges: true,
	panelCount: 25,
	panelFirst: 5,
	panelLook: "calm",
	panelMore: "all",
	panelUpdate: "pause",
	panelUsed: "folded",
	panelDrawings: false,
	panelFollow: false,
	nearby: { ...NEARBY_DEFAULTS, wait: 2, skip: [], kinds: [] },
	nearbyImported: false,
	libraryLook: "full",
	hideIds: true,
	panelOnStart: false,
	vimKeys: true,
	keyHints: true,
	colourNames: {},
	writingRecent: [],
	gatherBy: "",
	query: EMPTY_QUERY,
	panelQuery: { ...EMPTY_QUERY, sort: "fit", group: "source" },
	showWhatsNew: true,
	ai: {
		on: false,
		provider: "openrouter",
		app: "",
		baseUrl: "https://openrouter.ai/api/v1",
		model: "google/gemini-2.5-flash-lite",
		keyName: "clips-ai",
		meaning: true,
		order: true,
		enter: false,
		depth: "all",
		tags: "tap",
	},
	index: { on: false, search: true, sidebar: true, near: "some", auto: true },
};

export interface Provider {
	name: string;
	url: string;
	/** A small, fast model that is enough for these short jobs. */
	model: string;
	key: boolean;
	/** Where to get a key. */
	keyPage?: string;
	/** How the key looks, to catch a key pasted into the wrong service. */
	keyHint?: RegExp;
	/** "anthropic" uses Anthropic's own way to ask. All others use the OpenAI way. */
	style?: "anthropic";
}

export const PROVIDERS: Record<AiProvider, Provider> = {
	openrouter: { name: "OpenRouter", url: "https://openrouter.ai/api/v1", model: "google/gemini-2.5-flash-lite", key: true, keyPage: "https://openrouter.ai/keys", keyHint: /^sk-or-/ },
	anthropic: { name: "Anthropic", url: "https://api.anthropic.com/v1", model: "claude-haiku-5-5", key: true, keyPage: "https://console.anthropic.com/settings/keys", keyHint: /^sk-ant-/, style: "anthropic" },
	openai: { name: "OpenAI", url: "https://api.openai.com/v1", model: "gpt-4.1-mini", key: true, keyPage: "https://platform.openai.com/api-keys", keyHint: /^sk-(?!or-|ant-)/ },
	gemini: { name: "Google Gemini", url: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-2.5-flash-lite", key: true, keyPage: "https://aistudio.google.com/apikey", keyHint: /^AIza/ },
	groq: { name: "Groq", url: "https://api.groq.com/openai/v1", model: "llama-3.1-8b-instant", key: true, keyPage: "https://console.groq.com/keys", keyHint: /^gsk_/ },
	mistral: { name: "Mistral", url: "https://api.mistral.ai/v1", model: "mistral-small-latest", key: true, keyPage: "https://console.mistral.ai/api-keys" },
	deepseek: { name: "DeepSeek", url: "https://api.deepseek.com/v1", model: "deepseek-chat", key: true, keyPage: "https://platform.deepseek.com/api_keys", keyHint: /^sk-/ },
	xai: { name: "xAI", url: "https://api.x.ai/v1", model: "grok-3-mini", key: true, keyPage: "https://console.x.ai", keyHint: /^xai-/ },
	custom: { name: "Other service", url: "", model: "", key: true },
	local: { name: "On this device", url: "", model: "", key: false },
	network: { name: "On your network", url: "", model: "", key: false },
	phone: { name: "Obsi app on this phone", url: "", model: "phone", key: false },
};

/** The services with a key, for the setup list. */
export const SERVICES: AiProvider[] = ["openrouter", "anthropic", "openai", "gemini", "groq", "mistral", "deepseek", "xai", "custom"];

/** Where the link token for an Obsi app on the phone is kept in Obsidian's key store. */
export const PHONE_SECRET = "clips-phone";

export interface PluginData {
	settings: Settings;
	clips: Record<string, ClipState>;
	seenVersion: string;
	welcomed: boolean;
	/** Kept AI results, so nothing is asked twice. */
	memo: { words: Record<string, string[]>; picks: Record<string, string[]>; tags: Record<string, string[]>; tagged: string[] };
	/** Answers to Ask, kept so the same question on the same records is never asked again. At most 200. */
	asks: Record<string, SavedAnswer>;
}

export const EMPTY_DATA: PluginData = {
	settings: DEFAULT_SETTINGS,
	clips: {},
	seenVersion: "",
	welcomed: false,
	memo: { words: {}, picks: {}, tags: {}, tagged: [] },
	asks: {},
};

/** The words each choice may be. A saved value that is not one of them goes back to the default. */
const CHOICES: Record<string, readonly string[]> = {
	scope: ["vault", "folders"],
	insertFormat: ["quote", "embed", "plain"],
	panelLook: ["calm", "detailed", "text"],
	panelMore: ["all", "step"],
	panelUpdate: ["pause", "live", "switch"],
	panelUsed: ["folded", "open", "hidden"],
	libraryLook: ["full", "compact", "text"],
	depth: ["all", "likely"],
	tags: ["tap", "auto"],
	gatherBy: ["", "source", "about", "tag", "color"],
	near: ["close", "some", "loose"],
	sort: ["fit", "relevance", "clipped", "used", "lastUsed", "source", "length", "color", "shuffle"],
	group: ["none", "source", "kind", "tag", "about", "month", "color", "use"],
	use: ["any", "unused", "used", "often"],
	saved: ["any", "starred", "archived"],
	noted: ["any", "yes", "no"],
	since: ["any", "7", "30", "90", "365"],
};

/** Numbers that must stay in a range. */
const RANGES: Record<string, [number, number]> = { minWords: [1, 50], panelCount: [1, 500], panelFirst: [1, 50] };

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * A fresh copy of `def` with every saved value of the right type laid over it. Nothing is shared with the
 * defaults, so changing a setting can never change a default by accident.
 */
function fit<T>(raw: unknown, def: T): T {
	if (Array.isArray(def)) {
		if (!Array.isArray(raw)) return [...def] as T;
		return raw.filter((v) => typeof v === "string") as T;
	}
	if (!isObj(def)) return def;
	const out = {} as Record<string, unknown>;
	const r = isObj(raw) ? raw : {};
	for (const [k, d] of Object.entries(def)) {
		const v = r[k];
		if (isObj(d) || Array.isArray(d)) out[k] = fit(v, d);
		else if (typeof v !== typeof d) out[k] = d;
		else if (CHOICES[k] && !CHOICES[k].includes(v as string)) out[k] = d;
		else if (typeof v === "number") {
			const [lo, hi] = RANGES[k] ?? [-Infinity, Infinity];
			out[k] = Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : d;
		} else out[k] = v;
	}
	return out as T;
}

/** A clip's saved state, with anything of the wrong type dropped. */
function stateFrom(raw: unknown): ClipState | null {
	if (!isObj(raw)) return null;
	const st: ClipState = {};
	if (raw.star) st.star = 1;
	if (raw.arch) st.arch = 1;
	if (Array.isArray(raw.tags)) {
		const tags = raw.tags.filter((t): t is string => typeof t === "string" && !!t.trim());
		if (tags.length) st.tags = tags;
	}
	if (isObj(raw.uses)) {
		const uses: Record<string, number> = {};
		for (const [k, v] of Object.entries(raw.uses)) if (typeof v === "number" && Number.isFinite(v)) uses[k] = v;
		if (Object.keys(uses).length) st.uses = uses;
	}
	if (typeof raw.put === "number" && Number.isFinite(raw.put)) st.put = raw.put;
	if (Array.isArray(raw.done)) {
		const done = raw.done.filter((t): t is string => typeof t === "string" && !!t.trim());
		if (done.length) st.done = done;
	}
	return Object.keys(st).length ? st : null;
}

/** Colour words: a map of short strings, with anything else dropped. */
function wordsFrom(raw: unknown): Record<string, string> {
	const out: Record<string, string> = {};
	if (isObj(raw)) for (const [k, v] of Object.entries(raw)) if (typeof v === "string" && /^[a-z]+$/.test(k)) out[k] = v.slice(0, 24);
	return out;
}

/** A map of string lists (AI memo), with anything else dropped. */
function listsFrom(raw: unknown): Record<string, string[]> {
	const out: Record<string, string[]> = {};
	if (isObj(raw)) for (const [k, v] of Object.entries(raw)) if (Array.isArray(v)) out[k] = v.filter((x): x is string => typeof x === "string");
	return out;
}

/** Fills in anything missing from saved data, so an older or damaged data.json still loads. */
export function mergeData(raw: unknown): PluginData {
	const d = isObj(raw) ? raw : {};
	const s = (isObj(d.settings) ? d.settings : {}) as Partial<Settings> & Record<string, unknown>;
	const base = fit(s, DEFAULT_SETTINGS);
	const clips: Record<string, ClipState> = {};
	if (isObj(d.clips)) for (const [id, st] of Object.entries(d.clips)) {
		const clean = stateFrom(st);
		if (clean) clips[id] = clean;
	}
	const memo = isObj(d.memo) ? d.memo : {};
	return {
		settings: {
			...base,
			// 0.1.0 only had folders: someone who picked folders keeps them.
			scope: s.scope === "vault" || s.scope === "folders" ? s.scope : base.folders.length ? "folders" : "vault",
			ai: aiFrom(base.ai),
			// 0.15.0 made the one fixed way a list of ways; old choices carry over.
			ways: Array.isArray(s.ways) ? waysFrom(s.ways) : waysFromOld(base),
			defaultWay: typeof s.defaultWay === "string" ? s.defaultWay : ({ quote: "callout", embed: "embed", plain: "plain" } as const)[base.insertFormat] ?? "callout",
			linkText: base.linkText.trim() ? base.linkText : DEFAULT_LINK_TEXT,
			colourNames: wordsFrom(s.colourNames),
		},
		clips,
		seenVersion: typeof d.seenVersion === "string" ? d.seenVersion : "",
		welcomed: d.welcomed === true,
		memo: { words: listsFrom(memo.words), picks: listsFrom(memo.picks), tags: listsFrom(memo.tags), tagged: Array.isArray(memo.tagged) ? memo.tagged.filter((x): x is string => typeof x === "string") : [] },
		asks: answersFrom(d.asks),
	};
}

/** Saved AI settings, with 0.1.0's "ollama" service read as a model on this device. */
function aiFrom(a: AiSettings): AiSettings {
	a = { ...a };
	if ((a.provider as string) === "ollama") {
		a.provider = "local";
		a.app = a.app || "Ollama";
	}
	if (!(a.provider in PROVIDERS)) a.provider = "openrouter";
	return a;
}
