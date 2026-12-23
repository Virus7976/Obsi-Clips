// Today's clips: a few clips you have not used for a while, brought back once a day. No Obsidian parts.
import type { Clip, ClipState } from "./model";
import { hashId } from "./text";

const DAY = 86400000;

/** "2026-12-23" for a time, in local time: the same picks all day, new ones tomorrow. */
export function dayKey(t = Date.now()): string {
	const d = new Date(t);
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * How much a clip is worth bringing back, from 0 (never) up. An analysis that says what it means, links to people
 * and ideas that come up often (`hub`: how many clips share each one), a star and your own note all count. A clip
 * used or put in within 30 days, archived, or clipped in the last 3 days is not forgotten yet.
 */
export function reviewWeight(c: Clip, st: ClipState | undefined, hub: (path: string) => number, now = Date.now()): number {
	if (st?.arch) return 0;
	const last = Math.max(st?.put ?? 0, ...c.uses.map((u) => u.since));
	if (last && now - last < 30 * DAY) return 0;
	if (now - c.clipped < 3 * DAY) return 0;
	let w = 1;
	if (c.analysis?.take) w += 1;
	// People and ideas that link many clips: a clip about them ties more of your reading together.
	let links = 0;
	for (const e of c.analysis?.about ?? []) links += Math.min(3, Math.log2(1 + hub(e.path)));
	w += Math.min(3, links / 2);
	if (st?.star) w += 1.5;
	if (c.places.some((p) => p.note.trim())) w += 0.5;
	// The longer it has waited, the more it is due, up to a year.
	w *= 1 + Math.min(1, (now - (last || c.clipped)) / (365 * DAY));
	return w;
}

/**
 * `n` clips for the day, picked at random by weight, the same all day. Weighted sampling without repeats
 * (Efraimidis and Spirakis): each clip gets the key u^(1/w) from a hash of the day and its id; the biggest keys win.
 * At most one clip per source, while there are enough sources.
 */
export function dailyPicks(clips: Clip[], state: (id: string) => ClipState | undefined, hub: (path: string) => number, n = 3, now = Date.now()): Clip[] {
	const day = dayKey(now);
	const keyed: { c: Clip; k: number }[] = [];
	for (const c of clips) {
		const w = reviewWeight(c, state(c.id), hub, now);
		if (w <= 0) continue;
		const u = (parseInt(hashId(day + c.id).slice(0, 7), 36) % 1_000_003) / 1_000_003 || 0.5;
		keyed.push({ c, k: Math.log(u) / w });
	}
	keyed.sort((a, b) => b.k - a.k);
	const out: Clip[] = [];
	const from = new Set<string>();
	for (const { c } of keyed) {
		if (out.length >= n) break;
		const src = c.places[0]?.path ?? "";
		if (from.has(src)) continue;
		from.add(src);
		out.push(c);
	}
	// Few sources: fill up from the rest.
	for (const { c } of keyed) {
		if (out.length >= n) break;
		if (!out.includes(c)) out.push(c);
	}
	return out;
}
