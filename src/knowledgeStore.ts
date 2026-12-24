// Keeps every knowledge record in memory, cut down to what search needs. Reads them all once after Obsidian has
// opened (a few at a time, so nothing waits on it), then one file again when it changes, comes, goes or moves.
// The vault is passed in, not imported, so this can be tested with no Obsidian.
import { entityHubs, isKnowledgePath, MAX_FILE_BYTES, newestPerItem, parseRecord, type EntityHub, type KRecord } from "./knowledge";

export interface KnowledgeVault {
	/** Every file in the vault: its path and size in bytes. */
	files(): { path: string; size: number }[];
	/** A file's text. Throws, or gives null, when it is gone. */
	read(path: string): Promise<string | null>;
	/** Its size in bytes, or -1 when it is gone. */
	size(path: string): number;
}

/** How long one slice of reading may run before it lets Obsidian draw (ms). */
const SLICE_MS = 8;
/** Changes are gathered for this long, so a sync that writes many files reads them in one go (ms). */
const FLUSH_MS = 700;

export class KnowledgeStore {
	private byPath = new Map<string, KRecord>();
	private pending = new Set<string>();
	private timer = 0;
	private stopped = false;
	private cache: { v: number; recs: KRecord[]; byId: Map<string, KRecord>; byNote: Map<string, KRecord>; hubs?: EntityHub[] } | null = null;
	/** Goes up on every change: anything built from the records keeps the number it was built at. */
	version = 0;
	ready = false;

	constructor(
		private vault: KnowledgeVault,
		private onChange: () => void = () => undefined,
		private now: () => number = () => performance.now(),
		private pause: () => Promise<void> = () => new Promise<void>((r) => window.setTimeout(r, 0)),
		private warn: (msg: string) => void = (m) => console.warn(m),
	) {}

	/** Reads every knowledge file, a slice at a time. Broken ones are skipped with one warning for all of them. */
	async load(): Promise<void> {
		const paths = this.vault.files().filter((f) => isKnowledgePath(f.path));
		const next = new Map<string, KRecord>();
		const bad: string[] = [];
		let start = this.now();
		for (const f of paths) {
			if (this.stopped) return;
			const rec = await this.readOne(f.path, f.size);
			if (rec) next.set(f.path, rec);
			else bad.push(f.path);
			if (this.now() - start > SLICE_MS) {
				await this.pause();
				start = this.now();
			}
		}
		if (this.stopped) return;
		if (bad.length) this.warn(`Clips: skipped ${bad.length} knowledge file${bad.length === 1 ? "" : "s"} it could not read: ${bad.slice(0, 3).join(", ")}${bad.length > 3 ? ", …" : ""}`);
		// Changes that came in while it read are read again after.
		this.byPath = next;
		this.ready = true;
		this.bump();
		if (this.pending.size) this.flushSoon();
	}

	stop(): void {
		this.stopped = true;
		window.clearTimeout(this.timer);
	}

	private async readOne(path: string, size: number): Promise<KRecord | null> {
		if (size > MAX_FILE_BYTES) return null;
		let text: string | null;
		try {
			text = await this.vault.read(path);
		} catch {
			return null;
		}
		return text ? parseRecord(text, path) : null;
	}

	private bump(): void {
		this.version++;
		this.cache = null;
		this.onChange();
	}

	// -----------------------------------------------------------------------
	// Keeping up with the vault
	// -----------------------------------------------------------------------

	/** A file was made or changed. */
	changed(path: string): void {
		if (this.stopped || !isKnowledgePath(path)) return;
		this.pending.add(path);
		if (this.ready) this.flushSoon();
	}

	/** A file was deleted. */
	removed(path: string): void {
		if (this.stopped || !isKnowledgePath(path)) return;
		this.pending.delete(path);
		if (this.byPath.delete(path)) this.bump();
	}

	/** A file was moved or renamed. */
	renamed(path: string, old: string): void {
		this.removed(old);
		this.changed(path);
	}

	private flushSoon(): void {
		window.clearTimeout(this.timer);
		this.timer = window.setTimeout(() => void this.flush(), FLUSH_MS);
	}

	/** Reads the changed files now. */
	async flush(): Promise<void> {
		window.clearTimeout(this.timer);
		const paths = [...this.pending];
		this.pending.clear();
		if (!paths.length || this.stopped) return;
		let changed = false;
		for (const path of paths) {
			const size = this.vault.size(path);
			const rec = size >= 0 ? await this.readOne(path, size) : null;
			if (this.stopped) return;
			if (rec) {
				this.byPath.set(path, rec);
				changed = true;
			} else {
				if (size >= 0) this.warn(`Clips: skipped a knowledge file it could not read: ${path}`);
				changed = this.byPath.delete(path) || changed;
			}
		}
		if (changed) this.bump();
	}

	// -----------------------------------------------------------------------
	// Reading
	// -----------------------------------------------------------------------

	private built() {
		if (this.cache?.v === this.version) return this.cache;
		const recs = newestPerItem(this.byPath.values()).sort((a, b) => b.updatedAt - a.updatedAt);
		const byNote = new Map<string, KRecord>();
		for (const r of recs) if (r.source.note && !byNote.has(r.source.note)) byNote.set(r.source.note, r);
		this.cache = { v: this.version, recs, byId: new Map(recs.map((r) => [r.id, r])), byNote };
		return this.cache;
	}

	/** One record per item, newest first. */
	records(): KRecord[] {
		return this.built().recs;
	}

	byId(id: string): KRecord | undefined {
		return this.built().byId.get(id);
	}

	/** The record of an item note (source.note), if one is kept. */
	forNote(path: string): KRecord | undefined {
		return this.built().byNote.get(path);
	}

	/** Every person, place and idea across items. Built once per change, when first asked for. */
	hubs(): EntityHub[] {
		const c = this.built();
		if (!c.hubs) c.hubs = entityHubs(c.recs);
		return c.hubs;
	}

	get size(): number {
		return this.records().length;
	}
}
