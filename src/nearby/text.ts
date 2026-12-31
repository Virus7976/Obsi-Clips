// Words out of Markdown, for matching: plain text, small words left out, and simple endings cut off so "fears",
// "feared" and "fear" match. Only rules, no dictionary. No Obsidian parts, so it can be tested on its own.

const STOP = new Set(
	(
		"a about above after again against all almost also am an and any are aren't as at be because been before being below between both but by can can't " +
		"cannot could couldn't did didn't do does doesn't doing don't down during each even ever every few for from further get gets got had hadn't has hasn't have " +
		"haven't having he he'd he'll he's her here here's hers herself him himself his how how's however i i'd i'll i'm i've if in into is isn't it it's its itself " +
		"just let's like made make makes many may me might more most much must mustn't my myself never no nor not now of off often on once one only or other ought our " +
		"ours ourselves out over own really same say said says shan't she she'd she'll she's should shouldn't so some still such than that that's the their theirs " +
		"them themselves then there there's these they they'd they'll they're they've thing things this those though through thus to too under until up upon us very " +
		"was wasn't we we'd we'll we're we've were weren't what what's when when's where where's whether which while who who's whom why why's will with within " +
		"without won't would wouldn't yet you you'd you'll you're you've your yours yourself yourselves also another around back way well went go goes going come " +
		"came know knew see saw seen take took want wanted use used using new old first last long little lot lots maybe quite rather since something someone "
	).split(/\s+/).filter(Boolean),
);

/** Markdown down to plain words: links to their shown text, marks, ids, comments and pictures taken off. */
export function plain(md: string): string {
	return md
		.replace(/%%[\s\S]*?%%/g, " ")
		.replace(/<!--[\s\S]*?-->/g, " ")
		.replace(/!\[\[[^\]]*\]\]/g, " ")
		.replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
		.replace(/\[\[([^\]|#]*)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]/g, (_m, target: string, alias?: string) => alias ?? target.split("/").pop() ?? "")
		.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/<[^>]+>/g, " ")
		.replace(/\^[A-Za-z0-9-]+\s*$/gm, " ")
		.replace(/^\s*>\s*\[![^\]]*\][+-]?/gm, " ")
		.replace(/^\s*>+\s?/gm, "")
		.replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[.\]\s+)?/gm, "")
		.replace(/^#+\s+/gm, "")
		.replace(/(\*\*|__|==|~~|`)/g, "")
		.replace(/(^|\s)[*_]([^*_\n]+)[*_](?=\s|[.,;:!?)]|$)/g, "$1$2")
		.replace(/(^|\s)#([\p{L}\p{N}_/-]+)/gu, "$1$2")
		.replace(/\s+/g, " ")
		.trim();
}

/** A word with its ending cut off: "fears", "feared", "fearing" all give "fear". */
export function stem(word: string): string {
	let w = word.toLowerCase().replace(/[’]/g, "'").replace(/'s$/, "").replace(/'/g, "");
	if (w.length <= 3) return w;
	if (w.endsWith("ies") && w.length > 4) w = w.slice(0, -3) + "y";
	else if (/(ss|us|is)$/.test(w)) {
		/* "less", "virus", "basis" keep their s */
	} else if (/(xes|ches|shes|sses|zes)$/.test(w)) w = w.slice(0, -2);
	else if (w.endsWith("s")) w = w.slice(0, -1);
	if (w.endsWith("ing") && w.length > 5) w = undouble(w.slice(0, -3));
	else if (w.endsWith("ied") && w.length > 4) w = w.slice(0, -3) + "y";
	else if (w.endsWith("ed") && w.length > 4) w = undouble(w.slice(0, -2));
	if (w.endsWith("ly") && w.length > 5) w = w.slice(0, -2);
	// No "-ment" or "-ness" rule: "basement" is not "base".
	if (w.endsWith("e") && w.length > 4) w = w.slice(0, -1);
	return w;
}

/** "stopp" from "stopped" back to "stop"; "fall" keeps its double l. */
function undouble(w: string): string {
	return /([bdfgmnprt])\1$/.test(w) ? w.slice(0, -1) : w;
}

/** The words of plain text, as they are written: letters, digits and inner apostrophes. */
export function words(text: string): string[] {
	return text.match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu) ?? [];
}

export function isStop(word: string): boolean {
	return STOP.has(word.toLowerCase().replace(/[’]/g, "'"));
}

/** A word worth matching: not a small common word, at least 3 letters, not a bare number. */
export function counts(word: string): boolean {
	return word.length >= 3 && !isStop(word) && !/^\d+$/.test(word);
}

/** The matching keys of plain text, in order, with repeats. */
export function terms(text: string): string[] {
	const out: string[] = [];
	for (const w of words(text)) if (counts(w)) out.push(stem(w));
	return out;
}

/** Each key with the first way it was written, for "why it shows": "fear" → "fears". */
export function surfaces(text: string): Map<string, string> {
	const out = new Map<string, string>();
	for (const w of words(text)) {
		if (!counts(w)) continue;
		const k = stem(w);
		if (!out.has(k)) out.set(k, w.toLowerCase());
	}
	return out;
}

/** Text cut to about n letters at a word, with "…" when cut. */
export function clip(text: string, n: number): string {
	const t = text.replace(/\s+/g, " ").trim();
	if (t.length <= n) return t;
	const cut = t.slice(0, n);
	const at = cut.lastIndexOf(" ");
	return (at > n * 0.5 ? cut.slice(0, at) : cut).replace(/[\s,;:.-]+$/, "") + "…";
}
