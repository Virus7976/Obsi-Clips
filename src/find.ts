// Find and cite: one search over everything you saved. Clips is the hub; other plugins answer with their own
// things (Reel's film quotes, Spaced Writing's topics) through a tiny provider API, so each plugin keeps its own
// index and its own way to cite, and works alone when the others are missing.
//
// The API, the same in every plugin that answers (keep the shapes in step):
//
//   When the picker opens, Clips triggers the workspace event "obsi:providers" with one argument, register.
//   A plugin that can be searched listens with registerEvent(app.workspace.on("obsi:providers", (register) =>
//   register(provider))), so a plugin that is turned off stops answering by itself. provider.items(ctx) is called
//   once per opening, never before, and builds its items from the plugin's own caches.
//
// Ranking: how well the words match first, then how close the item is to the note you write, then the newest.
// No Obsidian parts, so it can be tested on its own.
import type { Editor } from "obsidian";
import { splitSearch } from "./model";
import { fuzzyMatch, type Range } from "./text";

export const FIND_EVENT = "obsi:providers";

/** The key held with Enter. Each plugin keeps its own meaning for each. */
export type FindMode = "enter" | "shift" | "alt" | "mod";

/** The note you write in, as plain data. */
export interface FindContext {
	/** Its path, "" when no note is open. */
	path: string;
	/** The paths of the notes it links to. */
	links: string[];
	/** Its tags, without "#". */
	tags: string[];
}

export interface FindItem {
	/** Unique across plugins: "reel:Films/Heat.md#hl-ab12". */
	id: string;
	/** A Lucide icon name: the only sign of what it is in the list. */
	icon: string;
	/** What it is, in a word or two, for screen readers and the icon's tooltip: "Film quote", "Topic". */
	kind: string;
	/** The words shown and searched first: the quote, the topic's name. */
	title: string;
	/** More words to search: your note, its context. Not shown. */
	text?: string;
	/** Where it is from, shown under it. */
	source: string;
	/** When it was saved or last changed, in ms. */
	date?: number;
	tags?: string[];
	/** The vault notes it lives in or is about, its own note first. A note that links to one is close to it. */
	paths?: string[];
	/** A highlight colour: "yellow". */
	color?: string;
	/** "path#block" of the highlight it is, so the same highlight from two plugins shows once. */
	key?: string;
	/** It is in the note you write already. */
	here?: boolean;
	/** You saved it for the note you write. */
	forHere?: boolean;
	/** Gather's heading for it when grouped by source. Default: source. */
	group?: string;
	/** Puts it in at the cursor, or does what the held key means for it. */
	cite(editor: Editor, mode: FindMode): void | Promise<void>;
	/** The block Gather puts in an outline. `level` is the outline's heading level. No block: not in Gather. */
	block?(fromPath: string, level: number): string | Promise<string>;
}

export interface FindProvider {
	/** The API version: 1. */
	v: number;
	/** The plugin's id. */
	id: string;
	/** The plugin's name. */
	name: string;
	/** What each key does, for the row you are on: { enter: "cite", shift: "cite inline" }. */
	keys: Partial<Record<FindMode, string>>;
	items(ctx: FindContext): FindItem[] | Promise<FindItem[]>;
}

export function isProvider(p: unknown): p is FindProvider {
	const o = p as Partial<FindProvider> | null;
	return !!o && typeof o === "object" && typeof o.id === "string" && typeof o.items === "function" && (o.v ?? 1) === 1;
}

/** One row of the list. `provider` is the plugin that gave it ("clips" for a clip). */
export interface Row {
	item: FindItem;
	provider: string;
	score: number;
	/** Matched ranges inside item.title. */
	ranges: Range[];
	rel: number;
}

/** What Clips knows about the note you write, for ranking. */
export interface NoteCtx {
	path: string;
	links: Set<string>;
	tags: Set<string>;
	/** Clips' own fit by words (item id → place in its list), and how long that list is. */
	fit: Map<string, number>;
	fitCount: number;
	/** The tag that saves a highlight for this note, lower case: "for/my-essay". An item with it is saved for it. */
	forKey?: string;
}

export const REL = { forHere: 1000, home: 60, linked: 25, tag: 15, fit: 40, here: -500 };

/**
 * How close an item is to the note you write. Saved for this note beats everything; then the note links to the
 * item's own note (its book, film or topic), then to people, ideas or notes it is about, then shared tags, then
 * Clips' fit by words. One already in the note goes to the bottom: you cited it.
 */
export function relevance(it: FindItem, ctx: NoteCtx): number {
	let r = 0;
	const all = (it.tags ?? []).map((t) => t.toLowerCase().replace(/^#/, ""));
	// The Obsi apps write #for/Note-name on any highlight you save for a note, a film quote too.
	if (it.forHere || (!!ctx.forKey && all.includes(ctx.forKey))) r += REL.forHere;
	const paths = it.paths ?? [];
	if (paths[0] && ctx.links.has(paths[0])) r += REL.home;
	r += Math.min(3, paths.slice(1).filter((p) => ctx.links.has(p)).length) * REL.linked;
	const tags = all.filter((t) => !t.startsWith("for/"));
	r += Math.min(3, new Set(tags.filter((t) => ctx.tags.has(t))).size) * REL.tag;
	const at = ctx.fit.get(it.id);
	if (at !== undefined && ctx.fitCount > 0) r += Math.round(REL.fit * (1 - at / ctx.fitCount));
	if (it.here) r += REL.here;
	return r;
}

/** The words and filters typed, split once per keystroke. */
export type Search = ReturnType<typeof splitSearch>;

/**
 * How well an item from another plugin matches, with the filters it can answer: #tag, from:, since:, color: and
 * type: (a word of its kind, like type:quote or type:topic). Filters only clips have (is:, about:) leave it out.
 * `colourOf` turns your word for a colour into its id.
 */
export function matchItem(it: FindItem, s: Search, now = Date.now(), colourOf: (w: string) => string = (w) => w): { score: number; ranges: Range[] } | null {
	if (s.is.length || s.about.length) return null;
	if (s.kinds.length && !s.kinds.every((k) => it.kind.toLowerCase().includes(k))) return null;
	if (s.since && (!it.date || it.date < now - s.since * 86400000)) return null;
	if (s.from.length && !s.from.every((w) => it.source.toLowerCase().includes(w))) return null;
	if (s.colors.length && !s.colors.some((w) => !!it.color && colourOf(w) === it.color)) return null;
	if (s.tags.length) {
		const mine = (it.tags ?? []).map((t) => t.toLowerCase().replace(/^#/, ""));
		if (!s.tags.every((t) => mine.some((m) => m === t || m.startsWith(t + "/")))) return null;
	}
	if (!s.words) return { score: 0, ranges: [] };
	const hay = [it.title, it.text ?? "", it.source, (it.tags ?? []).map((t) => "#" + t).join(" ")].join("\n");
	const m = fuzzyMatch(s.words, hay);
	if (!m) return null;
	return { score: m.score, ranges: m.ranges.filter((r) => r[1] <= it.title.length) };
}

const keyOf = (k: string) => k.replace(/#\^?/, "#").toLowerCase();

/**
 * One row per highlight. The same highlight can come from Clips and from the plugin made for it (a film quote is
 * a clip and a Reel quote): the other plugin's row stays, as it cites it its own way, and it keeps the clip's
 * closeness (saved for this note, fit by words) when that is higher.
 */
export function mergeRows(rows: Row[]): Row[] {
	const byKey = new Map<string, Row>();
	// Where each key's row is in `out`: found at once, not looked for on every keystroke.
	const at = new Map<string, number>();
	const out: Row[] = [];
	for (const r of rows) {
		const k = r.item.key ? keyOf(r.item.key) : "";
		if (!k) {
			out.push(r);
			continue;
		}
		const was = byKey.get(k);
		if (!was) {
			byKey.set(k, r);
			at.set(k, out.length);
			out.push(r);
			continue;
		}
		const keep = was.provider === "clips" && r.provider !== "clips" ? r : was;
		const drop = keep === r ? was : r;
		const merged: Row = { ...keep, score: Math.max(keep.score, drop.score), rel: Math.max(keep.rel, drop.rel) };
		byKey.set(k, merged);
		out[at.get(k) as number] = merged;
	}
	return out;
}

/** Best first: match quality, then closeness to the note, then the newest. With nothing typed, closeness first. */
export function rankRows(rows: Row[], searching: boolean): Row[] {
	const date = (r: Row) => r.item.date ?? 0;
	return rows.sort((a, b) => (searching ? b.score - a.score : 0) || b.rel - a.rel || date(b) - date(a) || a.item.title.localeCompare(b.item.title));
}

/** Asks every plugin that answers for its provider. Clips' own clips are not a provider: Clips reads them itself. */
export function collectProviders(trigger: (name: string, register: (p: unknown) => void) => void): FindProvider[] {
	const list: FindProvider[] = [];
	trigger(FIND_EVENT, (p) => {
		if (isProvider(p) && p.id !== "clips" && !list.some((x) => x.id === p.id)) list.push(p);
	});
	return list;
}

/** How long a plugin has to list its items before Find and cite and Gather go on without it. */
export const PROVIDER_WAIT_MS = 1500;

/** `p`, or a failure after `ms`. The timer is cleared either way. */
function within<T>(p: Promise<T>, ms: number, name: string): Promise<T> {
	let timer: number | undefined;
	const late = new Promise<never>((_, reject) => {
		timer = window.setTimeout(() => reject(new Error(`${name} took longer than ${ms} ms`)), ms);
	});
	return Promise.race([p, late]).finally(() => window.clearTimeout(timer));
}

/** The items of every provider. One that fails or is slow (over `ms`) never stops the others. */
export async function loadItems(providers: FindProvider[], ctx: FindContext, ms = PROVIDER_WAIT_MS): Promise<{ provider: FindProvider; items: FindItem[] }[]> {
	const got = await Promise.allSettled(providers.map(async (p) => ({ provider: p, items: await within(Promise.resolve().then(() => p.items(ctx)), ms, p.name || p.id) })));
	const out: { provider: FindProvider; items: FindItem[] }[] = [];
	for (const g of got) {
		if (g.status === "fulfilled" && Array.isArray(g.value.items)) out.push(g.value);
		else if (g.status === "rejected") console.warn("Clips: a plugin could not list its items for Find and cite", g.reason);
	}
	return out;
}
