// .obsi files: one item from an Obsi app (a video, article, book, lesson or film) with every highlight, in a small
// zip (application/vnd.obsi+zip) holding obsi.json. See obsi-core export/ObsiFile.kt. Clips makes a clip note from
// one, in the shape the apps write, so its highlights are clips at once. No Obsidian parts.

export interface ObsiHighlight {
	id: string;
	startSec?: number;
	endSec?: number;
	text?: string;
	note?: string;
	color?: number;
	w0?: number;
	createdAt?: number;
	tags?: string[];
	picture?: boolean;
	about?: string;
	headline?: string;
}

export interface ObsiItem {
	app: string;
	kind: string;
	id: string;
	url?: string;
	title?: string;
	author?: string;
	highlights?: ObsiHighlight[];
	notes?: string;
	tags?: string[];
	made?: number;
}

/** The most obsi.json may be, as the apps cap it. */
const MAX_ITEM = 16 * 1024 * 1024;
const EMOJI = ["🟡", "🔴", "🟢", "🔵", "🟣", "🟠"];

/**
 * The bytes of one file in a zip, by name (or ending in "/name"). Reads the central directory, so a zip written as a
 * stream (sizes after the data, as Java's ZipOutputStream writes) works too. Stored and deflated files only.
 * Null when it is not a zip, has no such file, or the file is too big.
 */
export async function zipEntry(buf: ArrayBuffer, name: string, max = MAX_ITEM): Promise<Uint8Array | null> {
	const v = new DataView(buf);
	const len = buf.byteLength;
	// The end record: within the last 64 KB (its comment) and 22 bytes.
	let eocd = -1;
	for (let i = len - 22; i >= Math.max(0, len - 22 - 65535); i--) {
		if (v.getUint32(i, true) === 0x06054b50) {
			eocd = i;
			break;
		}
	}
	if (eocd < 0) return null;
	const count = v.getUint16(eocd + 10, true);
	let at = v.getUint32(eocd + 16, true);
	const dec = new TextDecoder();
	for (let n = 0; n < count && at + 46 <= len; n++) {
		if (v.getUint32(at, true) !== 0x02014b50) return null;
		const method = v.getUint16(at + 10, true);
		const size = v.getUint32(at + 20, true);
		const full = v.getUint32(at + 24, true);
		const nameLen = v.getUint16(at + 28, true);
		const extra = v.getUint16(at + 30, true);
		const comment = v.getUint16(at + 32, true);
		const local = v.getUint32(at + 42, true);
		const entry = dec.decode(new Uint8Array(buf, at + 46, nameLen));
		at += 46 + nameLen + extra + comment;
		if (entry !== name && !entry.endsWith("/" + name)) continue;
		if (full > max || size > max || local + 30 > len || v.getUint32(local, true) !== 0x04034b50) return null;
		const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
		if (start + size > len) return null;
		const data = new Uint8Array(buf, start, size);
		if (method === 0) return data.slice();
		if (method !== 8) return null;
		const out = await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer();
		return out.byteLength > max ? null : new Uint8Array(out);
	}
	return null;
}

/** The item in a .obsi file, or null when it is not one (no app, kind or id). */
export async function readObsi(buf: ArrayBuffer): Promise<ObsiItem | null> {
	let bytes: Uint8Array | null;
	try {
		bytes = await zipEntry(buf, "obsi.json");
	} catch {
		return null;
	}
	if (!bytes) return null;
	try {
		const item = JSON.parse(new TextDecoder().decode(bytes)) as ObsiItem;
		return item && typeof item.app === "string" && item.app && typeof item.kind === "string" && item.kind && typeof item.id === "string" && item.id ? item : null;
	} catch {
		return null;
	}
}

/** The app key in a file: "obsitube", "obsiread", "obsilearn". Also takes a package name or the app's title. */
function appOf(key: string): "tube" | "read" | "learn" | "" {
	const k = key.toLowerCase().replace(/\s+/g, "");
	if (k.includes("tube")) return "tube";
	if (k.includes("read")) return "read";
	if (k.includes("learn")) return "learn";
	return "";
}

/** The type an Obsi note of this item has, so Clips (and the apps) know what it is. */
export function obsiType(item: ObsiItem): string {
	const app = appOf(item.app);
	const kind = item.kind.toLowerCase();
	if (app === "tube") return kind === "movie" || kind === "film" ? "obsitube-movie" : kind === "episode" || kind === "show" ? "obsitube-episode" : "obsitube-video";
	if (app === "read") return kind === "book" ? "obsiread-book" : "obsiread-article";
	if (app === "learn") return "obsilearn-lesson";
	return "obsi-" + kind.replace(/[^a-z0-9-]/g, "");
}

const enc = encodeURIComponent;

/** "1:02:03" or "2:03" for seconds. */
export function clock(sec: number): string {
	const s = Math.max(0, Math.floor(sec));
	const h = Math.floor(s / 3600);
	const m = Math.floor((s % 3600) / 60);
	const r = String(s % 60).padStart(2, "0");
	return h ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
}

/** The app's own link to a highlight, as the apps write it (obsi-core link/Links.kt). */
function linkFor(item: ObsiItem, h: ObsiHighlight): string {
	const app = appOf(item.app);
	const kind = item.kind.toLowerCase();
	const sec = typeof h.startSec === "number" && h.startSec >= 0 ? Math.floor(h.startSec) : -1;
	if (app === "tube") return kind === "movie" || kind === "film" || kind === "episode" ? `obsitube://movie/${enc(item.id)}${sec >= 0 ? "?t=" + sec : ""}` : `obsitube://watch?v=${enc(item.id)}${sec >= 0 ? "&t=" + sec : ""}`;
	if (app === "read") return `obsiread://open?id=${enc(item.id)}${typeof h.w0 === "number" && h.w0 >= 0 ? "&w=" + h.w0 : ""}`;
	if (app === "learn") return `obsilearn://open?id=${enc(item.id)}${sec >= 0 ? "&t=" + sec : ""}`;
	return "";
}

/** The block id a highlight has in the apps' notes: hl- and its id, letters and numbers, at most 16. */
export function blockIdOf(id: string): string {
	return "hl-" + id.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 16);
}

const yaml = (s: string) => (/^[\w .,'()-]*$/.test(s) && !/^\s|\s$/.test(s) && s !== "" ? s : JSON.stringify(s));
const tagOf = (t: string) => t.trim().replace(/^#/, "").replace(/\s+/g, "-");
const inline = (s: string) => s.replace(/\s*\n\s*/g, " ").trim();

/** A file name for the note: the title with characters a file name cannot have taken out. */
export function noteName(item: ObsiItem): string {
	const t = (item.title || item.id).replace(/[\\/:*?"<>|#^[\]]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
	return t || "Imported";
}

/** The clip note for an item, in the shape the Obsi apps write: frontmatter, then each highlight with its id. */
export function obsiNote(item: ObsiItem, today: string): string {
	const timed = appOf(item.app) !== "read";
	const out: string[] = ["---", `obsi_id: ${yaml(item.id)}`, `type: ${obsiType(item)}`, `app: ${yaml(item.app)}`];
	if (item.title) out.push(`title: ${yaml(item.title)}`);
	if (item.author) out.push(`author: ${yaml(item.author)}`);
	if (item.url) out.push(`source: ${yaml(item.url)}`);
	const hs = (item.highlights ?? []).filter((h) => h && typeof h.id === "string");
	out.push(`highlights: ${hs.length}`, `imported: ${today}`);
	const tags = [...new Set((item.tags ?? []).map(tagOf).filter(Boolean))];
	if (tags.length) out.push("tags:", ...tags.map((t) => `  - ${yaml(t)}`));
	out.push("---", "");
	if (item.notes?.trim()) out.push(item.notes.trim(), "");
	const sorted = [...hs].sort((a, b) => (timed ? (a.startSec ?? 0) - (b.startSec ?? 0) : (a.w0 ?? 0) - (b.w0 ?? 0)));
	for (const h of sorted) {
		const link = linkFor(item, h);
		const at = timed && typeof h.startSec === "number" && h.startSec >= 0 ? clock(h.startSec) : "";
		const emoji = EMOJI[h.color ?? 0] ?? EMOJI[0];
		const text = (h.text ?? "").trim();
		const htags = [...new Set((h.tags ?? []).map(tagOf).filter(Boolean))].map((t) => "#" + t).join(" ");
		const note = [(h.note ?? "").trim(), htags].filter(Boolean).join(" ");
		if (!text) {
			// A moment marked by time alone: its time link, then your note.
			if (!at || h.picture) continue;
			out.push(`- [${at}](${link}) ${inline(note)}`.trimEnd(), `^${blockIdOf(h.id)}`, "");
			continue;
		}
		const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
		if (timed) {
			out.push(...lines.map((l, i) => `> ==${i ? "" : emoji}${l}==`));
			if (at && link) out.push(`> [${at}](${link})`);
		} else {
			out.push(...lines.map((l, i) => `> ==${i ? "" : emoji}${l}==${i === lines.length - 1 && link ? ` [↗](${link})` : ""}`));
		}
		out.push("");
		if (note) out.push(note, "");
		if (h.about?.trim()) {
			const head = inline(h.headline ?? "") || "Context";
			out.push(`> [!context] ${head}`, ...h.about.trim().split(/\n+/).map((l) => `> ${l.trim()}`), "");
		}
		out.push(`^${blockIdOf(h.id)}`, "");
	}
	return out.join("\n").replace(/\n+$/, "\n");
}
