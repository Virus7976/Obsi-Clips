// Knowledge records: what an Obsi app learned about one book, video or lesson, written once by its analysis to
// Obsi/<App>/Knowledge/<slug>.json. Clips reads them so you can find and cite what the apps learned on the
// computer, and ask about it later with no new analysis. See obsi-core's Knowledge.kt for the writer.
//
// Here: reading one file (defensively), keeping only what search needs, the entries Find and cite lists, the people
// and ideas merged across items, and the text each one is cited as. No Obsidian parts, so it can be tested alone.
import { clock } from "./obsiFile";
import { webLink } from "./links";
import { normalize } from "./text";

/** Where in the item: a chapter and offset in a book, a second in a video. */
export interface KAt {
	ch?: number;
	off?: number;
	sec?: number;
}

export interface KSource {
	kind: string;
	title: string;
	author: string;
	year: string;
	url: string;
	videoId: string;
	channel: string;
	course: string;
	lesson: string;
	/** The item's note in the vault, with ".md". "" when it has none. */
	note: string;
	/** The app's own link to the item. */
	link: string;
}

export interface KPart {
	i: number;
	head: string;
	digest: string;
	at: KAt;
}

export interface KClaim {
	c: string;
	sup: string;
	part: number;
	at: KAt;
}

export interface KQuote {
	t: string;
	why: string;
	part: number;
	at: KAt;
}

export interface KEntity {
	n: string;
	k: string;
	al: string[];
	about: string;
	parts: number[];
	m: number;
	/** Its note in the vault, with ".md". "" when it has none. */
	note: string;
}

export interface KSection {
	t: string;
	sum: string;
	at: KAt;
}

export interface KTake {
	take: string;
	ents: string[];
}

/** One record, cut down to what search, citing and asking need. Runs, numbers and full text are left out. */
export interface KRecord {
	id: string;
	/** "tube", "read" or "learn". */
	app: string;
	itemKey: string;
	updatedAt: number;
	/** The JSON file it was read from. */
	path: string;
	source: KSource;
	summary: string;
	ideas: string[];
	parts: KPart[];
	claims: KClaim[];
	quotes: KQuote[];
	entities: KEntity[];
	sections: KSection[];
	/** Block id ("hl-ab12", lower case) to what the analysis makes of that highlight. */
	hl: Record<string, KTake>;
	tags: string[];
}

/** The files the apps write: Obsi/<App>/Knowledge/<slug>.json. */
export const KNOWLEDGE_FILE = /^Obsi\/[^/]+\/Knowledge\/[^/]+\.json$/i;

export function isKnowledgePath(path: string): boolean {
	return KNOWLEDGE_FILE.test(path);
}

/** The apps cap a file at 48 KB; anything far over that is not one of theirs. */
export const MAX_FILE_BYTES = 128 * 1024;

const CAP = { parts: 400, claims: 60, quotes: 40, entities: 150, sections: 200, ideas: 20, hl: 400, tags: 30, al: 8 };
const LEN = { title: 200, summary: 900, digest: 700, claim: 400, quote: 600, why: 200, about: 400, head: 80, take: 400 };

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown, max = 300): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const int = (v: unknown, d = -1): number => (typeof v === "number" && Number.isInteger(v) ? v : d);
const list = (v: unknown, max: number): unknown[] => (Array.isArray(v) ? v.slice(0, max) : []);
const strs = (v: unknown, max: number, len = 80): string[] => list(v, max).map((x) => str(x, len)).filter(Boolean);
const mdPath = (p: string): string => {
	const s = p.replace(/\\/g, "/").replace(/^\/+/, "").trim();
	return s && !/\.md$/i.test(s) ? s + ".md" : s;
};

function atOf(v: unknown): KAt {
	if (!isObj(v)) return {};
	const at: KAt = {};
	const ch = num(v.ch);
	const off = num(v.off);
	const sec = num(v.sec);
	if (ch !== undefined && ch >= 0) at.ch = Math.floor(ch);
	if (off !== undefined && off >= 0) at.off = Math.floor(off);
	if (sec !== undefined && sec >= 0) at.sec = sec;
	return at;
}

/** The app a record is from: its own word, else the folder (Obsi/Tube/… is "tube"). */
function appOf(raw: unknown, path: string): string {
	const a = str(raw, 20).toLowerCase();
	if (a) return a;
	return (/^Obsi\/([^/]+)\//i.exec(path)?.[1] ?? "").toLowerCase();
}

/**
 * One knowledge file as a record, or null when it is not one: not JSON, not an object, not version 1, or no id.
 * Unknown fields are ignored, wrong types dropped, long text and long lists cut.
 */
export function parseRecord(text: string, path: string): KRecord | null {
	let raw: unknown;
	try {
		raw = JSON.parse(text);
	} catch {
		return null;
	}
	if (!isObj(raw) || raw.v !== 1) return null;
	const id = str(raw.id, 80);
	if (!id) return null;
	const s = isObj(raw.source) ? raw.source : {};
	const source: KSource = {
		kind: str(s.kind, 20).toLowerCase(),
		title: str(s.title, LEN.title),
		author: str(s.author, 120),
		year: typeof s.year === "number" && Number.isFinite(s.year) ? String(s.year) : str(s.year, 10),
		url: str(s.url, 500),
		videoId: str(s.videoId, 40),
		channel: str(s.channel, 120),
		course: str(s.course, 120),
		lesson: str(s.lesson, 120),
		note: mdPath(str(s.note, 400)),
		link: str(s.link, 500),
	};
	const parts: KPart[] = [];
	list(raw.parts, CAP.parts).forEach((p, n) => {
		if (!isObj(p)) return;
		const digest = str(p.digest, LEN.digest);
		const heads = strs(p.heads, 3, LEN.head);
		if (!digest && !heads.length) return;
		parts.push({ i: int(p.i, n), head: heads[0] ?? "", digest, at: atOf(p.from) });
	});
	const claims: KClaim[] = [];
	for (const c of list(raw.claims, CAP.claims)) {
		if (!isObj(c)) continue;
		const t = str(c.c, LEN.claim);
		if (t) claims.push({ c: t, sup: str(c.sup, 12), part: int(c.part), at: atOf(c.at) });
	}
	const quotes: KQuote[] = [];
	for (const q of list(raw.quotes, CAP.quotes)) {
		if (!isObj(q)) continue;
		const t = str(q.t, LEN.quote);
		if (t) quotes.push({ t, why: str(q.why, LEN.why), part: int(q.part), at: atOf(q.at) });
	}
	const entities: KEntity[] = [];
	for (const e of list(raw.entities, CAP.entities)) {
		if (!isObj(e)) continue;
		const n = str(e.n, 120);
		if (!n) continue;
		entities.push({
			n,
			k: str(e.k, 20).toLowerCase() || "concept",
			al: strs(e.al, CAP.al, 120).filter((a) => a.toLowerCase() !== n.toLowerCase()),
			about: str(e.about, LEN.about),
			parts: list(e.parts, 200).filter((x): x is number => typeof x === "number" && Number.isInteger(x)),
			m: Math.max(0, int(e.m, 0)),
			note: mdPath(str(e.note, 400)),
		});
	}
	const sections: KSection[] = [];
	for (const x of list(raw.sections, CAP.sections)) {
		if (!isObj(x)) continue;
		const t = str(x.t, LEN.head);
		const sum = str(x.sum, LEN.digest);
		if (sum) sections.push({ t, sum, at: atOf(x.at) });
	}
	const hl: Record<string, KTake> = {};
	if (isObj(raw.hl)) {
		for (const [k, v] of Object.entries(raw.hl).slice(0, CAP.hl)) {
			if (!isObj(v)) continue;
			const take = str(v.take, LEN.take);
			if (take && /^hl-/i.test(k)) hl[k.toLowerCase()] = { take, ents: strs(v.ents, 12, 120) };
		}
	}
	const at = num(raw.updatedAt);
	return {
		id,
		app: appOf(raw.app, path),
		itemKey: str(raw.itemKey, 200),
		updatedAt: at !== undefined && at > 0 ? at : 0,
		path,
		source,
		summary: str(raw.summary, LEN.summary),
		ideas: strs(raw.ideas, CAP.ideas, 300),
		parts,
		claims,
		quotes,
		entities,
		sections,
		hl,
		tags: strs(raw.tags, CAP.tags, 60).map((t) => t.replace(/^#/, "").replace(/\s+/g, "-")),
	};
}

/** One record per item: two files of the same item (a copy, an old slug), the newest one wins. */
export function newestPerItem(records: Iterable<KRecord>): KRecord[] {
	const by = new Map<string, KRecord>();
	for (const r of records) {
		const k = r.itemKey || r.id;
		const was = by.get(k);
		if (!was || r.updatedAt > was.updatedAt || (r.updatedAt === was.updatedAt && r.path < was.path)) by.set(k, r);
	}
	return [...by.values()];
}

// ---------------------------------------------------------------------------
// Where in the item, and how a cite says it
// ---------------------------------------------------------------------------

/** True for a record of something you watch: a time is its place. */
export function isTimed(r: KRecord): boolean {
	return r.app === "tube" || r.app === "learn" || ["video", "lesson", "podcast", "movie"].includes(r.source.kind);
}

/** "Chapter 4" as "ch. 4", cut short. */
function shortHead(h: string): string {
	return h.replace(/^chapter\s+/i, "ch. ").slice(0, 48);
}

/** Where in the item, in words: "12:40" in a video, the chapter's name (or "ch. 4") in a book. "" when unknown. */
export function whereOf(r: KRecord, at: KAt, part = -1): string {
	if (typeof at.sec === "number" && isTimed(r)) return clock(at.sec);
	const p = part >= 0 ? r.parts.find((x) => x.i === part) : undefined;
	if (p?.head) return shortHead(p.head);
	if (typeof at.ch === "number") return "ch. " + (at.ch + 1);
	if (p && typeof p.at.sec === "number" && isTimed(r)) return clock(p.at.sec);
	return "";
}

/** What to call the item: its title, else what it is. */
export function titleOf(r: KRecord): string {
	return r.source.title || r.source.lesson || (r.source.kind ? r.source.kind.charAt(0).toUpperCase() + r.source.kind.slice(1) : "Untitled");
}

/** "Sapiens · ch. 4", "Breach talk · 12:40". */
export function sourceLabel(r: KRecord, where: string): string {
	return titleOf(r) + (where ? " · " + where : "");
}

/** The id the app knows the item by: "read:abc" is "abc". */
function itemId(r: KRecord): string {
	const k = r.itemKey;
	const i = k.indexOf(":");
	return i >= 0 ? k.slice(i + 1) : k;
}

/**
 * The app's own link to a second of the item, as the apps write it on a highlight (obsi-core link/Links.kt):
 * obsitube://watch?v=ID&t=S, obsitube://movie/ID?t=S, obsilearn://open?id=ID&t=S. "" when there is no second.
 */
export function appMomentLink(r: KRecord, sec: number | undefined): string {
	if (typeof sec !== "number" || sec < 0) return "";
	const t = Math.floor(sec);
	const enc = encodeURIComponent;
	if (r.app === "tube") {
		if (r.source.kind === "movie" || r.source.kind === "episode") {
			const id = itemId(r);
			return id ? `obsitube://movie/${enc(id)}?t=${t}` : "";
		}
		const v = r.source.videoId || itemId(r);
		return v ? `obsitube://watch?v=${enc(v)}&t=${t}` : "";
	}
	if (r.app === "learn") {
		const id = itemId(r);
		return id ? `obsilearn://open?id=${enc(id)}&t=${t}` : "";
	}
	return "";
}

/** A link target Markdown keeps whole: no spaces or brackets. */
function safeUrl(u: string): string {
	return u.replace(/\(/g, "%28").replace(/\)/g, "%29").replace(/ /g, "%20");
}

/**
 * The place, for a cite: a video's time linked to that second, the way a highlight's time is written
 * ([12:40](link), on a computer the YouTube page at that second), else the place in words.
 */
export function momentText(r: KRecord, at: KAt, part = -1): string {
	const where = whereOf(r, at, part);
	const sec = typeof at.sec === "number" ? at.sec : part >= 0 ? r.parts.find((x) => x.i === part)?.at.sec : undefined;
	const app = isTimed(r) ? appMomentLink(r, sec) : "";
	if (!app || !where) return where;
	return `[${where}](${safeUrl(webLink(app) ?? app)})`;
}

/** A quote cited on lines of its own, like the Quote way: the words, then where they are from. */
export function citeQuote(text: string, link: string, moment: string): string {
	const body = text.split(/\n+/).map((l) => "> " + l.trim()).join("\n");
	const from = [link, moment].filter(Boolean).join(", ");
	return from ? `${body}\n>\n> ${from}` : body;
}

/** A claim, summary or about line cited as a sentence: the words, then where from in brackets. */
export function citeLine(text: string, link: string, moment: string): string {
	const from = [link, moment].filter(Boolean).join(", ");
	return from ? `${text.trim()} (${from})` : text.trim();
}

/** A wiki link to a note when Obsidian is not there to make one: [[Folder/Note|Title]]. */
export function wikiLink(path: string, text: string): string {
	if (!path) return text;
	const target = path.replace(/\.md$/i, "");
	const alias = text.replace(/[[\]|]/g, "");
	return alias && alias !== target ? `[[${target}|${alias}]]` : `[[${target}]]`;
}

// ---------------------------------------------------------------------------
// The entries Find and cite lists
// ---------------------------------------------------------------------------

export type KKind = "claim" | "quote" | "part" | "section" | "entity" | "summary" | "take";

/** A pointer to one thing in a record: small, so it can be kept with a cached answer. */
export interface KRef {
	/** The record's id. */
	r: string;
	k: KKind;
	/** Its place in its list; for a take, the block id. */
	i: number | string;
}

export interface KEntry {
	ref: KRef;
	rec: KRecord;
	kind: KKind;
	/** The words shown and cited. */
	title: string;
	/** More words to search: why it matters, the chapter. */
	text: string;
	where: string;
	at: KAt;
	part: number;
	/** For an entity: its name. */
	name?: string;
}

/** The word for each kind, shown on its icon. */
export const KIND_NAME: Record<KKind, string> = {
	claim: "Claim",
	quote: "Quote from analysis",
	part: "Part summary",
	section: "Section summary",
	entity: "Person or idea",
	summary: "Summary",
	take: "Take on a highlight",
};

export const KIND_ICON: Record<KKind, string> = {
	claim: "badge-check",
	quote: "quote",
	part: "list",
	section: "heading",
	entity: "user-round",
	summary: "book-open",
	take: "message-square",
};

/** The thing a ref points to, or null when the record no longer has it. */
export function entryOf(rec: KRecord, ref: KRef): KEntry | null {
	const i = typeof ref.i === "number" ? ref.i : -1;
	const base = { ref, rec, kind: ref.k };
	switch (ref.k) {
		case "claim": {
			const c = rec.claims[i];
			return c ? { ...base, title: c.c, text: "", where: whereOf(rec, c.at, c.part), at: c.at, part: c.part } : null;
		}
		case "quote": {
			const q = rec.quotes[i];
			return q ? { ...base, title: q.t, text: q.why, where: whereOf(rec, q.at, q.part), at: q.at, part: q.part } : null;
		}
		case "part": {
			const p = rec.parts[i];
			return p?.digest ? { ...base, title: p.digest, text: p.head, where: whereOf(rec, p.at, p.i), at: p.at, part: p.i } : null;
		}
		case "section": {
			const s = rec.sections[i];
			return s ? { ...base, title: s.sum, text: s.t, where: s.t ? shortHead(s.t) : whereOf(rec, s.at), at: s.at, part: -1 } : null;
		}
		case "entity": {
			const e = rec.entities[i];
			return e ? { ...base, title: e.about ? `${e.n}: ${e.about}` : e.n, text: e.al.join(" "), where: "", at: {}, part: e.parts[0] ?? -1, name: e.n } : null;
		}
		case "summary":
			return rec.summary ? { ...base, title: rec.summary, text: rec.ideas.join(" "), where: "", at: {}, part: -1 } : null;
		case "take": {
			const t = typeof ref.i === "string" ? rec.hl[ref.i] : undefined;
			return t ? { ...base, title: t.take, text: t.ents.join(" "), where: "", at: {}, part: -1 } : null;
		}
	}
	return null;
}

/** Every claim, quote, part digest and section summary of a record, as Find and cite lists them. */
export function entriesOf(rec: KRecord): KEntry[] {
	const out: KEntry[] = [];
	const add = (k: KKind, n: number) => {
		const e = entryOf(rec, { r: rec.id, k, i: n });
		if (e) out.push(e);
	};
	rec.claims.forEach((_, n) => add("claim", n));
	rec.quotes.forEach((_, n) => add("quote", n));
	rec.parts.forEach((_, n) => add("part", n));
	rec.sections.forEach((_, n) => add("section", n));
	return out;
}

/** Words for matching one text to another: case, marks and punctuation gone. */
const flat = (t: string) => normalize(t);

/**
 * The record's quotes that are not one of your highlights already: a quote the app took from a highlight of the
 * same item is shown once, as your clip. A match is the same words, or one inside the other (20 letters or more).
 */
export function withoutKnownQuotes(entries: KEntry[], clipTexts: string[]): KEntry[] {
	if (!clipTexts.length) return entries;
	const mine = clipTexts.map(flat).filter(Boolean);
	const same = (a: string) => mine.some((b) => a === b || (Math.min(a.length, b.length) >= 20 && (a.includes(b) || b.includes(a))));
	return entries.filter((e) => e.kind !== "quote" || !same(flat(e.title)));
}

// ---------------------------------------------------------------------------
// People, places and ideas across every item
// ---------------------------------------------------------------------------

export interface Mention {
	rec: KRecord;
	/** Its place in rec.entities. */
	i: number;
	ent: KEntity;
}

export interface EntityHub {
	/** The name most items use. */
	name: string;
	kind: string;
	/** Every way it is named, normalized, its name first. */
	keys: string[];
	/** The best about line: the longest. */
	about: string;
	/** Its note, from the first item that has one. */
	note: string;
	mentions: Mention[];
}

/**
 * Every person, place, work and idea, with one hub for each across items: two items that name the same person
 * (by name or alias) share a hub. Most mentioned first.
 */
export function entityHubs(records: KRecord[]): EntityHub[] {
	const byKey = new Map<string, EntityHub>();
	const hubs: EntityHub[] = [];
	for (const rec of records) {
		rec.entities.forEach((ent, i) => {
			const keys = [ent.n, ...ent.al].map(flat).filter((k) => k.length >= 2);
			if (!keys.length) return;
			let hub = keys.map((k) => byKey.get(k)).find(Boolean);
			if (!hub) {
				hub = { name: ent.n, kind: ent.k, keys: [], about: "", note: "", mentions: [] };
				hubs.push(hub);
			}
			for (const k of keys) {
				if (!hub.keys.includes(k)) hub.keys.push(k);
				if (!byKey.has(k)) byKey.set(k, hub);
			}
			if (!hub.mentions.some((m) => m.rec === rec)) hub.mentions.push({ rec, i, ent });
			if (ent.about.length > hub.about.length) hub.about = ent.about;
			if (!hub.note && ent.note) hub.note = ent.note;
		});
	}
	const weight = (h: EntityHub) => h.mentions.reduce((s, m) => s + 1 + Math.min(20, m.ent.m) / 20, 0);
	return hubs.sort((a, b) => weight(b) - weight(a) || a.name.localeCompare(b.name));
}

/** True when `text` names the hub as a whole word or words. */
export function names(hub: Pick<EntityHub, "keys">, text: string): boolean {
	const t = " " + flat(text) + " ";
	return hub.keys.some((k) => k.length >= 3 && t.includes(" " + k + " "));
}

/**
 * The person, place or idea you point at in the editor: the one a selection names, or with no selection the one
 * the line names that has the word under the cursor in its name. Longest name first. Null when none.
 */
export function hubAt(hubs: EntityHub[], selection: string, line: string, word: string): EntityHub | null {
	const longest = (a: EntityHub, b: EntityHub) => Math.max(...b.keys.map((k) => k.length)) - Math.max(...a.keys.map((k) => k.length));
	if (selection.trim()) return hubs.filter((h) => names(h, selection)).sort(longest)[0] ?? null;
	const w = flat(word);
	if (w.length < 3) return null;
	return hubs.filter((h) => h.keys.some((k) => k.split(" ").includes(w)) && names(h, line)).sort(longest)[0] ?? null;
}

export interface AboutGroup {
	rec: KRecord;
	about: KEntry | null;
	quotes: KEntry[];
	claims: KEntry[];
}

/**
 * Everything about one person, place or idea: for each item that names it, its about line there, and the quotes
 * and claims that name it (or sit in a part it is in). Items that mention it most come first.
 */
export function everythingAbout(hub: EntityHub, maxEach = 6): AboutGroup[] {
	const out: AboutGroup[] = [];
	for (const m of hub.mentions) {
		const rec = m.rec;
		const inPart = new Set(m.ent.parts);
		const about = entryOf(rec, { r: rec.id, k: "entity", i: m.i });
		const pick = (k: "quote" | "claim", n: number, text: string, part: number) => (names(hub, text) || (part >= 0 && inPart.has(part)) ? entryOf(rec, { r: rec.id, k, i: n }) : null);
		const quotes = rec.quotes.map((q, n) => pick("quote", n, q.t + " " + q.why, q.part)).filter((e): e is KEntry => !!e);
		const claims = rec.claims.map((c, n) => pick("claim", n, c.c, c.part)).filter((e): e is KEntry => !!e);
		// What names it outright first, then what only shares its part.
		const first = (list: KEntry[]) => list.sort((a, b) => Number(names(hub, b.title)) - Number(names(hub, a.title))).slice(0, maxEach);
		out.push({ rec, about, quotes: first(quotes), claims: first(claims) });
	}
	return out.sort((a, b) => b.quotes.length + b.claims.length - (a.quotes.length + a.claims.length) || b.rec.updatedAt - a.rec.updatedAt);
}

// ---------------------------------------------------------------------------
// Takes on highlights, preferred over the analysis note's
// ---------------------------------------------------------------------------

/** The kind Clips files a record's entity under: person, place, work, organisation, else an idea. */
export function entityKind(k: string): "person" | "place" | "work" | "organisation" | "concept" {
	const v = k.toLowerCase();
	if (v === "person" || v === "people" || v === "character") return "person";
	if (v === "place" || v === "location") return "place";
	if (["work", "book", "film", "movie", "song", "paper", "article"].includes(v)) return "work";
	if (["organisation", "organization", "org", "company", "group", "institution"].includes(v)) return "organisation";
	return "concept";
}

/** What the record makes of one highlight (by block id), with the entities it names. Null when it has nothing. */
export function takeFor(rec: KRecord, block: string): { take: string; ents: KEntity[] } | null {
	const t = rec.hl[block.toLowerCase()];
	if (!t) return null;
	const ents: KEntity[] = [];
	for (const name of t.ents) {
		const n = name.toLowerCase();
		const e = rec.entities.find((x) => x.n.toLowerCase() === n || x.al.some((a) => a.toLowerCase() === n));
		if (e && !ents.includes(e)) ents.push(e);
	}
	return { take: t.take, ents };
}
