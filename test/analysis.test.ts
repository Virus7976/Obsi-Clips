// Analyses, today's clips, links on a computer, and .obsi files: what Clips reads from the Obsi apps this round.
import { test } from "node:test";
import assert from "node:assert/strict";
import { analysisRole, kindOfFolder, linkTargets, parseAnalysis, plainWords } from "../src/analysis";
import { parseClips } from "../src/parse";
import { EMPTY_QUERY, groupHits, runQuery, splitSearch, type Clip, type Entity } from "../src/model";
import { dailyPicks, dayKey, reviewWeight } from "../src/review";
import { originalToOpen, webLink } from "../src/links";
import { blockIdOf, clock, noteName, obsiNote, obsiType, readObsi, zipEntry, type ObsiItem } from "../src/obsiFile";

// The shape obsi-core's AnalysisPlan.analysisNote writes.
const ANALYSIS = [
	"---",
	'title: "Breach (analysis)"',
	"type: analysis",
	"about: video",
	'item: "[[Breach talk]]"',
	'map: "[[Breach (map)]]"',
	"made-by: AI",
	"tags:",
	"  - ai-made",
	"  - analysis",
	"---",
	"",
	"# Breach (analysis)",
	"",
	"*Deep analysis of [[Breach talk]] · Map: [[Breach (map)]]*",
	"",
	"[[#Summary]] · [[#Key ideas]] · [[#Your highlights]]",
	"",
	"## Summary",
	"",
	"How [[Robert Hanssen|Hanssen]] spied for years, and how the **FBI** caught him.",
	"",
	"## Quotes",
	"",
	"> [!quote] [12:03](https://www.youtube.com/watch?v=abc&t=723s)",
	"> Secrets are a kind of debt.",
	"",
	"## People, places, works and ideas",
	"",
	"### People",
	"",
	"- [[Robert Hanssen]]: an FBI agent who sold secrets",
	"- [[Eric O'Neill|Eric]]: the clerk who watched him",
	"",
	"### Concepts",
	"",
	"- [[Tradecraft]]: the methods of spying",
	"",
	"## Your highlights",
	"",
	"> [!quote] 🟡 [15:35](https://www.youtube.com/watch?v=abc&t=935s)",
	"> ==Trust is the weapon.==",
	">",
	"> *Your note:* the key line",
	">",
	"> [[Breach talk#^hl-a1b2c3|In the note]]",
	"",
	"[[Robert Hanssen|Hanssen]] used the trust of his colleagues as cover, a classic of [[Tradecraft]].",
	"",
	"> [!quote] 🔴 [20:00](https://www.youtube.com/watch?v=abc&t=1200s)",
	"> ==Watch the watcher.==",
	">",
	"> [[Breach talk#^hl-d4e5f6|In the note]]",
	"",
	"## Questions to think about",
	"",
	"- Why did nobody notice?",
].join("\n");

test("an analysis note: its item, map, summary, people and ideas, and the take on each highlight", () => {
	const a = parseAnalysis(ANALYSIS);
	assert.equal(a.item, "Breach talk");
	assert.equal(a.map, "Breach (map)");
	assert.equal(a.summary, "How Hanssen spied for years, and how the FBI caught him.");
	assert.deepEqual(
		a.entities.map((e) => [e.target, e.name, e.kind]),
		[
			["Robert Hanssen", "Robert Hanssen", "person"],
			["Eric O'Neill", "Eric", "person"],
			["Tradecraft", "Tradecraft", "concept"],
		],
	);
	assert.equal(a.takes.length, 1, "a highlight with no take is left out");
	assert.equal(a.takes[0].block, "hl-a1b2c3");
	assert.equal(a.takes[0].note, "Breach talk");
	assert.equal(a.takes[0].take, "Hanssen used the trust of his colleagues as cover, a classic of Tradecraft.");
	assert.deepEqual(a.takes[0].links, ["Robert Hanssen", "Tradecraft"]);
});

test("links and plain words", () => {
	assert.deepEqual(linkTargets("[[A|x]] and [[B#Part]] and [[A]] and [[C#^hl-1|y]]"), ["A", "B"]);
	assert.equal(plainWords("**Bold** [[A|b]] [site](https://x)"), "Bold b site");
	assert.equal(kindOfFolder("Obsi/ObsiTube/People/Ada.md"), "person");
	assert.equal(kindOfFolder("Obsi/ObsiTube/Notes/Ada.md"), null);
});

test("analysis, map and entity notes are not clips; your own person note still is", () => {
	assert.deepEqual(parseClips(ANALYSIS), []);
	const map = ["---", "type: analysis-map", "made-by: AI", "---", "", "> [!quote] x", "> ==a quote in a map that is long==", ""].join("\n");
	assert.deepEqual(parseClips(map), []);
	const ent = ["---", "aliases: []", "tags:", "  - ai-made", "  - person", "type: person", "made-by: AI", "---", "# Ada", "", "## Mentioned in [[X (analysis)]] (2026-12-20)", "", "> [!quote] [1:00](link)", "> The engine weaves algebraic patterns.", ""].join("\n");
	assert.deepEqual(parseClips(ent), []);
	assert.equal(analysisRole("type: person\nmade-by: AI"), "entity");
	assert.equal(analysisRole("type: person"), null, "a person note you made yourself is yours");
	const mine = ["---", "type: person", "---", "I liked ==this line about the engine and its weaving==."].join("\n");
	assert.equal(parseClips(mine).length, 1);
});

function clip(id: string, about: Entity[] = [], take = "", extra: Partial<Clip> = {}): Clip {
	return {
		id,
		text: "Text of " + id,
		norm: "text of " + id,
		places: [{ path: (extra.source ?? "src") + ".md", line: 0, endLine: 0, blockId: "hl-" + id, format: "obsi", where: "", link: "", color: "", note: "", tags: [], writtenOver: false }],
		kind: "video",
		source: "src",
		author: "",
		url: "",
		clipped: Date.parse("2026-01-01"),
		tags: [],
		words: [],
		uses: [],
		analysis: take || about.length ? { take, about, note: "a.md", map: "" } : undefined,
		...extra,
	};
}

const ADA: Entity = { path: "Obsi/ObsiRead/People/Ada Lovelace.md", name: "Ada Lovelace", kind: "person" };
const ENGINE: Entity = { path: "Obsi/ObsiRead/Concepts/Analytical Engine.md", name: "Analytical Engine", kind: "concept" };

test("filter by person or idea, about: in the search, is:analysed, and group by person", () => {
	const clips = [clip("a", [ADA], "take a"), clip("b", [ADA, ENGINE], "take b"), clip("c"), clip("d", [ENGINE], "")];
	const ids = (q: Partial<typeof EMPTY_QUERY>) => runQuery(clips, {}, { ...EMPTY_QUERY, ...q }).map((h) => h.clip.id).sort();
	assert.deepEqual(ids({ about: [ADA.path] }), ["a", "b"]);
	assert.deepEqual(ids({ about: [ADA.path, ENGINE.path] }), ["b"]);
	assert.deepEqual(ids({ text: "about:lovelace" }), ["a", "b"]);
	assert.deepEqual(ids({ text: "about:analytical-engine" }), ["b", "d"]);
	assert.deepEqual(ids({ text: "is:analysed" }), ["a", "b"]);
	// The take and the names are searched too.
	assert.deepEqual(ids({ text: "take" }), ["a", "b"]);
	assert.deepEqual(splitSearch("about:ada hello").about, ["ada"]);
	const groups = groupHits(runQuery(clips, {}, EMPTY_QUERY), "about", (k) => k);
	const byLabel = Object.fromEntries(groups.map((g) => [g.label, g.hits.map((h) => h.clip.id).sort()]));
	assert.deepEqual(byLabel["Ada Lovelace"], ["a", "b"]);
	assert.deepEqual(byLabel["Analytical Engine"], ["b", "d"]);
	assert.deepEqual(byLabel["No analysis"], ["c"]);
});

test("is:today uses the picks the plugin gives", () => {
	const clips = [clip("a"), clip("b"), clip("c")];
	const got = runQuery(clips, {}, { ...EMPTY_QUERY, text: "is:today" }, Date.now(), { today: () => new Set(["b"]) });
	assert.deepEqual(got.map((h) => h.clip.id), ["b"]);
});

test("today's clips: the same all day, never a clip used lately, archived or just clipped", () => {
	const now = Date.parse("2026-12-23T10:00:00");
	const day = 86400000;
	const clips = Array.from({ length: 40 }, (_, i) => clip("c" + i, [], "", { source: "s" + (i % 8) }));
	const used = clip("used", [], "", { uses: [{ path: "x.md", how: "embed", since: now - 5 * day }] });
	const fresh = clip("fresh", [], "", { clipped: now - day });
	const arch = clip("arch");
	const all = [...clips, used, fresh, arch];
	const state = (id: string) => (id === "arch" ? { arch: 1 as const } : undefined);
	const a = dailyPicks(all, state, () => 0, 3, now);
	const b = dailyPicks(all, state, () => 0, 3, now + 3 * 3600000);
	assert.equal(a.length, 3);
	assert.deepEqual(a.map((c) => c.id), b.map((c) => c.id), "the same picks later that day");
	assert.equal(new Set(a.map((c) => c.places[0].path)).size, 3, "one per source while there are enough");
	assert.ok(!a.some((c) => ["used", "fresh", "arch"].includes(c.id)));
	const tomorrow = dailyPicks(all, state, () => 0, 3, now + day);
	assert.notDeepEqual(tomorrow.map((c) => c.id), a.map((c) => c.id), "new picks the next day");
	assert.equal(reviewWeight(used, undefined, () => 0, now), 0);
	assert.equal(reviewWeight(clip("put"), { put: now - 2 * day }, () => 0, now), 0, "put in from Clips lately");
	// An analysis that links people many clips share weighs more.
	const plain = reviewWeight(clip("p"), undefined, () => 0, now);
	const rich = reviewWeight(clip("r", [ADA, ENGINE], "a take"), undefined, () => 12, now);
	assert.ok(rich > plain * 2, `${rich} > 2 × ${plain}`);
	assert.equal(dayKey(now), "2026-12-23");
});

test("on a computer, an ObsiTube link opens YouTube at the same second; a film falls back to IMDb", () => {
	assert.equal(webLink("obsitube://watch?v=dQw4w9WgXcQ&t=935"), "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=935s");
	assert.equal(webLink("obsitube://watch?v=dQw4w9WgXcQ"), "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
	assert.equal(webLink("obsitube://movie/tt0401997?t=60"), null);
	assert.equal(webLink("https://example.com/a"), "https://example.com/a");
	assert.equal(originalToOpen("obsitube://movie/x?t=1", false, false, ["", "https://www.imdb.com/title/tt0401997/"]), "https://www.imdb.com/title/tt0401997/");
	assert.equal(originalToOpen("obsiread://open?id=9&w=120", false, false, ["https://site.example/post"]), "https://site.example/post");
	assert.equal(originalToOpen("obsiread://open?id=9", false, false, []), null);
	// On a phone the app's own link opens the app.
	assert.equal(originalToOpen("obsitube://movie/x?t=1", true, false, ["https://www.imdb.com/title/tt1/"]), "obsitube://movie/x?t=1");
	assert.equal(originalToOpen("", true, false, ["https://a.example"]), "https://a.example");
});

const ITEM: ObsiItem = {
	app: "obsitube",
	kind: "video",
	id: "dQw4w9WgXcQ",
	url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
	title: "Talk: on time / and #focus",
	author: "Some Channel",
	tags: ["talks", "focus area"],
	highlights: [
		{ id: "H-2", startSec: 962, endSec: 970, text: "Today is the only day.", color: 1, tags: ["time"], note: "So true", about: "He ends the talk here.", headline: "The close" },
		{ id: "H-1", startSec: 935.4, endSec: 940, text: "Tomorrow was never a day\nyou could live in.", color: 0 },
		{ id: "M-1", startSec: 3725, endSec: 3725, text: "", note: "the drums come in" },
		{ id: "P-1", startSec: -1, endSec: -1, text: "", picture: true },
	],
};

test("a .obsi item becomes a note in the apps' shape, and every highlight is a clip with its id and link", () => {
	const md = obsiNote(ITEM, "2026-12-23");
	assert.match(md, /^---\nobsi_id: dQw4w9WgXcQ\ntype: obsitube-video\n/);
	assert.match(md, /title: "Talk: on time \/ and #focus"/);
	assert.match(md, /tags:\n {2}- talks\n {2}- focus-area\n/);
	const clips = parseClips(md);
	assert.equal(clips.length, 3, "the picture with no words and no time is left out");
	const [first, second, moment] = clips;
	assert.equal(first.text, "Tomorrow was never a day you could live in.");
	assert.equal(first.where, "15:35");
	assert.equal(first.link, "obsitube://watch?v=dQw4w9WgXcQ&t=935");
	assert.equal(first.color, "yellow");
	assert.equal(first.blockId, blockIdOf("H-1"));
	assert.equal(second.color, "red");
	assert.equal(second.note, "So true");
	assert.deepEqual(second.tags, ["time"]);
	assert.equal(second.context, "The close. He ends the talk here.");
	assert.equal(second.blockId, "hl-h2");
	assert.equal(moment.format, "obsi-note");
	assert.equal(moment.where, "1:02:05");
	assert.equal(moment.text, "the drums come in");
	assert.equal(moment.blockId, "hl-m1");
	assert.equal(noteName(ITEM), "Talk on time and focus");
	assert.equal(clock(59), "0:59");
});

test("ObsiRead, ObsiLearn and films get their own types and links", () => {
	const read: ObsiItem = { app: "ObsiRead", kind: "article", id: "a/1", title: "A post", highlights: [{ id: "x1", text: "Words worth keeping.", w0: 120 }] };
	const md = obsiNote(read, "2026-12-23");
	assert.equal(obsiType(read), "obsiread-article");
	const [c] = parseClips(md);
	assert.equal(c.format, "obsiread");
	assert.equal(c.link, "obsiread://open?id=a%2F1&w=120");
	assert.equal(obsiType({ app: "obsiread", kind: "book", id: "b" }), "obsiread-book");
	assert.equal(obsiType({ app: "app.obsi.learn", kind: "lesson", id: "l" }), "obsilearn-lesson");
	const film: ObsiItem = { app: "obsitube", kind: "movie", id: "m9", highlights: [{ id: "q", startSec: 5025, text: "I'm the guy." }] };
	assert.equal(obsiType(film), "obsitube-movie");
	assert.equal(parseClips(obsiNote(film, "2026-12-23"))[0].link, "obsitube://movie/m9?t=5025");
});

/** A zip as Java's ZipOutputStream writes it: sizes after the data (bit 3), deflated, plus one stored file. */
async function javaZip(files: { name: string; data: Uint8Array; deflate: boolean }[]): Promise<ArrayBuffer> {
	const enc = new TextEncoder();
	const parts: Uint8Array[] = [];
	const central: Uint8Array[] = [];
	let at = 0;
	for (const f of files) {
		const body = f.deflate ? new Uint8Array(await new Response(new Blob([f.data]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer()) : f.data;
		const name = enc.encode(f.name);
		const local = new DataView(new ArrayBuffer(30));
		local.setUint32(0, 0x04034b50, true);
		local.setUint16(6, f.deflate ? 8 : 0, true);
		local.setUint16(8, f.deflate ? 8 : 0, true);
		local.setUint16(26, name.length, true);
		const desc = new DataView(new ArrayBuffer(16));
		desc.setUint32(0, 0x08074b50, true);
		desc.setUint32(8, body.length, true);
		desc.setUint32(12, f.data.length, true);
		const cen = new DataView(new ArrayBuffer(46));
		cen.setUint32(0, 0x02014b50, true);
		cen.setUint16(10, f.deflate ? 8 : 0, true);
		cen.setUint32(20, body.length, true);
		cen.setUint32(24, f.data.length, true);
		cen.setUint16(28, name.length, true);
		cen.setUint32(42, at, true);
		parts.push(new Uint8Array(local.buffer), name, body, new Uint8Array(desc.buffer));
		central.push(new Uint8Array(cen.buffer), name);
		at += 30 + name.length + body.length + 16;
	}
	const cenSize = central.reduce((n, p) => n + p.length, 0);
	const end = new DataView(new ArrayBuffer(22));
	end.setUint32(0, 0x06054b50, true);
	end.setUint16(8, files.length, true);
	end.setUint16(10, files.length, true);
	end.setUint32(12, cenSize, true);
	end.setUint32(16, at, true);
	const all = [...parts, ...central, new Uint8Array(end.buffer)];
	const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
	let k = 0;
	for (const p of all) {
		out.set(p, k);
		k += p.length;
	}
	return out.buffer;
}

test("a .obsi zip is read, deflated or stored, and anything else is refused", async () => {
	const json = new TextEncoder().encode(JSON.stringify(ITEM));
	const zip = await javaZip([
		{ name: "cover.jpg", data: new Uint8Array([1, 2, 3]), deflate: false },
		{ name: "obsi.json", data: json, deflate: true },
	]);
	const item = await readObsi(zip);
	assert.equal(item?.id, "dQw4w9WgXcQ");
	assert.equal(item?.highlights?.length, 4);
	assert.deepEqual([...((await zipEntry(zip, "cover.jpg")) ?? [])], [1, 2, 3]);
	assert.equal(await readObsi(new TextEncoder().encode("not a zip at all").buffer), null);
	const noId = await javaZip([{ name: "obsi.json", data: new TextEncoder().encode('{"app":"obsitube","kind":"video"}'), deflate: false }]);
	assert.equal(await readObsi(noId), null);
});
