// The analyses Obsi apps wrote with AI, joined to the clips they talk about: each clip's take, and the people,
// places and ideas it links to. Reads only notes whose type is analysis, and only when they change.
import { Events, TFile, type App } from "obsidian";
import { isEntityKind, kindOfFolder, parseAnalysis, type EntityKind } from "./analysis";
import type { Clip, Entity } from "./model";

export interface AnalysisInfo {
	/** The analysis note. */
	path: string;
	/** Its map note, "" when it has none. */
	map: string;
	/** The item note it is about. */
	item: string;
	summary: string;
	/** Block id (lowercase, "hl-…") to what AI makes of that highlight and who it links to. */
	takes: Map<string, { take: string; about: Entity[] }>;
	/** Everyone and everything it names, in its own order. */
	entities: Entity[];
}

export interface RelatedClip {
	clip: Clip;
	score: number;
	/** The people and ideas, or tags, it shares. */
	why: string[];
}

const sleep = () => new Promise<void>((r) => window.setTimeout(r, 0));

export class AnalysisIndex extends Events {
	private byFile = new Map<string, AnalysisInfo>();
	private byItem = new Map<string, AnalysisInfo>();
	/** Entity note path to the clips linked to it. */
	private clipsOf = new Map<string, Clip[]>();
	private entities = new Map<string, Entity>();
	private pending = new Set<string>();
	private timer = 0;
	private stopped = false;
	ready = false;
	/**
	 * What the app's knowledge record (its JSON) makes of a highlight in an item note, when there is one. It is
	 * preferred over the analysis note's take: the same analysis, read from data instead of Markdown.
	 */
	fromRecord: (item: string, block: string) => { take: string; about: Entity[] } | null = () => null;

	constructor(
		private app: App,
		private clips: () => Clip[],
	) {
		super();
	}

	private isAnalysis(f: TFile): boolean {
		const type = this.app.metadataCache.getFileCache(f)?.frontmatter?.type as unknown;
		return typeof type === "string" && type.trim().toLowerCase() === "analysis";
	}

	/** Reads every analysis note once. Few notes, and found from Obsidian's own index, so this is quick. */
	async build(): Promise<void> {
		const files = this.app.vault.getMarkdownFiles();
		const next = new Map<string, AnalysisInfo>();
		let n = 0;
		for (const f of files) {
			if (this.stopped) return;
			if (!this.isAnalysis(f)) continue;
			const info = await this.read(f);
			if (info) next.set(f.path, info);
			if (++n % 20 === 0) await sleep();
		}
		this.byFile = next;
		this.index();
		this.ready = true;
		this.trigger("change");
	}

	stop(): void {
		this.stopped = true;
		window.clearTimeout(this.timer);
	}

	private async read(f: TFile): Promise<AnalysisInfo | null> {
		let body: string;
		try {
			body = await this.app.vault.cachedRead(f);
		} catch {
			return null;
		}
		const a = parseAnalysis(body);
		const resolve = (target: string) => (target ? (this.app.metadataCache.getFirstLinkpathDest(target, f.path)?.path ?? "") : "");
		const kinds = new Map(a.entities.map((e) => [e.target.toLowerCase(), e.kind]));
		const entity = (target: string, fallback?: EntityKind): Entity | null => {
			const path = resolve(target);
			if (!path) return null;
			const file = this.app.vault.getFileByPath(path);
			const type = file ? (this.app.metadataCache.getFileCache(file)?.frontmatter?.type as unknown) : undefined;
			const kind = isEntityKind(type) ? type : (kinds.get(target.toLowerCase()) ?? kindOfFolder(path) ?? fallback);
			if (!kind) return null;
			return { path, name: file?.basename ?? target, kind };
		};
		const item = resolve(a.item) || resolve(a.takes[0]?.note ?? "");
		if (!item) return null;
		const takes = new Map<string, { take: string; about: Entity[] }>();
		for (const t of a.takes) {
			const about: Entity[] = [];
			for (const l of t.links) {
				const e = entity(l);
				if (e && !about.some((x) => x.path === e.path)) about.push(e);
			}
			takes.set(t.block, { take: t.take, about });
		}
		const entities: Entity[] = [];
		for (const e of a.entities) {
			const got = entity(e.target, e.kind);
			if (got && !entities.some((x) => x.path === got.path)) entities.push(got);
		}
		return { path: f.path, map: resolve(a.map), item, summary: a.summary, takes, entities };
	}

	/** The newest analysis per item, and every entity. */
	private index(): void {
		const byItem = new Map<string, AnalysisInfo>();
		const entities = new Map<string, Entity>();
		for (const info of this.byFile.values()) {
			const was = byItem.get(info.item);
			// Two analyses of one item: the one with more takes wins (a thorough run over a quick one).
			if (!was || info.takes.size > was.takes.size) byItem.set(info.item, info);
			for (const e of info.entities) if (!entities.has(e.path)) entities.set(e.path, e);
			for (const t of info.takes.values()) for (const e of t.about) if (!entities.has(e.path)) entities.set(e.path, e);
		}
		this.byItem = byItem;
		this.entities = entities;
	}

	/** Puts each clip's analysis on it. Called after every read of the clips, before anything is drawn. */
	join(clips: Clip[]): void {
		const clipsOf = new Map<string, Clip[]>();
		for (const c of clips) {
			c.analysis = undefined;
			for (const p of c.places) {
				if (!p.blockId) continue;
				const info = this.byItem.get(p.path);
				const md = info?.takes.get(p.blockId.toLowerCase());
				const json = this.fromRecord(p.path, p.blockId);
				if (!md && !json) continue;
				// The record's take wins; people either one names count.
				const about = [...(json?.about ?? [])];
				for (const e of md?.about ?? []) if (!about.some((x) => x.path === e.path)) about.push(e);
				for (const e of json?.about ?? []) if (!this.entities.has(e.path)) this.entities.set(e.path, e);
				c.analysis = { take: json?.take || md?.take || "", about, note: info?.path ?? "", map: info?.map ?? "" };
				for (const e of about) {
					let list = clipsOf.get(e.path);
					if (!list) clipsOf.set(e.path, (list = []));
					list.push(c);
				}
				break;
			}
		}
		this.clipsOf = clipsOf;
	}

	/** The analysis of an item note, or of the analysis or map note itself. */
	forNote(path: string): AnalysisInfo | undefined {
		const own = this.byItem.get(path);
		if (own) return own;
		const a = this.byFile.get(path);
		if (a) return this.byItem.get(a.item) ?? a;
		for (const info of this.byFile.values()) if (info.map === path) return this.byItem.get(info.item) ?? info;
		return undefined;
	}

	/** The person, place or idea whose note this is, when an analysis links to it. */
	entity(path: string): Entity | undefined {
		return this.entities.get(path);
	}

	/** The clips linked to a person, place or idea. */
	clipsAbout(path: string): Clip[] {
		return this.clipsOf.get(path) ?? [];
	}

	/** How many clips link to it: how much of your reading it ties together. */
	hub(path: string): number {
		return this.clipsOf.get(path)?.length ?? 0;
	}

	/** Every person, place and idea with clips, most clips first. */
	allEntities(): (Entity & { count: number })[] {
		const out: (Entity & { count: number })[] = [];
		for (const [path, list] of this.clipsOf) {
			const e = this.entities.get(path);
			if (e) out.push({ ...e, count: list.length });
		}
		return out.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
	}

	/**
	 * Clips that share people and ideas with this one, best first. A person in few clips says more than one in
	 * many. A clip from another source counts more: it ties two things you read together. Without an analysis,
	 * shared tags count, at less weight.
	 */
	related(c: Clip, limit = 20): RelatedClip[] {
		const score = new Map<Clip, { s: number; why: string[] }>();
		const add = (o: Clip, w: number, why: string) => {
			if (o === c) return;
			const x = score.get(o) ?? { s: 0, why: [] };
			x.s += w;
			if (!x.why.includes(why)) x.why.push(why);
			score.set(o, x);
		};
		for (const e of c.analysis?.about ?? []) {
			const list = this.clipsOf.get(e.path) ?? [];
			const w = 1 / Math.log2(2 + list.length);
			for (const o of list) add(o, w, e.name);
		}
		if (c.tags.length) {
			const mine = new Set(c.tags.map((t) => t.toLowerCase()));
			const df = new Map<string, number>();
			const pool = this.clips();
			for (const o of pool) for (const t of o.tags) if (mine.has(t.toLowerCase())) df.set(t.toLowerCase(), (df.get(t.toLowerCase()) ?? 0) + 1);
			for (const o of pool) for (const t of o.tags) {
				const k = t.toLowerCase();
				// A tag on most clips says nothing.
				if (mine.has(k) && (df.get(k) ?? 0) < pool.length / 4) add(o, 0.4 / Math.log2(2 + (df.get(k) ?? 0)), "#" + t);
			}
		}
		const here = c.places[0]?.path;
		const out: RelatedClip[] = [];
		for (const [o, x] of score) {
			let s = x.s;
			if (o.places[0]?.path !== here) s *= 1.4;
			if (o.kind !== c.kind) s *= 1.2;
			out.push({ clip: o, score: s, why: x.why.slice(0, 3) });
		}
		return out.sort((a, b) => b.score - a.score).slice(0, limit);
	}

	// -----------------------------------------------------------------------
	// Keeping up with changes
	// -----------------------------------------------------------------------

	/** A note changed (or Obsidian read its details): read it again when it is an analysis, or was one. */
	noteChanged(f: TFile): void {
		if (!this.ready || this.stopped) return;
		if (!this.byFile.has(f.path) && !this.isAnalysis(f)) return;
		this.pending.add(f.path);
		this.flushSoon();
	}

	noteGone(path: string): void {
		if (!this.byFile.delete(path)) return;
		this.index();
		this.trigger("change");
	}

	private flushSoon(): void {
		window.clearTimeout(this.timer);
		this.timer = window.setTimeout(() => void this.flush(), 1200);
	}

	private async flush(): Promise<void> {
		const paths = [...this.pending];
		this.pending.clear();
		for (const path of paths) {
			if (this.stopped) return;
			const f = this.app.vault.getFileByPath(path);
			const info = f && this.isAnalysis(f) ? await this.read(f) : null;
			if (info) this.byFile.set(path, info);
			else this.byFile.delete(path);
		}
		this.index();
		this.trigger("change");
	}
}
