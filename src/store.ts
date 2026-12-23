// The clip index: reads clips out of the clip folders and counts where each one is used.
import { Events, TFile, type App, type CachedMetadata } from "obsidian";
import { QuoteMatcher } from "./match";
import { kindOf, type Clip, type ClipState, type FilmMeta, type Kind, type Place, type Use, type UseHow } from "./model";
import { isWrittenOver, parseClips, type ParsedClip } from "./parse";
import type { PluginData } from "./settings";
import { hashId, keywords, legacyNormalize, normalize } from "./text";

export interface Host {
	app: App;
	data: PluginData;
	/** Saves data.json soon (several calls in a row save once). */
	saveSoon(): void;
	/** The plugin's own folder, for the use cache. */
	dir: string;
	/** Called after every read of the clips, before anything is drawn: the analyses join them here. */
	onMerged?: (clips: Clip[]) => void;
}

interface FileClips {
	mtime: number;
	parsed: ParsedClip[];
	writtenOver: boolean;
	meta: { title: string; author: string; url: string; clipped: number; tags: string[]; kind: Kind; film?: FilmMeta };
}

/**
 * What each note held the last time it was read, so a start reads only the notes that changed. Notes with no clips
 * are kept too (as an empty list): in a whole vault most notes have none, and those are the reads it saves.
 * Bump PARSE_VERSION when parse.ts reads a note differently.
 */
interface ReadCache {
	v: number;
	opts: string;
	files: Record<string, [number, number, 0 | 1, ParsedClip[]]>;
}
const PARSE_VERSION = 3;

interface UseCache {
	v: number;
	sig: string;
	files: Record<string, [number, number, string[]]>;
}

const GENERIC_TAGS = new Set(["clippings", "clipping", "clip", "book", "books", "bible", "highlights", "highlight", "readest", "source", "article", "video"]);

const sleep = () => new Promise<void>((r) => window.setTimeout(r, 0));

export class ClipStore extends Events {
	clips: Clip[] = [];
	byId = new Map<string, Clip>();
	/** Clip note path to its clips, in note order. */
	byPath = new Map<string, Clip[]>();
	ready = false;
	scanning = false;

	private files = new Map<string, FileClips>();
	private quoteHits = new Map<string, Set<string>>();
	private sig = "";
	private matcher = new QuoteMatcher([]);
	private pending = new Set<string>();
	private timer = 0;
	private useTimer = 0;
	private scanTimer = 0;
	private generation = 0;
	/** Each use scan gets a number; an older scan that is still running gives up. */
	private scanGen = 0;
	/** A full read of the clip notes is running: changes wait for it. */
	private building = false;
	/** Clip notes were renamed or deleted: join the clips again at the next flush. */
	private dirty = false;
	/** Notes read before Obsidian had their details (title, author): read again once it has. */
	private metaMissing = new Set<string>();
	private stopped = false;
	private readCache: ReadCache | null = null;
	private readCacheTimer = 0;

	constructor(private host: Host) {
		super();
	}

	private get app() {
		return this.host.app;
	}
	private get settings() {
		return this.host.data.settings;
	}
	state(id: string): ClipState {
		return this.host.data.clips[id] ?? {};
	}
	setState(id: string, next: ClipState) {
		const clean: ClipState = {};
		for (const [k, v] of Object.entries(next) as [keyof ClipState, ClipState[keyof ClipState]][]) {
			if (v === undefined || v === 0 || (Array.isArray(v) && !v.length) || (typeof v === "object" && v && !Array.isArray(v) && !Object.keys(v).length)) continue;
			(clean as Record<string, unknown>)[k] = v;
		}
		if (Object.keys(clean).length) this.host.data.clips[id] = clean;
		else delete this.host.data.clips[id];
		this.host.saveSoon();
		this.trigger("state", id);
	}

	/** True when this note path is inside one of the clip folders. */
	inFolders(path: string): boolean {
		const f = this.settings.folders;
		if (!f.length) return false;
		return f.some((d) => d === "/" || d === "" || path === d || path.startsWith(d.replace(/\/$/, "") + "/"));
	}

	/** True when clips are read from this note: anywhere in the vault, or only in the clip folders. */
	isSource(path: string): boolean {
		if (this.ignored(path)) return false;
		return this.settings.scope === "vault" ? true : this.inFolders(path);
	}

	/** Folders are set up, or not needed. */
	get needsFolders(): boolean {
		return this.settings.scope === "folders" && !this.settings.folders.length;
	}

	/**
	 * Notes that only hold sources, never writing, so pasted text there is not a use. With folders,
	 * that is the clip folders. With the whole vault, no note is left out: a clip's own note is skipped later.
	 */
	private sourceOnly(path: string): boolean {
		return this.settings.scope === "folders" && this.inFolders(path);
	}

	private ignored(path: string): boolean {
		return this.settings.ignoreFolders.some((d) => d && (path === d || path.startsWith(d.replace(/\/$/, "") + "/")));
	}

	/** Reads every clip note again and counts uses. Notes not changed since the last read come from the cache, unless `fresh`. */
	async rebuild(fresh = false): Promise<void> {
		if (this.stopped) return;
		const gen = ++this.generation;
		this.scanning = true;
		this.building = true;
		this.trigger("change");
		// Read into a new map, so the clips shown stay whole until the new ones are ready.
		const files = new Map<string, FileClips>();
		this.metaMissing.clear();
		const notes = this.app.vault.getMarkdownFiles().filter((f) => this.isSource(f.path));
		const old = fresh ? null : await this.loadReadCache();
		if (gen !== this.generation) return;
		// Only the notes read now are kept, so deleted notes leave the cache.
		this.readCache = { v: PARSE_VERSION, opts: this.readOpts(), files: {} };
		let n = 0;
		for (const f of notes) {
			const hit = old?.files[f.path];
			if (hit && hit[0] === f.stat.mtime && hit[1] === f.stat.size) {
				this.readCache.files[f.path] = hit;
				this.keep(f, hit[3], !!hit[2], files);
				continue;
			}
			await this.readFile(f, files);
			if (gen !== this.generation) return;
			if (++n % 40 === 0) {
				await sleep();
				if (gen !== this.generation) return;
			}
		}
		this.saveReadCacheSoon(n ? 500 : 5000);
		this.files = files;
		this.building = false;
		this.merge();
		this.ready = true;
		this.trigger("change");
		// Changes made while reading wait until now.
		if (this.pending.size) this.flushSoon();
		await this.scanUses(gen);
		if (gen === this.generation) {
			this.scanning = false;
			this.trigger("change");
		}
	}

	/** Stops every timer and scan. Called when the plugin unloads. */
	stop(): void {
		this.stopped = true;
		this.generation++;
		this.scanGen++;
		window.clearTimeout(this.timer);
		window.clearTimeout(this.useTimer);
		window.clearTimeout(this.scanTimer);
		// What was read is worth keeping for the next start.
		if (this.readCacheTimer) {
			window.clearTimeout(this.readCacheTimer);
			void this.saveReadCache();
		}
	}

	/** The settings that change what is read from a note: a cache made with others is not used. */
	private readOpts(): string {
		const s = this.settings;
		return JSON.stringify([PARSE_VERSION, s.marks, s.minWords, s.plainQuotes]);
	}

	private readCachePath(): string {
		return this.host.dir + "/index.json";
	}

	private async loadReadCache(): Promise<ReadCache | null> {
		try {
			const c = JSON.parse(await this.app.vault.adapter.read(this.readCachePath())) as ReadCache;
			return c && c.v === PARSE_VERSION && c.opts === this.readOpts() && c.files && typeof c.files === "object" ? c : null;
		} catch {
			return null;
		}
	}

	private saveReadCacheSoon(ms = 4000): void {
		window.clearTimeout(this.readCacheTimer);
		this.readCacheTimer = window.setTimeout(() => void this.saveReadCache(), ms);
	}

	private async saveReadCache(): Promise<void> {
		this.readCacheTimer = 0;
		if (!this.readCache) return;
		try {
			await this.app.vault.adapter.write(this.readCachePath(), JSON.stringify(this.readCache));
		} catch {
			// The cache only saves time. Without it the next start reads the notes again.
		}
	}

	private keep(f: TFile, parsed: ParsedClip[], writtenOver: boolean, into: Map<string, FileClips>): void {
		if (!parsed.length) {
			into.delete(f.path);
			return;
		}
		into.set(f.path, { mtime: f.stat.mtime, parsed, writtenOver, meta: this.metaOf(f, parsed) });
	}

	private async readFile(f: TFile, into = this.files): Promise<void> {
		let body: string;
		try {
			body = await this.app.vault.cachedRead(f);
		} catch {
			// Deleted or moved while it was being read.
			into.delete(f.path);
			if (this.readCache) delete this.readCache.files[f.path];
			return;
		}
		const parsed = parseClips(body, { marks: this.settings.marks, minWords: this.settings.minWords, plainQuotes: this.settings.plainQuotes });
		const writtenOver = isWrittenOver(body);
		if (this.readCache) {
			this.readCache.files[f.path] = [f.stat.mtime, f.stat.size, writtenOver ? 1 : 0, parsed];
			if (!this.building) this.saveReadCacheSoon();
		}
		this.keep(f, parsed, writtenOver, into);
	}

	private metaOf(f: TFile, parsed: ParsedClip[]): FileClips["meta"] {
		const cache: CachedMetadata | null = this.app.metadataCache.getFileCache(f);
		if (!cache) this.metaMissing.add(f.path);
		else this.metaMissing.delete(f.path);
		const fm = (cache?.frontmatter ?? {}) as Record<string, unknown>;
		const str = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : Array.isArray(v) ? v.map(str).filter(Boolean).join(", ") : "");
		const unlink = (s: string) => s.replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, "$2").trim();
		const title = unlink(str(fm.title)) || prettyName(f.basename);
		const author = unlink(str(fm.author ?? fm.authors ?? fm.channel ?? fm.creator));
		const url = str(fm.url ?? fm.source ?? fm.link);
		let clipped = 0;
		for (const k of ["dateCreated", "created", "clipped", "date", "readest_updated", "saved"]) {
			const v = str(fm[k]).trim();
			// 2024-12-25 or 2024-12-25T10:00 → the day; "December 25, 2023" → read whole.
			const t = !v ? NaN : /^\d{4}-\d{2}-\d{2}/.test(v) ? Date.parse(v.slice(0, 10)) : Date.parse(v);
			if (!isNaN(t)) {
				clipped = t + 12 * 3600000;
				break;
			}
		}
		if (!clipped) clipped = f.stat.ctime;
		const num = (v: unknown) => {
			const x = typeof v === "number" ? v : typeof v === "string" ? parseFloat(v) : NaN;
			return Number.isFinite(x) && x > 0 ? x : undefined;
		};
		const tags = new Set<string>();
		const fmTags = fm.tags;
		const list = Array.isArray(fmTags) ? fmTags : typeof fmTags === "string" ? fmTags.split(/[,\s]+/) : [];
		for (const t of list) {
			const s = str(t).replace(/^#/, "").trim();
			if (s && !GENERIC_TAGS.has(s.toLowerCase())) tags.add(s);
		}
		const topics = fm.topics;
		for (const t of Array.isArray(topics) ? topics : typeof topics === "string" ? [topics] : []) {
			const s = unlink(str(t));
			if (s && s.split(/\s+/).length <= 2) tags.add(s.toLowerCase().replace(/\s+/g, "-"));
		}
		const kind = kindOf(f.path, fm, url, parsed);
		let film: FilmMeta | undefined;
		if (kind === "film" || kind === "show") {
			const imdb = str(fm.imdb_id ?? fm.imdb).trim();
			film = { year: num(fm.year), season: num(fm.season), episode: num(fm.episode), rating: num(fm.rating), imdb: /^tt\d+$/.test(imdb) ? imdb : undefined };
		}
		return { title, author, url, clipped, tags: [...tags], kind, film };
	}

	/** Joins clips with the same words into one clip with several places. */
	private merge(): void {
		const byId = new Map<string, Clip>();
		const byPath = new Map<string, Clip[]>();
		for (const [path, fc] of this.files) {
			const here: Clip[] = [];
			for (const p of fc.parsed) {
				const norm = normalize(p.text);
				const id = hashId(norm);
				const place: Place = { path, line: p.line, endLine: p.endLine, blockId: p.blockId, format: p.format, where: p.where, link: p.link, color: p.color, note: p.note, context: p.context, tags: p.tags, writtenOver: fc.writtenOver };
				let c = byId.get(id);
				if (!c) {
					c = { id, text: p.text, norm, places: [], kind: fc.meta.kind, source: fc.meta.title, author: fc.meta.author, url: fc.meta.url, clipped: fc.meta.clipped, tags: [], words: [], uses: [], film: fc.meta.film };
					byId.set(id, c);
				} else if (fc.meta.clipped < c.clipped) {
					// The oldest place is the main one.
					c.kind = fc.meta.kind;
					c.film = fc.meta.film;
					c.source = fc.meta.title;
					c.author = fc.meta.author;
					c.url = fc.meta.url;
					c.clipped = fc.meta.clipped;
				}
				if (!c.places.some((x) => x.path === path && x.line === place.line)) {
					c.places.push(place);
					const tags = new Set([...c.tags, ...p.tags, ...fc.meta.tags]);
					c.tags = [...tags];
				}
				if (!here.includes(c)) here.push(c);
			}
			byPath.set(path, here);
		}
		const links = this.app.metadataCache.resolvedLinks ?? {};
		for (const c of byId.values()) {
			// A clip put in as a quote callout links to the note it came from: that note is the source, the quote a use.
			const quoteUses = c.places.length > 1 ? c.places.filter((p) => p.format === "quote" && c.places.some((o) => o.path !== p.path && links[p.path]?.[o.path])) : [];
			if (quoteUses.length && quoteUses.length < c.places.length) {
				const paths = new Set(quoteUses.map((p) => p.path));
				c.places = c.places.filter((p) => !paths.has(p.path));
				for (const path of paths) {
					const here = byPath.get(path)?.filter((x) => x !== c) ?? [];
					if (here.length) byPath.set(path, here);
					else byPath.delete(path);
				}
			}
			if (c.places.some((p) => p.format !== "quote")) {
				const copies = new Set(c.places.filter((p) => p.format === "quote").map((p) => p.path));
				if (copies.size) {
					c.places = c.places.filter((p) => p.format !== "quote");
					for (const path of copies) {
						const here = byPath.get(path)?.filter((x) => x !== c) ?? [];
						if (here.length) byPath.set(path, here);
						else byPath.delete(path);
					}
				}
			}
			c.places.sort((a, b) => (this.files.get(a.path)?.meta.clipped ?? 0) - (this.files.get(b.path)?.meta.clipped ?? 0));
			const own = this.state(c.id).tags ?? [];
			const all = new Map<string, string>();
			for (const t of [...c.tags, ...own]) if (!all.has(t.toLowerCase())) all.set(t.toLowerCase(), t);
			c.tags = [...all.values()];
			c.words = keywords(c.text + " " + c.places.map((p) => p.note + " " + (p.context ?? "")).join(" "));
			c.uses = this.byId.get(c.id)?.uses ?? [];
			this.carryLegacy(c);
		}
		this.byId = byId;
		this.byPath = byPath;
		this.clips = [...byId.values()];
		this.host.onMerged?.(this.clips);
		const sig = hashId(this.clips.map((c) => c.id).sort().join(","));
		if (sig !== this.sig) {
			this.sig = sig;
			this.matcher = new QuoteMatcher(this.clips.map((c) => ({ id: c.id, norm: c.norm })));
		}
	}

	/** Before 0.16.0 a clip's key kept Latin letters only. Moves stars and tags saved under the old key once. */
	private carryLegacy(c: Clip): void {
		const clips = this.host.data.clips;
		if (clips[c.id]) return;
		const old = legacyNormalize(c.text);
		if (!old) return;
		const oldId = hashId(old);
		if (oldId === c.id || !clips[oldId]) return;
		clips[c.id] = clips[oldId];
		delete clips[oldId];
		this.host.saveSoon();
	}

	/** A clip's words were edited: its stars, tags and uses go with it to its new key. */
	private carryEdited(path: string, before: ParsedClip[], after: ParsedClip[]): void {
		const clips = this.host.data.clips;
		const was = new Map(before.map((p) => [hashId(normalize(p.text)), p]));
		const now = new Set(after.map((p) => hashId(normalize(p.text))));
		for (const p of after) {
			const id = hashId(normalize(p.text));
			if (was.has(id) || clips[id]) continue;
			// The same block id, or the same line with most of the same words.
			const old = before.find((b) => !now.has(hashId(normalize(b.text))) && ((b.blockId && b.blockId === p.blockId) || (b.line === p.line && sameWords(b.text, p.text) >= 0.6)));
			if (!old) continue;
			const oldId = hashId(normalize(old.text));
			const c = this.byId.get(oldId);
			// Only when no other note still holds the old words.
			if (c && c.places.some((x) => x.path !== path)) continue;
			if (clips[oldId]) {
				clips[id] = clips[oldId];
				delete clips[oldId];
				this.host.saveSoon();
			}
		}
	}

	/** Adds tags kept by this plugin to a clip, so they show at once. */
	refreshTags(id: string): void {
		const c = this.byId.get(id);
		if (!c) return;
		const fromNotes = new Set<string>();
		for (const p of c.places) {
			for (const t of p.tags) fromNotes.add(t);
			for (const t of this.files.get(p.path)?.meta.tags ?? []) fromNotes.add(t);
		}
		const all = new Map<string, string>();
		for (const t of [...fromNotes, ...(this.state(id).tags ?? [])]) if (!all.has(t.toLowerCase())) all.set(t.toLowerCase(), t);
		c.tags = [...all.values()];
		this.trigger("change");
	}

	// -----------------------------------------------------------------------
	// Uses
	// -----------------------------------------------------------------------

	private cachePath(): string {
		return this.host.dir + "/cache.json";
	}

	private async loadCache(): Promise<UseCache | null> {
		try {
			const raw = await this.app.vault.adapter.read(this.cachePath());
			const c = JSON.parse(raw) as UseCache;
			return c.v === 1 ? c : null;
		} catch {
			return null;
		}
	}

	/** Counts embeds, block links and pasted text of every clip in every other note. */
	async scanUses(gen = this.generation): Promise<void> {
		if (this.stopped) return;
		const token = ++this.scanGen;
		const live = () => !this.stopped && gen === this.generation && token === this.scanGen;
		const cache = (await this.loadCache()) ?? { v: 1, sig: "", files: {} };
		const sig = this.sig;
		const matcher = this.matcher;
		const fresh: UseCache = { v: 1, sig, files: {} };
		const sameClips = cache.sig === sig;
		// Count into a new map; the old counts stay on show until this one is whole.
		const hits = new Map<string, Set<string>>();
		const notes = this.app.vault.getMarkdownFiles();
		let n = 0;
		if (this.settings.countQuotes && !matcher.empty) {
			for (const f of notes) {
				// Clip notes are sources, not writing: the same quote in two books is not a use.
				if (this.ignored(f.path) || this.sourceOnly(f.path)) continue;
				const old = cache.files[f.path];
				let ids: string[];
				if (sameClips && old && old[0] === f.stat.mtime && old[1] === f.stat.size) ids = old[2];
				else {
					try {
						ids = [...matcher.find(await this.app.vault.cachedRead(f))];
					} catch {
						continue;
					}
					if (++n % 25 === 0) {
						await sleep();
						if (!live()) return;
					}
				}
				if (ids.length) hits.set(f.path, new Set(ids));
				fresh.files[f.path] = [f.stat.mtime, f.stat.size, ids];
			}
			if (!live()) return;
			this.quoteHits = hits;
			try {
				await this.app.vault.adapter.write(this.cachePath(), JSON.stringify(fresh));
			} catch {
				// The cache only saves time. Without it the next start reads the notes again.
			}
		} else this.quoteHits = hits;
		if (!live()) return;
		this.applyUses();
	}

	/** Builds each clip's use list from the quote hits and Obsidian's link index. */
	private applyUses(): void {
		const found = new Map<string, Map<string, UseHow>>();
		const add = (id: string, path: string, how: UseHow) => {
			const c = this.byId.get(id);
			if (!c || c.places.some((p) => p.path === path)) return;
			let m = found.get(id);
			if (!m) found.set(id, (m = new Map<string, UseHow>()));
			const was = m.get(path);
			// An embed says more than a link, and a link more than pasted text.
			if (!was || rank(how) > rank(was)) m.set(path, how);
		};
		if (this.settings.countQuotes) for (const [path, ids] of this.quoteHits) for (const id of ids) add(id, path, "quote");

		// Block ids of clips, by note.
		const blocks = new Map<string, Map<string, string>>();
		for (const c of this.clips) for (const p of c.places) if (p.blockId) {
			let m = blocks.get(p.path);
			if (!m) blocks.set(p.path, (m = new Map<string, string>()));
			m.set(p.blockId.toLowerCase(), c.id);
		}
		const mc = this.app.metadataCache;
		for (const f of this.app.vault.getMarkdownFiles()) {
			if (this.ignored(f.path)) continue;
			const cache = mc.getFileCache(f);
			if (!cache) continue;
			for (const [list, how] of [[cache.embeds ?? [], "embed"], [cache.links ?? [], "link"]] as const) {
				for (const l of list) {
					const at = l.link.indexOf("#^");
					if (at < 0) continue;
					const dest = mc.getFirstLinkpathDest(l.link.slice(0, at), f.path);
					if (!dest) continue;
					const id = blocks.get(dest.path)?.get(l.link.slice(at + 2).toLowerCase());
					if (id) add(id, f.path, how);
				}
			}
		}

		const now = Date.now();
		let changed = false;
		let shown = false;
		for (const c of this.clips) {
			const live = found.get(c.id);
			const st = this.state(c.id);
			const seen = { ...(st.uses ?? {}) };
			const uses: Use[] = [];
			let mine = false;
			for (const [path, how] of live ?? []) {
				if (!seen[path]) {
					const f = this.app.vault.getFileByPath(path);
					seen[path] = Math.min(now, f?.stat.mtime ?? now);
					mine = true;
				}
				uses.push({ path, how, since: seen[path] });
			}
			for (const p of Object.keys(seen)) if (!live?.has(p)) {
				delete seen[p];
				mine = true;
			}
			uses.sort((a, b) => b.since - a.since);
			if (uses.length !== c.uses.length || uses.some((u, k) => u.path !== c.uses[k].path || u.how !== c.uses[k].how || u.since !== c.uses[k].since)) shown = true;
			c.uses = uses;
			if (mine) {
				changed = true;
				this.setStateQuiet(c.id, { ...st, uses: seen });
			}
		}
		if (changed) this.host.saveSoon();
		if (shown) this.trigger("change");
	}

	private setStateQuiet(id: string, next: ClipState) {
		const u = next.uses && Object.keys(next.uses).length ? next.uses : undefined;
		const s: ClipState = { ...next, uses: u };
		if (!u) delete s.uses;
		if (Object.keys(s).length) this.host.data.clips[id] = s;
		else delete this.host.data.clips[id];
	}

	// -----------------------------------------------------------------------
	// Keeping up with changes
	// -----------------------------------------------------------------------

	/** Called when a note changes. Clip notes are read again; other notes only get their uses counted. */
	noteChanged(path: string): void {
		if (this.stopped) return;
		this.pending.add(path);
		// Before the first read, the read itself will see this note; the change waits for it.
		if (this.ready && !this.building) this.flushSoon();
	}

	noteDeleted(path: string): void {
		if (this.stopped) return;
		if (this.readCache?.files[path]) {
			delete this.readCache.files[path];
			this.saveReadCacheSoon();
		}
		this.pending.delete(path);
		if (this.files.delete(path)) this.dirty = true;
		this.quoteHits.delete(path);
		this.metaMissing.delete(path);
		if (this.ready && !this.building) this.flushSoon();
	}

	noteRenamed(path: string, oldPath: string): void {
		if (this.stopped) return;
		if (this.files.delete(oldPath)) this.dirty = true;
		if (this.readCache) delete this.readCache.files[oldPath];
		this.pending.delete(oldPath);
		this.quoteHits.delete(oldPath);
		this.metaMissing.delete(oldPath);
		// Read it again at its new place: its title, kind and whether it counts may all have changed.
		this.pending.add(path);
		// Uses remember the note path: move them with the note.
		for (const st of Object.values(this.host.data.clips)) {
			if (st.uses?.[oldPath]) {
				st.uses[path] = st.uses[oldPath];
				delete st.uses[oldPath];
			}
		}
		this.host.saveSoon();
		// A folder rename sends one event per note: they all wait for one flush.
		if (this.ready && !this.building) this.flushSoon();
	}

	/** Obsidian has read the notes' details: notes read before that are read again. */
	metaReady(): void {
		if (!this.ready || !this.metaMissing.size) return;
		for (const p of this.metaMissing) this.pending.add(p);
		this.metaMissing.clear();
		this.flushSoon();
	}

	private flushSoon(): void {
		window.clearTimeout(this.timer);
		this.timer = window.setTimeout(() => void this.flush(), 700);
	}

	private async flush(): Promise<void> {
		if (this.stopped) return;
		if (this.building) return; // the full read flushes when it ends
		const paths = [...this.pending];
		this.pending.clear();
		let clipsChanged = this.dirty;
		this.dirty = false;
		const gen = this.generation;
		for (const path of paths) {
			const f = this.app.vault.getFileByPath(path);
			if (!f || f.extension !== "md") {
				if (this.files.delete(path)) clipsChanged = true;
				this.quoteHits.delete(path);
				continue;
			}
			let body = "";
			try {
				body = await this.app.vault.cachedRead(f);
			} catch {
				continue;
			}
			if (gen !== this.generation || this.stopped) return;
			if (this.isSource(path)) {
				const before = this.files.get(path)?.parsed ?? [];
				await this.readFile(f);
				const after = this.files.get(path)?.parsed ?? [];
				if (before.length !== after.length || JSON.stringify(after) !== JSON.stringify(before)) {
					clipsChanged = true;
					this.carryEdited(path, before, after);
				}
			} else if (this.files.delete(path)) clipsChanged = true;
			if (this.settings.countQuotes && !this.ignored(path) && !this.sourceOnly(path)) {
				// A very big note is counted by the next full scan, not on every pause in typing.
				if (body.length > 2_000_000) continue;
				const ids = [...this.matcher.find(body)];
				if (ids.length) this.quoteHits.set(path, new Set(ids));
				else this.quoteHits.delete(path);
			} else this.quoteHits.delete(path);
		}
		if (clipsChanged) {
			const oldSig = this.sig;
			this.merge();
			this.trigger("change");
			// New clips may already be quoted somewhere: look again everywhere, once typing stops.
			if (this.sig !== oldSig) {
				this.scanSoon();
				return;
			}
		}
		this.usesSoon();
	}

	private scanSoon(): void {
		window.clearTimeout(this.scanTimer);
		this.usesSoon();
		this.scanTimer = window.setTimeout(() => void this.scanUses(), 3000);
	}

	/** Links changed (Obsidian's index caught up): count uses again shortly. */
	usesSoon(): void {
		if (!this.ready || this.stopped) return;
		window.clearTimeout(this.useTimer);
		this.useTimer = window.setTimeout(() => this.applyUses(), 400);
	}

	/** The clip at a line of a clip note, if any. */
	clipAt(path: string, line: number): Clip | null {
		for (const c of this.byPath.get(path) ?? []) for (const p of c.places) if (p.path === path && line >= p.line && line <= p.endLine) return c;
		return null;
	}

	place(c: Clip, path?: string): Place {
		return (path && c.places.find((p) => p.path === path)) || c.places[0];
	}

	/** Every tag in use, most used first. */
	allTags(): { tag: string; count: number }[] {
		const m = new Map<string, { tag: string; count: number }>();
		for (const c of this.clips) for (const t of c.tags) {
			const k = t.toLowerCase();
			const e = m.get(k);
			if (e) e.count++;
			else m.set(k, { tag: t, count: 1 });
		}
		return [...m.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
	}

	/** Every clip note, with how many clips it holds. */
	allSources(): { path: string; title: string; count: number }[] {
		const out: { path: string; title: string; count: number }[] = [];
		for (const [path, list] of this.byPath) out.push({ path, title: this.files.get(path)?.meta.title ?? path, count: list.length });
		return out.sort((a, b) => a.title.localeCompare(b.title));
	}

	titleOf(path: string): string {
		return this.files.get(path)?.meta.title ?? prettyName(path.split("/").pop()?.replace(/\.md$/, "") ?? path);
	}
}

/** How many of the shorter text's words the other one has too, from 0 to 1. */
function sameWords(a: string, b: string): number {
	const wa = normalize(a).split(" ").filter(Boolean);
	const wb = new Set(normalize(b).split(" ").filter(Boolean));
	if (!wa.length || !wb.size) return 0;
	return wa.filter((w) => wb.has(w)).length / Math.min(wa.length, wb.size);
}

function rank(h: UseHow): number {
	return h === "embed" ? 3 : h === "link" ? 2 : 1;
}

/** A clip note name like 2026-11-15_clipping_stop-using-tomorrow_v1 becomes "Stop using tomorrow". */
export function prettyName(base: string): string {
	const m = /^\d{4}-\d{2}-\d{2}_[a-z]+_(.+?)_v\d+( \d+)?$/i.exec(base);
	if (!m) return base;
	const s = m[1]
		.replace(/-/g, " ")
		.replace(/ (m|s|t|re|ll|ve|d) /g, "'$1 ")
		.replace(/ s$/, "'s");
	return s.charAt(0).toUpperCase() + s.slice(1);
}
