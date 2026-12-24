// The shapes of clips and the rules for sorting, filtering and picking them. No Obsidian parts.
import type { EntityKind } from "./analysis";
import type { ClipFormat, ParsedClip } from "./parse";
import { fuzzyMatch, hashId, type Range } from "./text";

export type Kind = "video" | "film" | "show" | "article" | "book" | "bible" | "course" | "podcast" | "note";
export const KINDS: { id: Kind; name: string }[] = [
	{ id: "video", name: "Videos" },
	{ id: "film", name: "Films" },
	{ id: "show", name: "Shows" },
	{ id: "article", name: "Articles" },
	{ id: "book", name: "Books" },
	{ id: "bible", name: "Bible" },
	{ id: "course", name: "Courses" },
	{ id: "podcast", name: "Podcasts" },
	{ id: "note", name: "Notes" },
];
/** The kind an Obsi app names in a note's type property. */
const OBSI_TYPES: Record<string, Kind> = {
	"obsitube-video": "video",
	"obsitube-movie": "film",
	"obsitube-episode": "show",
	"obsiread-article": "article",
	"obsiread-book": "book",
	"obsilearn-lesson": "course",
};

/**
 * What kind of thing a clip note is from. A note an Obsi app wrote says so in its type property, so that comes
 * first; for any other note the kind is a guess from its path, frontmatter, url and clips.
 */
export function kindOf(path: string, fm: Record<string, unknown>, url: string, parsed: ParsedClip[]): Kind {
	const p = path.toLowerCase();
	const type = typeof fm.type === "string" ? fm.type.trim().toLowerCase() : "";
	const named = OBSI_TYPES[type];
	if (named) return named;
	// An Obsi note with a type this version does not know: go by the app's name in it.
	if (fm.obsi_id != null || /^obsi/.test(type)) {
		if (/^obsitube-(movie|film)/.test(type)) return "film";
		if (/^obsitube-(episode|show|series)/.test(type)) return "show";
		if (/^obsilearn/.test(type)) return "course";
		if (/^obsiread/.test(type)) return /book/.test(type) ? "book" : "article";
		if (/^obsitube/.test(type)) return "video";
	}
	if (parsed.some((c) => c.format === "bible") || /(^|\/)bible\//.test(p)) return "bible";
	if (type.includes("obsilearn") || parsed.some((c) => c.link.startsWith("obsilearn:"))) return "course";
	if (parsed.some((c) => c.link.startsWith("obsitube://movie"))) return "film";
	if (fm["readest-hash"] || parsed.some((c) => c.format === "readest" || c.format === "readest-old") || /(^|\/)(readest|books?)\//.test(p)) return "book";
	if (type.includes("podcast") || /podcast/.test(p)) return "podcast";
	if (/youtube\.com|youtu\.be|vimeo\.com/.test(url) || parsed.some((c) => /youtube\.com|youtu\.be|^obsitube:\/\/watch/.test(c.link))) return "video";
	if (url || parsed.some((c) => c.format === "obsiread")) return "article";
	return "note";
}

export const COLORS = ["yellow", "red", "green", "blue", "purple", "orange", "pink"];

/** Where a clip sits: one note can hold many clips, and one clip can sit in more than one note. */
export interface Place {
	path: string;
	line: number;
	endLine: number;
	blockId: string;
	format: ClipFormat;
	where: string;
	link: string;
	color: string;
	note: string;
	/** The context an Obsi app wrote for it with AI, links included. "" when it has none. */
	context?: string;
	tags: string[];
	writtenOver: boolean;
}

export type UseHow = "embed" | "link" | "quote";
export interface Use {
	path: string;
	how: UseHow;
	/** When this use was first seen, in ms. */
	since: number;
}

/** What a film or show note says about it (ObsiTube, Reel). */
export interface FilmMeta {
	year?: number;
	season?: number;
	episode?: number;
	rating?: number;
	imdb?: string;
}

/** A person, place, work, organisation or idea an analysis links to. `path` is its note. */
export interface Entity {
	path: string;
	name: string;
	kind: EntityKind;
}

/** What an Obsi app's analysis says about one clip. */
export interface ClipAnalysis {
	/** What AI makes of the clip. "" when the analysis has none for it. */
	take: string;
	/** Who and what the take links to. */
	about: Entity[];
	/** The analysis note and its map. */
	note: string;
	map: string;
}

export interface Clip {
	id: string;
	text: string;
	norm: string;
	places: Place[];
	kind: Kind;
	/** The title of the note it came from. */
	source: string;
	author: string;
	url: string;
	/** When it was clipped, in ms. */
	clipped: number;
	/** Tags from the clip, its note, and tags added in this plugin. */
	tags: string[];
	words: string[];
	uses: Use[];
	/** From the film's note, for films and shows. */
	film?: FilmMeta;
	/** From an analysis of its source, when there is one. */
	analysis?: ClipAnalysis;
}

/** What the plugin remembers about a clip. Short keys: this sits in data.json for every clip. */
export interface ClipState {
	star?: 1;
	arch?: 1;
	/** Tags added in this plugin. */
	tags?: string[];
	/** Note path to when the use was first seen (ms). */
	uses?: Record<string, number>;
	/** Last time it was put into a note from this plugin (ms). */
	put?: number;
	/** The for/ keys (lower case) Gather put it in for with no link back, so it no longer waits for those notes. */
	done?: string[];
}

/** A clip state flag you can set on many clips at once from the library: starred or archived. */
export type StateFlag = "star" | "arch";

/**
 * Sets or clears one flag on some clips. Only the clips whose flag really changes are touched; their ids come back,
 * so a notice can count them and Undo can put exactly those back.
 */
export function setFlag(get: (id: string) => ClipState, set: (id: string, next: ClipState) => void, ids: Iterable<string>, flag: StateFlag, on: boolean): string[] {
	const changed: string[] = [];
	for (const id of ids) {
		const st = { ...get(id) };
		if (!!st[flag] === on) continue;
		if (on) st[flag] = 1;
		else delete st[flag];
		set(id, st);
		changed.push(id);
	}
	return changed;
}

/** "fit" is only for the side bar: the clips that fit the open note first. */
export type SortKey = "fit" | "relevance" | "clipped" | "used" | "lastUsed" | "source" | "length" | "color" | "shuffle";
export const SORTS: { id: SortKey; name: string; desc: string }[] = [
	{ id: "relevance", name: "Best match", desc: "Closest to your search" },
	{ id: "clipped", name: "Date clipped", desc: "Newest first" },
	{ id: "used", name: "Times used", desc: "Most used first" },
	{ id: "lastUsed", name: "Last used", desc: "Most recent first" },
	{ id: "source", name: "Source", desc: "A to Z" },
	{ id: "length", name: "Length", desc: "Shortest first" },
	{ id: "color", name: "Colour", desc: "In marker order" },
	{ id: "shuffle", name: "Shuffle", desc: "A new mix each time" },
];

export type GroupKey = "none" | "source" | "kind" | "tag" | "about" | "month" | "color" | "use";
export const GROUPS: { id: GroupKey; name: string }[] = [
	{ id: "none", name: "No groups" },
	{ id: "source", name: "Source" },
	{ id: "kind", name: "Type" },
	{ id: "tag", name: "Tag" },
	{ id: "about", name: "Person or idea" },
	{ id: "month", name: "Month clipped" },
	{ id: "color", name: "Colour" },
	{ id: "use", name: "Used or not" },
];

export type UseFilter = "any" | "unused" | "used" | "often";
export type SavedFilter = "any" | "starred" | "archived";
export type NoteFilter = "any" | "yes" | "no";
export type SinceFilter = "any" | "7" | "30" | "90" | "365";

export interface Query {
	text: string;
	sort: SortKey;
	reverse: boolean;
	group: GroupKey;
	kinds: Kind[];
	colors: string[];
	use: UseFilter;
	saved: SavedFilter;
	noted: NoteFilter;
	since: SinceFilter;
	tags: string[];
	/** Source note paths. */
	sources: string[];
	/** Notes of people, places and ideas (all must match). */
	about: string[];
	/** Changes on each Shuffle. */
	seed: number;
}

export const EMPTY_QUERY: Query = {
	text: "",
	sort: "clipped",
	reverse: false,
	group: "none",
	kinds: [],
	colors: [],
	use: "any",
	saved: "any",
	noted: "any",
	since: "any",
	tags: [],
	sources: [],
	about: [],
	seed: 1,
};

/** What a query needs that is not in the clips: today's clips to bring back. */
export interface QueryCtx {
	today?: () => Set<string>;
	/** The colour a search word names: your word for it ("idea"), its name or its job. */
	colourOf?: (word: string) => string | null;
	/** "Yellow · Idea": a colour with your word for it. */
	colourName?: (id: string) => string;
}
/** Set by the plugin once; tests pass their own. */
export const queryCtx: QueryCtx = {};

/** Every filter off. Search, sort and groups stay. */
export function clearFilters(): Partial<Query> {
	return { kinds: [], colors: [], use: "any", saved: "any", noted: "any", since: "any", tags: [], sources: [], about: [] };
}

/** How many filters are on, not counting search, sort and groups. */
export function filterCount(q: Query): number {
	return (
		(q.kinds.length ? 1 : 0) +
		(q.colors.length ? 1 : 0) +
		(q.use !== "any" ? 1 : 0) +
		(q.saved !== "any" ? 1 : 0) +
		(q.noted !== "any" ? 1 : 0) +
		(q.since !== "any" ? 1 : 0) +
		(q.tags.length ? 1 : 0) +
		(q.sources.length ? 1 : 0) +
		(q.about?.length ? 1 : 0)
	);
}

export function lastUsed(c: Clip): number {
	return c.uses.reduce((m, u) => Math.max(m, u.since), 0);
}

/**
 * Search words may hold filters: #tag, is:unused, is:used, is:starred, is:archived, is:noted, is:today, is:analysed,
 * color:red (or your word for a colour, color:idea), type:book, about:lovelace (a person or idea an analysis links the clip to; - or _ for a space),
 * from:breach (a word of the source's name), since:7 (clipped in the last 7 days; 7d, 2w, 3m and 1y work too).
 */
export function splitSearch(text: string): { words: string; tags: string[]; is: string[]; colors: string[]; kinds: string[]; about: string[]; from: string[]; since: number } {
	const tags: string[] = [];
	const is: string[] = [];
	const colors: string[] = [];
	const kinds: string[] = [];
	const about: string[] = [];
	const from: string[] = [];
	let since = 0;
	const words: string[] = [];
	for (const t of text.split(/\s+/).filter(Boolean)) {
		const low = t.toLowerCase();
		if (/^#[\p{L}\p{N}_/-]+$/u.test(t)) tags.push(low.slice(1));
		else if (low.startsWith("is:") && low.length > 3) is.push(low.slice(3));
		else if ((low.startsWith("color:") || low.startsWith("colour:")) && low.includes(":", 0)) colors.push(low.split(":")[1]);
		else if (low.startsWith("type:") && low.length > 5) kinds.push(low.slice(5));
		else if (low.startsWith("about:") && low.length > 6) about.push(low.slice(6).replace(/[-_]+/g, " "));
		else if (low.startsWith("from:") && low.length > 5) from.push(low.slice(5).replace(/[-_]+/g, " "));
		else if (/^since:\d+[dwmy]?$/.test(low)) {
			const n = parseInt(low.slice(6), 10);
			since = n * ({ w: 7, m: 30, y: 365 } as Record<string, number>)[low.slice(-1)] || n;
		}
		else words.push(t);
	}
	return { words: words.join(" "), tags, is, colors, kinds, about, from, since };
}

/** True when one of the clip's people or ideas has a name (or a word of it) that starts with `word`. */
function aboutMatches(c: Clip, word: string): boolean {
	const w = word.trim();
	return !!c.analysis?.about.some((e) => {
		const n = e.name.toLowerCase();
		return n.startsWith(w) || n.split(/\s+/).some((x) => x.startsWith(w));
	});
}

/** Only the filters typed in the search (#tag, is:unused), without its words. */
export function searchFilters(text: string): string {
	return text
		.split(/\s+/)
		.filter((t) => t && !splitSearch(t).words)
		.join(" ");
}

export interface Hit {
	clip: Clip;
	score: number;
	ranges: Range[];
}

/** The clip's searchable text: the clip itself first (its ranges are used to mark matches), then the rest. */
export function haystack(c: Clip): string {
	return [
		c.text,
		c.places[0]?.note ?? "",
		c.places[0]?.context ?? "",
		c.source,
		c.author,
		c.tags.map((t) => "#" + t).join(" "),
		c.places[0]?.where ?? "",
		c.film?.year ? String(c.film.year) : "",
		c.analysis ? c.analysis.about.map((e) => e.name).join(" ") + "\n" + c.analysis.take : "",
		// Your word for its colour, so "idea" finds the clips you marked Idea.
		c.places[0]?.color ? (queryCtx.colourName?.(c.places[0].color) ?? "") : "",
	].join("\n");
}

function matchesStateFilters(c: Clip, s: ClipState | undefined, q: Query, is: string[], now: number): boolean {
	const archived = !!s?.arch;
	const wantArchived = q.saved === "archived" || is.includes("archived");
	if (archived !== wantArchived) return false;
	if ((q.saved === "starred" || is.includes("starred")) && !s?.star) return false;
	const used = c.uses.length;
	if ((q.use === "unused" || is.includes("unused")) && used > 0) return false;
	if ((q.use === "used" || is.includes("used")) && used === 0) return false;
	if (q.use === "often" && used < 3) return false;
	const hasNote = c.places.some((p) => p.note.trim() !== "");
	if ((q.noted === "yes" || is.includes("noted")) && !hasNote) return false;
	if (q.noted === "no" && hasNote) return false;
	if (q.since !== "any" && c.clipped < now - Number(q.since) * 86400000) return false;
	if (is.includes("analysed") && !c.analysis?.take) return false;
	return true;
}

/** Applies search, filters and sort. Archived clips show only when asked for. */
export function runQuery(clips: Clip[], state: Record<string, ClipState>, q: Query, now = Date.now(), ctx: QueryCtx = queryCtx): Hit[] {
	const s = splitSearch(q.text);
	const kinds = new Set<string>([...q.kinds, ...s.kinds]);
	const colors = new Set<string>([...q.colors, ...s.colors.map((w) => ctx.colourOf?.(w) ?? w)]);
	const tags = [...q.tags, ...s.tags].map((t) => t.toLowerCase());
	const sources = new Set(q.sources);
	const about = q.about ?? [];
	const today = s.is.includes("today") ? (ctx.today?.() ?? new Set<string>()) : null;
	const out: Hit[] = [];
	for (const c of clips) {
		if (!matchesStateFilters(c, state[c.id], q, s.is, now)) continue;
		if (today && !today.has(c.id)) continue;
		if (about.length && !about.every((p) => c.analysis?.about.some((e) => e.path === p))) continue;
		if (s.about.length && !s.about.every((w) => aboutMatches(c, w))) continue;
		if (s.from.length && !s.from.every((w) => c.source.toLowerCase().includes(w) || c.author.toLowerCase().includes(w))) continue;
		if (s.since && c.clipped < now - s.since * 86400000) continue;
		if (kinds.size && !kinds.has(c.kind)) continue;
		if (colors.size && !c.places.some((p) => colors.has(p.color))) continue;
		if (tags.length) {
			const mine = c.tags.map((t) => t.toLowerCase());
			if (!tags.every((t) => mine.some((m) => m === t || m.startsWith(t + "/")))) continue;
		}
		if (sources.size && !c.places.some((p) => sources.has(p.path))) continue;
		if (s.words) {
			const m = fuzzyMatch(s.words, haystack(c));
			if (!m) continue;
			// Only ranges inside the clip text are kept, for marking it.
			out.push({ clip: c, score: m.score, ranges: m.ranges.filter((r) => r[1] <= c.text.length) });
		} else out.push({ clip: c, score: 0, ranges: [] });
	}
	sortHits(out, q, state, !!s.words);
	return out;
}

const colorRank = (c: Clip) => {
	const i = COLORS.indexOf(c.places[0]?.color ?? "");
	return i < 0 ? 99 : i;
};

export function sortHits(hits: Hit[], q: Query, _state: Record<string, ClipState>, searching: boolean): void {
	const sort = q.sort === "relevance" && !searching ? "clipped" : q.sort;
	const byDate = (a: Hit, b: Hit) => b.clip.clipped - a.clip.clipped || a.clip.text.localeCompare(b.clip.text);
	let cmp: (a: Hit, b: Hit) => number;
	switch (sort) {
		case "relevance":
			cmp = (a, b) => b.score - a.score || byDate(a, b);
			break;
		case "used":
			cmp = (a, b) => b.clip.uses.length - a.clip.uses.length || lastUsed(b.clip) - lastUsed(a.clip) || byDate(a, b);
			break;
		case "lastUsed":
			cmp = (a, b) => lastUsed(b.clip) - lastUsed(a.clip) || byDate(a, b);
			break;
		case "source":
			cmp = (a, b) => a.clip.source.localeCompare(b.clip.source) || (a.clip.places[0]?.line ?? 0) - (b.clip.places[0]?.line ?? 0);
			break;
		case "length":
			cmp = (a, b) => a.clip.text.length - b.clip.text.length || byDate(a, b);
			break;
		case "color":
			cmp = (a, b) => colorRank(a.clip) - colorRank(b.clip) || byDate(a, b);
			break;
		case "shuffle": {
			const key = (h: Hit) => hashId(q.seed + h.clip.id);
			cmp = (a, b) => key(a).localeCompare(key(b));
			break;
		}
		default:
			cmp = byDate;
	}
	hits.sort(cmp);
	if (q.reverse) hits.reverse();
}

export interface Group {
	key: string;
	label: string;
	hits: Hit[];
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Groups hits, keeping the sort order inside each group. A clip with three tags shows under each tag. */
export function groupHits(hits: Hit[], by: GroupKey, kindName: (k: Kind) => string): Group[] {
	if (by === "none") return [{ key: "", label: "", hits }];
	const map = new Map<string, Group>();
	const add = (key: string, label: string, h: Hit) => {
		let g = map.get(key);
		if (!g) map.set(key, (g = { key, label, hits: [] }));
		g.hits.push(h);
	};
	for (const h of hits) {
		const c = h.clip;
		switch (by) {
			case "source":
				add(c.places[0]?.path ?? "", c.source, h);
				break;
			case "kind":
				add(c.kind, kindName(c.kind), h);
				break;
			case "tag":
				if (!c.tags.length) add("~", "No tags", h);
				for (const t of c.tags) add(t.toLowerCase(), "#" + t, h);
				break;
			case "about":
				if (!c.analysis?.about.length) add("~", "No analysis", h);
				for (const e of c.analysis?.about ?? []) add(e.path, e.name, h);
				break;
			case "month": {
				const d = new Date(c.clipped);
				const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
				add(k, `${MONTHS[d.getMonth()]} ${d.getFullYear()}`, h);
				break;
			}
			case "color": {
				const col = c.places[0]?.color || "";
				add(col || "~", col ? (queryCtx.colourName?.(col) ?? col[0].toUpperCase() + col.slice(1)) : "No colour", h);
				break;
			}
			case "use":
				if (c.uses.length) add("used", "Used", h);
				else add("unused", "Not used yet", h);
				break;
		}
	}
	const groups = [...map.values()];
	if (by === "month") groups.sort((a, b) => b.key.localeCompare(a.key));
	else if (by === "tag" || by === "about") groups.sort((a, b) => (a.key === "~" ? 1 : b.key === "~" ? -1 : b.hits.length - a.hits.length || a.label.localeCompare(b.label)));
	else if (by === "color") groups.sort((a, b) => (COLORS.indexOf(a.key) + 99) % 99 - (COLORS.indexOf(b.key) + 99) % 99);
	else if (by === "use") groups.sort((a) => (a.key === "unused" ? -1 : 1));
	else groups.sort((a, b) => a.label.localeCompare(b.label));
	return groups;
}

/** Letters and numbers only, with one space between words: "2026-12-22_what-i-learned" and "Breach (2007)" compare. */
function plainName(s: string): string {
	return s
		.toLowerCase()
		.replace(/\((?:19|20)\d\d\)/g, " ")
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim();
}

/**
 * The books, films and videos a note is about: their name is in the note's name, or the note links to them.
 * `names`: the note's name and headings. `links`: what its links point to. A name of one word must be a link or
 * in the note's own name (the first of `names`), so a heading "Links" does not find a clip note "Links".
 */
export function sourcesFor(names: string[], links: string[], sources: { path: string; title: string; count: number }[], max = 3): { path: string; title: string; count: number }[] {
	const said = names.map((n) => ` ${plainName(n)} `);
	const linked = new Set(links.map((l) => plainName(l.split("#")[0].split("/").pop()?.replace(/\.md$/, "") ?? "")));
	return sources
		.map((s) => {
			const t = plainName(s.title);
			if (t.length < 4) return { s, n: 0 };
			if (linked.has(t)) return { s, n: 1000 + t.length };
			return { s, n: (t.includes(" ") ? said : said.slice(0, 1)).some((x) => x.includes(` ${t} `)) ? t.length : 0 };
		})
		.filter((x) => x.n > 0)
		.sort((a, b) => b.n - a.n || b.s.count - a.s.count)
		.slice(0, max)
		.map((x) => x.s);
}
