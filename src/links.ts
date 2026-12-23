// Which link "Open the original" opens. No Obsidian parts, so it can be tested on its own.

/** An Obsi app's own link: obsitube://, obsiread:// or obsilearn://. */
export function isObsiLink(url: string): boolean {
	return /^obsi(tube|read|learn):\/\//i.test(url.trim());
}

/** "935", "935s", "15m35s", "1h2m3s" as seconds. -1 when it is none of these. */
function seconds(t: string): number {
	const v = t.trim().toLowerCase();
	if (/^\d+s?$/.test(v)) return parseInt(v, 10);
	const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(v);
	if (!m || !v) return -1;
	return (parseInt(m[1] ?? "0", 10) * 3600) + (parseInt(m[2] ?? "0", 10) * 60) + parseInt(m[3] ?? "0", 10);
}

/**
 * A YouTube video link as ObsiTube's own link, obsitube://watch?v=ID&t=SECONDS, so it opens in the app.
 * Null when the link is not one video (a channel, a playlist alone, any other site).
 */
export function obsiTubeLink(url: string): string | null {
	let u: URL;
	try {
		u = new URL(url.trim());
	} catch {
		return null;
	}
	const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, "");
	let id = "";
	if (host === "youtu.be") id = u.pathname.slice(1).split("/")[0];
	else if (host === "youtube.com" || host === "youtube-nocookie.com") {
		if (u.pathname === "/watch") id = u.searchParams.get("v") ?? "";
		else {
			const m = /^\/(?:shorts|live|embed|v)\/([^/]+)/.exec(u.pathname);
			if (m) id = m[1];
		}
	}
	if (!/^[A-Za-z0-9_-]{6,20}$/.test(id)) return null;
	const t = seconds(u.searchParams.get("t") ?? u.searchParams.get("start") ?? (/(?:^|&)t=([^&]+)/.exec(u.hash.slice(1))?.[1] ?? ""));
	return "obsitube://watch?v=" + id + (t > 0 ? "&t=" + t : "");
}

/**
 * The link to open for a clip's original. On a phone with "Open Obsi links in the app" on, a YouTube video opens
 * in ObsiTube; everything else, and every link on a computer, opens as it is.
 */
export function linkToOpen(url: string, mobile: boolean, inApp: boolean): string {
	if (!mobile || !inApp || isObsiLink(url)) return url;
	return obsiTubeLink(url) ?? url;
}

/**
 * On a computer an Obsi app's own link opens nothing. A YouTube video at a second opens on YouTube at that second.
 * Null for an Obsi link with no web page (a film, an ObsiRead article). Any other link is given back as it is.
 */
export function webLink(url: string): string | null {
	const u = url.trim();
	const m = /^obsitube:\/\/watch\?(.*)$/i.exec(u);
	if (m) {
		const p = new URLSearchParams(m[1]);
		const v = p.get("v") ?? "";
		if (!/^[A-Za-z0-9_-]{6,20}$/.test(v)) return null;
		const t = parseInt(p.get("t") ?? "", 10);
		return "https://www.youtube.com/watch?v=" + v + (t > 0 ? "&t=" + t + "s" : "");
	}
	return isObsiLink(u) ? null : u;
}

/**
 * The link "Open the original" opens. On a phone, as linkToOpen says. On a computer an Obsi link becomes a web page:
 * its YouTube video, else the first web link of `fallbacks` (the note's source, the film on IMDb). Null: nothing to open.
 */
export function originalToOpen(url: string, mobile: boolean, inApp: boolean, fallbacks: string[] = []): string | null {
	if (mobile) return url ? linkToOpen(url, true, inApp) : (fallbacks.find((f) => /^https?:\/\//i.test(f)) ?? null);
	const web = url ? webLink(url) : null;
	if (web) return web;
	return fallbacks.find((f) => /^https?:\/\//i.test(f)) ?? null;
}

/**
 * A link that opens a web page scrolled to `text`, with the words marked: a text fragment, as ObsiRead writes them
 * (obsi-core NoteBuilder.quoteLink). Eight words or fewer go whole; longer text goes as its first and last four.
 * The page's own #part is dropped. `url` given back as it is when it is no web page or there are no words.
 */
export function textFragmentLink(url: string, text: string): string {
	const u = url.trim();
	if (!/^https?:\/\//i.test(u)) return u;
	const words = text.replace(/[=*_`]+/g, " ").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
	if (!words.length) return u;
	const enc = (s: string) => encodeURIComponent(s).replace(/-/g, "%2D").replace(/,/g, "%2C").replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
	const frag = words.length <= 8 ? enc(words.join(" ")) : enc(words.slice(0, 4).join(" ")) + "," + enc(words.slice(-4).join(" "));
	return u.split("#")[0] + "#:~:text=" + frag;
}

/** True when a link already goes to a part of its page by its words. */
export function hasTextFragment(url: string): boolean {
	return url.includes("#:~:text=");
}
