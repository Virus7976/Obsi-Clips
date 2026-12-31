// What a note is about: a film, a book, a video… and its picture, from the note's properties, tags and folder.
// Works with any vault: Reel, the Obsi apps, Web Clipper, Book Search and notes typed by hand all use these names.
// No Obsidian parts, so it can be tested on its own.

export type Kind = "film" | "show" | "book" | "video" | "article" | "podcast" | "person" | "course" | "note";

export const KINDS: Kind[] = ["film", "show", "book", "video", "article", "podcast", "person", "course", "note"];

export const KIND_NAME: Record<Kind, string> = {
	film: "Film",
	show: "Show",
	book: "Book",
	video: "Video",
	article: "Article",
	podcast: "Podcast",
	person: "Person",
	course: "Course",
	note: "Note",
};

/** Obsidian's own icon names (Lucide), for a note with no picture. */
export const KIND_ICON: Record<Kind, string> = {
	film: "clapperboard",
	show: "tv",
	book: "book-open",
	video: "play-circle",
	article: "newspaper",
	podcast: "mic",
	person: "user",
	course: "graduation-cap",
	note: "file-text",
};

const WORDS: [RegExp, Kind][] = [
	[/^(film|films|movie|movies|cinema)$/, "film"],
	[/^(tv|show|shows|series|episode|episodes|tvshow|tv-show|tv-series|anime)$/, "show"],
	[/^(book|books|ebook|novel|novels|audiobook|reading)$/, "book"],
	[/^(video|videos|youtube|yt)$/, "video"],
	[/^(article|articles|clipping|clippings|web|webpage|post|blog|essay|paper|news)$/, "article"],
	[/^(podcast|podcasts|episode-podcast)$/, "podcast"],
	[/^(person|people|actor|actress|author|authors|director|character|characters)$/, "person"],
	[/^(course|courses|lesson|lessons|lecture|lectures|class)$/, "course"],
];

function kindOfWord(w: string): Kind | null {
	const k = w.toLowerCase().trim().replace(/^#/, "");
	for (const [re, kind] of WORDS) if (re.test(k)) return kind;
	// "obsitube-video", "obsitube-movie", "book_note": any part names the kind.
	const parts = k.split(/[-_\s]+/);
	if (parts.length > 1) for (const part of parts) for (const [re, kind] of WORDS) if (re.test(part)) return kind;
	return null;
}

const KIND_KEYS = ["type", "kind", "category", "categories", "media", "mediatype", "media_type", "format"];
const PICTURE_KEYS = ["cover", "poster", "image", "thumbnail", "banner", "cover_url", "coverurl", "thumb"];
const SOURCE_KEYS = ["source", "url", "link", "source_url"];

const listOf = (v: unknown): string[] => (Array.isArray(v) ? v : v == null ? [] : [v]).filter((x): x is string | number => typeof x === "string" || typeof x === "number").map(String);

/** A property by name, any case. */
function prop(fm: Record<string, unknown>, keys: string[]): unknown {
	for (const [k, v] of Object.entries(fm)) if (keys.includes(k.toLowerCase())) return v;
	return undefined;
}

export function kindOf(fm: Record<string, unknown> | undefined, tags: string[], path: string): Kind {
	const p = fm ?? {};
	for (const key of KIND_KEYS) {
		for (const v of listOf(prop(p, [key]))) {
			// "[[Books]]" in categories, "film" in type, "tv" from Reel.
			const word = v.replace(/^\[\[|\]\]$/g, "").split("|")[0].split("/").pop() ?? "";
			const k = kindOfWord(word);
			if (k) return k;
		}
	}
	for (const t of tags) for (const part of t.replace(/^#/, "").split("/")) {
		const k = kindOfWord(part);
		if (k) return k;
	}
	const src = listOf(prop(p, SOURCE_KEYS)).join(" ");
	if (/youtube\.com|youtu\.be|vimeo\.com/i.test(src)) return "video";
	if (/imdb\.com|themoviedb\.org|letterboxd\.com/i.test(src)) return "film";
	if (/goodreads\.com|openlibrary\.org/i.test(src)) return "book";
	const folders = path.split("/").slice(0, -1).map((s) => s.toLowerCase());
	for (const f of folders.reverse()) {
		if (f === "obsitube") return "video";
		// A reader app: a web page is an article, anything else a book.
		if (f === "obsiread" || f === "readest") return src.trim() ? "article" : "book";
		if (f === "obsilearn") return "course";
		const k = kindOfWord(f);
		if (k) return k;
	}
	return "note";
}

/**
 * The name to show: the note's title property (with its year), else its file name made readable.
 * "2026-12-23_clipping_andrew-tate-s-talk_v1" becomes "Andrew tate's talk".
 */
export function displayName(basename: string, fm: Record<string, unknown> | undefined): string {
	const t = fm ? prop(fm, ["title", "name"]) : undefined;
	const y = fm ? prop(fm, ["year"]) : undefined;
	if (typeof t === "string" && t.trim()) {
		const title = t.trim();
		const year = typeof y === "number" || (typeof y === "string" && /^\d{4}$/.test(y)) ? String(y) : "";
		return year && !title.includes(year) ? `${title} (${year})` : title;
	}
	const m = /^\d{4}-\d{2}(?:-\d{2})?_(?:[a-z]+_)?(.+?)(?:_v\d+)?$/i.exec(basename);
	if (!m) return basename;
	const words = m[1].replace(/-s-/g, "'s ").replace(/[-_]+/g, " ").trim();
	return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Two notes about one film or book: the same name, any case, without its year. */
export function sameWorkKey(name: string): string {
	return name.toLowerCase().replace(/\s*\((?:19|20)\d\d\)\s*$/, "").replace(/^the\s+/, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/** Films, books, videos…: everything but a plain note or a person. */
export function isMedia(k: Kind): boolean {
	return k !== "note" && k !== "person";
}

/** The picture named in the properties: a web address, a vault path or a [[link]]. Empty when there is none. */
export function pictureOf(fm: Record<string, unknown> | undefined): string {
	if (!fm) return "";
	for (const key of PICTURE_KEYS) {
		const v = listOf(prop(fm, [key]))[0];
		if (v && v.trim()) return v.trim().replace(/^!/, "");
	}
	return "";
}

/** The first picture in the note's text, when its properties name none: "![[poster.jpg]]" or "![](https://…)". */
export function firstPicture(md: string): string {
	const wiki = /!\[\[([^\]|#]+\.(?:png|jpe?g|webp|gif|avif|bmp|svg))(?:[|#][^\]]*)?\]\]/i.exec(md);
	const web = /!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/i.exec(md);
	if (wiki && web) return wiki.index < web.index ? wiki[1] : web[1];
	return wiki?.[1] ?? web?.[1] ?? "";
}

/** "[[poster.jpg]]" or "poster.jpg|200" down to the path; a web address as it is. */
export function pictureTarget(raw: string): { url: string } | { link: string } | null {
	const t = raw.trim();
	if (!t) return null;
	if (/^https?:\/\//i.test(t)) return { url: t };
	const inner = t.replace(/^\[\[|\]\]$/g, "").split("|")[0].trim();
	return inner ? { link: inner } : null;
}
