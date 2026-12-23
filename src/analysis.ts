// Reads the notes an Obsi app writes when it analyses a video, article or book with AI. No Obsidian parts.
//
// One analysis is a small web of notes (see obsi-core ai/AnalysisPlan.kt):
// - `<Title> (analysis).md`, type analysis: a summary, then under "## Your highlights" each highlight as a
//   > [!quote] callout with a link back to it ([[Item#^hl-id|In the note]]) and what AI makes of it (its take) after;
//   under "## People, places, works and ideas" a list per kind: - [[Note|Name]]: about.
// - `<Title> (map).md`, type analysis-map, links it all from one place.
// - a note per person, place, work, organisation and concept, type person / place / … and made-by AI.
// These notes quote the source, so Clips must never read them as your clips.

export type EntityKind = "person" | "place" | "work" | "organisation" | "concept";
export const ENTITY_KINDS: { id: EntityKind; name: string; head: string }[] = [
	{ id: "person", name: "Person", head: "People" },
	{ id: "place", name: "Place", head: "Places" },
	{ id: "work", name: "Work", head: "Works" },
	{ id: "organisation", name: "Organisation", head: "Organisations" },
	{ id: "concept", name: "Idea", head: "Concepts" },
];
const KIND_IDS = new Set<string>(ENTITY_KINDS.map((k) => k.id));
const KIND_BY_HEAD = new Map(ENTITY_KINDS.map((k) => [k.head.toLowerCase(), k.id]));

export function isEntityKind(v: unknown): v is EntityKind {
	return typeof v === "string" && KIND_IDS.has(v);
}

/** The kind a folder name stands for ("People" is person), or null. */
export function kindOfFolder(path: string): EntityKind | null {
	const parts = path.split("/");
	return KIND_BY_HEAD.get((parts[parts.length - 2] ?? "").toLowerCase()) ?? null;
}

/** What the frontmatter lines (without the --- lines) say this note is: an analysis, its map, an entity note, or none. */
export function analysisRole(fm: string): "analysis" | "map" | "entity" | null {
	const type = /^type:\s*["']?([\w-]+)/m.exec(fm)?.[1]?.toLowerCase() ?? "";
	if (type === "analysis") return "analysis";
	if (type === "analysis-map") return "map";
	if (KIND_IDS.has(type) && (/^made-by:\s*["']?AI\b/im.test(fm) || /^\s*-\s*ai-made\s*$/m.test(fm) || /^tags:.*\bai-made\b/m.test(fm))) return "entity";
	return null;
}

export interface AnalysisTake {
	/** The block id of the highlight, lowercase, like "hl-abc123". */
	block: string;
	/** The note the highlight is in, as linked: "Item note". */
	note: string;
	/** What AI makes of it, with links as their words. */
	take: string;
	/** What its links point to, the note names without #heading. */
	links: string[];
}

export interface AnalysisEntity {
	name: string;
	/** The note it links to. */
	target: string;
	kind: EntityKind;
	about: string;
}

export interface ParsedAnalysis {
	/** The item note, from the frontmatter's item: "[[Note]]". "" when none. */
	item: string;
	/** The map note, from map: "[[Note]]". */
	map: string;
	summary: string;
	takes: AnalysisTake[];
	entities: AnalysisEntity[];
}

const LINK = /\[\[([^\]|#\n]*)(#[^\]|\n]*)?(?:\|([^\]\n]*))?\]\]/g;

/** "[[Note]]" or "[[Note|x]]" in a property value: the note name. */
function linkTarget(v: string): string {
	const m = /\[\[([^\]|#\n]+)/.exec(v);
	return (m ? m[1] : v.replace(/^["']|["']$/g, "")).trim();
}

/** Markdown links made plain words: [[A|b]] is b, [[A]] is A, **x** is x. */
export function plainWords(md: string): string {
	return md
		.replace(LINK, (_m, t: string, _h: string, shown?: string) => (shown ?? t).trim())
		.replace(/\[([^\]\n]*)\]\([^)\n]*\)/g, "$1")
		.replace(/\*{1,3}([^*\n]+)\*{1,3}/g, "$1")
		.replace(/\s+/g, " ")
		.trim();
}

/** Every [[link]] target in some markdown, without #heading, once each. */
export function linkTargets(md: string): string[] {
	const out: string[] = [];
	for (const m of md.matchAll(LINK)) {
		const t = m[1].trim();
		if (t && !m[2]?.startsWith("#^") && !out.includes(t)) out.push(t);
	}
	return out;
}

export function parseAnalysis(body: string): ParsedAnalysis {
	const lines = body.split(/\r?\n/);
	let i = 0;
	let fm = "";
	if (lines[0]?.trim() === "---") {
		const end = lines.findIndex((l, k) => k > 0 && l.trim() === "---");
		if (end > 0) {
			fm = lines.slice(1, end).join("\n");
			i = end + 1;
		}
	}
	const prop = (k: string) => new RegExp(`^${k}:\\s*(.*)$`, "m").exec(fm)?.[1]?.trim() ?? "";
	const out: ParsedAnalysis = { item: linkTarget(prop("item")), map: linkTarget(prop("map")), summary: "", takes: [], entities: [] };

	let section = "";
	let kind: EntityKind | null = null;
	while (i < lines.length) {
		const line = lines[i];
		const h2 = /^##\s+(.*)$/.exec(line);
		if (h2 && !line.startsWith("###")) {
			section = h2[1].trim().toLowerCase();
			kind = null;
			i++;
			continue;
		}
		if (section === "summary" && line.trim() && !out.summary) {
			const para: string[] = [];
			while (i < lines.length && lines[i].trim() && !/^#/.test(lines[i])) para.push(lines[i++]);
			out.summary = plainWords(para.join(" "));
			continue;
		}
		if (section.startsWith("people, places")) {
			const h3 = /^###\s+(.*)$/.exec(line);
			if (h3) kind = KIND_BY_HEAD.get(h3[1].trim().toLowerCase()) ?? null;
			else if (kind) {
				const m = /^-\s+\[\[([^\]|#\n]+)(?:\|([^\]\n]*))?\]\](?::\s*(.*))?$/.exec(line.trim());
				if (m) out.entities.push({ target: m[1].trim(), name: (m[2] ?? m[1]).trim(), kind, about: plainWords(m[3] ?? "") });
			}
			i++;
			continue;
		}
		if (section === "your highlights" && /^>\s?\[!quote\]/i.test(line)) {
			const callout: string[] = [];
			while (i < lines.length && /^>/.test(lines[i])) callout.push(lines[i++]);
			let block = "";
			let note = "";
			for (const l of callout) {
				const back = /\[\[([^\]|#\n]*)#\^(hl-[A-Za-z0-9-]+)/.exec(l);
				if (back) {
					note = back[1].trim();
					block = back[2].toLowerCase();
				}
			}
			// The take: the paragraphs after the callout, up to the next highlight or heading.
			const take: string[] = [];
			while (i < lines.length && !/^>\s?\[!/.test(lines[i]) && !/^#{1,6}\s/.test(lines[i])) take.push(lines[i++]);
			const md = take.join("\n").trim();
			if (block && md) out.takes.push({ block, note, take: plainWords(md), links: linkTargets(md) });
			continue;
		}
		i++;
	}
	return out;
}
