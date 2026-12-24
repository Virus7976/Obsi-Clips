// Highlights saved for a note you write. On the phone you mark a highlight "For" one of your notes; the Obsi apps
// write that as a tag on the highlight's line, #for/Note-name, the same way they write its other tags. Here a clip
// can get the same tag from its menu (kept by Clips, as its own tags are). Nothing else is stored: the tag is the
// link, so it syncs with the vault and Obsidian's tag pane lists every note you have highlights waiting for.
// No Obsidian parts, so it can be tested on its own.
import type { Clip } from "./model";

export const FOR_PREFIX = "for/";

/** How Gather groups the clips under headings. */
export type GatherBy = "source" | "about" | "tag" | "color";

/**
 * The grouping Gather opens with: the one you picked last time, unless it is "person or idea" and none of these
 * clips has one. With nothing picked yet: by person or idea when most clips have an analysis, else by source.
 */
export function gatherByFor(last: string, analysed: boolean[]): GatherBy {
	const some = analysed.some(Boolean);
	if ((last === "source" || last === "tag" || last === "color") || (last === "about" && some)) return last;
	return some && analysed.filter(Boolean).length > analysed.length / 2 ? "about" : "source";
}

/**
 * A tag the way Obsidian reads it, the same as the Obsi apps' NoteKit.tagSlug: no #, spaces become "-", only
 * letters, numbers, "_", "-" and "/". "My essay: part 2" is "My-essay-part-2".
 */
export function tagSlug(tag: string): string {
	return tag
		.trim()
		.replace(/^#+/, "")
		.trim()
		.replace(/\s+/g, "-")
		.replace(/[^\p{L}\p{N}_/-]/gu, "")
		.replace(/-{2,}/g, "-")
		.replace(/\/{2,}/g, "/")
		.replace(/^[-/]+|[-/]+$/g, "");
}

/** A note's name from its path: "Writing/My essay.md" is "My essay". */
export function noteName(path: string): string {
	return (path.split("/").pop() ?? path).replace(/\.md$/i, "");
}

/** The tag that saves a highlight for the note at `path`, like "for/My-essay". Empty when its name has no letters. */
export function forTag(path: string): string {
	const slug = tagSlug(noteName(path)).replace(/\//g, "-");
	return slug ? FOR_PREFIX + slug : "";
}

/** True when `tag` saves a highlight for a note. */
export function isForTag(tag: string): boolean {
	return tag.replace(/^#/, "").toLowerCase().startsWith(FOR_PREFIX) && tag.length > FOR_PREFIX.length;
}

/** The notes a clip is saved for, as lower-case tags ("for/my-essay"). Obsidian reads tags whatever their case. */
export function forKeys(tags: string[]): string[] {
	return [...new Set(tags.filter(isForTag).map((t) => t.replace(/^#/, "").toLowerCase()))];
}

/** True when the clip is saved for the note at `path`. */
export function isFor(c: Pick<Clip, "tags">, path: string): boolean {
	const key = forTag(path).toLowerCase();
	return !!key && forKeys(c.tags).includes(key);
}

/** True when the clip is already in the note at `path`: put in (a use), or clipped there. */
function inNote(c: Pick<Clip, "uses" | "places">, path: string): boolean {
	return c.uses.some((u) => u.path === path) || c.places.some((p) => p.path === path);
}

/**
 * The clips saved for the note at `path` that are not in it yet, newest first. Archived ones are left out. Once one
 * is put in, it stops waiting by itself, as Clips sees the use. `done` gives the for/ keys a clip was put in for by
 * Gather with no link back (a plain quote), so Clips sees no use: those stop waiting too.
 */
export function waitingFor<C extends Pick<Clip, "id" | "tags" | "uses" | "places" | "clipped">>(clips: C[], path: string, archived: (id: string) => boolean = () => false, done: (id: string) => string[] | undefined = () => undefined): C[] {
	const key = forTag(path).toLowerCase();
	if (!key) return [];
	return clips.filter((c) => !archived(c.id) && forKeys(c.tags).includes(key) && !inNote(c, path) && !done(c.id)?.includes(key)).sort((a, b) => b.clipped - a.clipped);
}

export interface WritingNote<C> {
	/** The note's path. Empty when no note has this name (it was renamed or not made yet). */
	path: string;
	/** The tag, as it was first written, like "for/My-essay". */
	tag: string;
	/** What to call it: the note's name, or the tag made readable. */
	name: string;
	waiting: C[];
	/** When the newest of them was clipped (ms). */
	newest: number;
}

/**
 * Every note with highlights waiting for it, the one you saved for last first. `notes` are the vault's note paths.
 * Two notes with the same name both get them: Obsidian links would not know which one either. A tag that names no
 * note still shows, with no path, so highlights are never lost when a note is renamed.
 */
export function writingNotes<C extends Pick<Clip, "id" | "tags" | "uses" | "places" | "clipped">>(clips: C[], notes: string[], archived: (id: string) => boolean = () => false, done: (id: string) => string[] | undefined = () => undefined): WritingNote<C>[] {
	const byKey = new Map<string, { tag: string; clips: C[] }>();
	for (const c of clips) {
		if (archived(c.id)) continue;
		for (const t of c.tags) {
			if (!isForTag(t)) continue;
			const key = t.replace(/^#/, "").toLowerCase();
			if (done(c.id)?.includes(key)) continue;
			const g = byKey.get(key) ?? { tag: t.replace(/^#/, ""), clips: [] };
			if (!g.clips.includes(c)) g.clips.push(c);
			byKey.set(key, g);
		}
	}
	if (!byKey.size) return [];
	const paths = new Map<string, string[]>();
	for (const p of notes) {
		const key = forTag(p).toLowerCase();
		if (key && byKey.has(key)) paths.set(key, [...(paths.get(key) ?? []), p]);
	}
	const out: WritingNote<C>[] = [];
	for (const [key, g] of byKey) {
		const found = paths.get(key);
		for (const path of found ?? [""]) {
			const waiting = (path ? g.clips.filter((c) => !inNote(c, path)) : g.clips).sort((a, b) => b.clipped - a.clipped);
			if (!waiting.length) continue;
			out.push({ path, tag: g.tag, name: path ? noteName(path) : g.tag.slice(FOR_PREFIX.length).replace(/-/g, " "), waiting, newest: waiting[0].clipped });
		}
	}
	return out.sort((a, b) => b.newest - a.newest || a.name.localeCompare(b.name));
}

/** `tags` with the clip saved for the note at `path` instead of any note before. Unchanged when it has no letters. */
export function withFor(tags: string[], path: string): string[] {
	const tag = forTag(path);
	if (!tag) return tags;
	return [...tags.filter((t) => !isForTag(t)), tag];
}

/** `tags` with no note to be saved for. */
export function withoutFor(tags: string[]): string[] {
	return tags.filter((t) => !isForTag(t));
}

/** The recent notes you saved for, newest first, with `path` put first. At most `max`. */
export function rememberRecent(recent: string[], path: string, max = 12): string[] {
	return [path, ...recent.filter((p) => p !== path)].slice(0, max);
}

/**
 * A note was renamed: the for/ tags Clips keeps that named it name it again. Obsidian reads tags whatever their
 * case, so any case matches. Null when nothing changed (the name stayed, as in a move to another folder).
 */
export function renameForTags(tags: string[], oldPath: string, newPath: string): string[] | null {
	const was = forTag(oldPath).toLowerCase();
	const now = forTag(newPath);
	if (!was || !now || was === now.toLowerCase()) return null;
	let changed = false;
	const out: string[] = [];
	for (const t of tags) {
		const hit = t.replace(/^#/, "").toLowerCase() === was;
		const next = hit ? now : t;
		changed ||= hit;
		if (!out.some((x) => x.toLowerCase() === next.toLowerCase())) out.push(next);
	}
	return changed ? out : null;
}

/** The same for the lower-case keys of `done`: "for/old-name" becomes "for/new-name". Null when nothing changed. */
export function renameForKeys(keys: string[], oldPath: string, newPath: string): string[] | null {
	const next = renameForTags(keys, oldPath, newPath);
	return next ? [...new Set(next.map((k) => k.toLowerCase()))] : null;
}

/** The recent notes you saved for, with a renamed note at its new path. Null when it was not among them. */
export function renameRecent(recent: string[], oldPath: string, newPath: string): string[] | null {
	if (!recent.includes(oldPath)) return null;
	return [...new Set(recent.map((p) => (p === oldPath ? newPath : p)))];
}

/**
 * True for a note an app made: an Obsi app's note (under Obsi/, or with obsi_id or an obsi type) or a Web Clipper
 * page (a web address as its source or url). Those are read, not written in, so you never save highlights for them.
 * A note of your own with highlights in it is still one you write in.
 */
export function isMadeNote(path: string, fm: Record<string, unknown> | undefined): boolean {
	if (/^Obsi\//i.test(path) || path.endsWith(".excalidraw.md")) return true;
	if (!fm) return false;
	const type = typeof fm.type === "string" ? fm.type.trim().toLowerCase() : "";
	if (fm.obsi_id != null || /^obsi/.test(type)) return true;
	return [fm.source, fm.url].some((v) => typeof v === "string" && /^https?:\/\//i.test(v.trim()));
}
