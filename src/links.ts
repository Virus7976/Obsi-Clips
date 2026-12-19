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
