// Knowledge records: reading them, keeping up with the vault, citing them, and asking about them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { citeLine, citeQuote, entityHubs, hubAt, entityKind, entriesOf, everythingAbout, isKnowledgePath, momentText, newestPerItem, parseRecord, sourceLabel, takeFor, whereOf, wikiLink, withoutKnownQuotes, type KRecord } from "../src/knowledge";
import { KnowledgeStore, type KnowledgeVault } from "../src/knowledgeStore";
import { keywords } from "../src/text";
import { answerKey, answersFrom, recentAnswers, askPrompt, Bm25, citedNumbers, docsOf, keepAnswer, looksLikeQuestion, lookup, resolveRef, retrieve, type Doc, type Hit, type SavedAnswer } from "../src/ask";

(globalThis as unknown as { window: typeof globalThis }).window ??= globalThis;

const BOOK = {
	v: 1,
	id: "kr_book000001",
	app: "read",
	itemKey: "read:sapiens",
	updatedAt: 1000,
	source: { kind: "book", title: "Sapiens", author: "Yuval Noah Harari", note: "Obsi/Read/Books/Sapiens", words: 98000, textHash: "x" },
	runs: [{ id: "r1", kind: "deep", service: "DeepSeek", in: 1, out: 2 }],
	parts: [
		{ i: 0, hash: "a", from: { ch: 0, off: 0, sec: null }, to: {}, heads: ["Chapter 1"], digest: "Foragers spread across the world and change it." },
		{ i: 3, hash: "b", from: { ch: 3, off: 0 }, heads: ["Chapter 4"], digest: "The agricultural revolution traps people in toil." },
	],
	summary: "A history of humankind from foragers to the modern age.",
	ideas: ["Shared myths let strangers cooperate"],
	claims: [
		{ c: "Wheat domesticated humans, not the other way round.", ev: "...", sup: "strong", part: 3, at: { ch: 3, off: 12345, sec: null } },
		{ c: "Money is the most universal system of mutual trust.", sup: "medium", part: 9, at: { ch: 9 } },
		{ c: 42 },
	],
	quotes: [
		{ t: "History's biggest fraud was the agricultural revolution.", why: "the book's sharpest line", part: 3, at: { ch: 3 } },
		{ t: "Darwin was right about this.", why: "", part: 0, at: { ch: 0 } },
	],
	entities: [
		{ n: "Charles Darwin", k: "person", al: ["Darwin"], about: "Naturalist whose theory frames the book.", parts: [0], m: 4, note: "People/Charles Darwin.md" },
		{ n: "Agricultural Revolution", k: "concept", al: [], about: "The move to farming about 10,000 years ago.", parts: [3], m: 9, note: "" },
	],
	sections: [{ t: "Part Two", at: { ch: 3 }, sum: "Farming changes everything." }],
	hl: { "hl-AB12": { take: "This is the book's core claim about farming.", links: [], ents: ["Agricultural Revolution"], context: "" } },
	tags: ["history", "#big ideas"],
	future: { anything: true },
};

const VIDEO = {
	v: 1,
	id: "kr_video00001",
	app: "tube",
	itemKey: "tube:dQw4w9WgXcQ",
	updatedAt: 2000,
	source: { kind: "video", title: "Breach talk", channel: "Sec Talks", videoId: "dQw4w9WgXcQ", note: "Obsi/Tube/Videos/Breach talk.md" },
	parts: [{ i: 0, from: { sec: 600 }, heads: ["Intro"], digest: "How the breach started." }],
	claims: [{ c: "Most breaches start with a phished password.", sup: "strong", part: 0, at: { sec: 760 } }],
	quotes: [{ t: "Nobody reads the logs.", why: "", part: 0, at: { sec: 125.4 } }],
	entities: [{ n: "Darwin", k: "person", al: ["Charles Darwin"], about: "Quoted on adaptation.", parts: [0], m: 1 }],
	sections: [],
	hl: {},
};

const rec = (o: object, path = "Obsi/Read/Knowledge/x.json") => parseRecord(JSON.stringify(o), path) as KRecord;

// ---------------------------------------------------------------------------
// Reading a file
// ---------------------------------------------------------------------------

test("a version 1 record is read and cut to what search needs", () => {
	const r = rec(BOOK);
	assert.equal(r.id, "kr_book000001");
	assert.equal(r.app, "read");
	assert.equal(r.source.note, "Obsi/Read/Books/Sapiens.md", "a note path gets .md");
	assert.equal(r.claims.length, 2, "a claim that is not text is dropped");
	assert.equal(r.parts[1].head, "Chapter 4");
	assert.deepEqual(r.parts[1].at, { ch: 3, off: 0 });
	assert.deepEqual(r.claims[0].at, { ch: 3, off: 12345 }, "a null second is left out");
	assert.equal(r.entities[0].al[0], "Darwin");
	assert.equal(r.hl["hl-ab12"].take, "This is the book's core claim about farming.", "block ids are lower case");
	assert.deepEqual(r.tags, ["history", "big-ideas"]);
	const keys = Object.keys(r);
	for (const k of ["runs", "future", "numbers", "dates", "defs", "questions"]) assert.ok(!keys.includes(k), k + " is not kept");
});

test("anything not a version 1 record is turned away", () => {
	assert.equal(parseRecord("{not json", "a.json"), null);
	assert.equal(parseRecord("[]", "a.json"), null);
	assert.equal(parseRecord(JSON.stringify({ ...BOOK, v: 2 }), "a.json"), null);
	assert.equal(parseRecord(JSON.stringify({ ...BOOK, v: "1" }), "a.json"), null);
	assert.equal(parseRecord(JSON.stringify({ ...BOOK, id: "" }), "a.json"), null);
});

test("wrong types are dropped, missing parts are empty, long lists are cut", () => {
	const r = rec({ v: 1, id: "k", source: "nope", parts: "x", claims: Array.from({ length: 99 }, (_, i) => ({ c: "claim " + i })), entities: [{ n: "" }, { n: "A", al: "B", parts: [1, "2", 3.5] }] }, "Obsi/Learn/Knowledge/k.json");
	assert.equal(r.source.title, "");
	assert.equal(r.app, "learn", "the folder says the app when the record does not");
	assert.deepEqual(r.parts, []);
	assert.equal(r.claims.length, 60);
	assert.equal(r.entities.length, 1);
	assert.deepEqual(r.entities[0].al, []);
	assert.deepEqual(r.entities[0].parts, [1]);
	assert.equal(r.entities[0].k, "concept");
});

test("only Obsi/<App>/Knowledge/<slug>.json is a knowledge file", () => {
	assert.ok(isKnowledgePath("Obsi/Read/Knowledge/sapiens.json"));
	assert.ok(!isKnowledgePath("Obsi/Read/Knowledge/sapiens.md"));
	assert.ok(!isKnowledgePath("Obsi/Read/Knowledge/sub/sapiens.json"));
	assert.ok(!isKnowledgePath("Notes/Knowledge/sapiens.json"));
});

test("two files of one item: the newest wins", () => {
	const old = rec({ ...BOOK, updatedAt: 5 }, "Obsi/Read/Knowledge/a.json");
	const fresh = rec({ ...BOOK, updatedAt: 9, summary: "new" }, "Obsi/Read/Knowledge/b.json");
	assert.deepEqual(newestPerItem([fresh, old]).map((r) => r.summary), ["new"]);
	assert.deepEqual(newestPerItem([old, fresh]).map((r) => r.summary), ["new"]);
});

// ---------------------------------------------------------------------------
// The loader
// ---------------------------------------------------------------------------

function fakeVault(files: Record<string, string>): KnowledgeVault & { files_: Record<string, string> } {
	return {
		files_: files,
		files: () => Object.keys(files).map((path) => ({ path, size: files[path].length })),
		read: (path) => Promise.resolve(path in files ? files[path] : null),
		size: (path) => (path in files ? files[path].length : -1),
	};
}

test("the loader reads every knowledge file and warns once for all broken ones", async () => {
	const warns: string[] = [];
	const v = fakeVault({
		"Obsi/Read/Knowledge/sapiens.json": JSON.stringify(BOOK),
		"Obsi/Tube/Knowledge/breach.json": JSON.stringify(VIDEO),
		"Obsi/Tube/Knowledge/broken.json": "{",
		"Obsi/Tube/Knowledge/v2.json": JSON.stringify({ ...VIDEO, v: 2 }),
		"Notes/other.json": JSON.stringify(BOOK),
	});
	let changes = 0;
	const k = new KnowledgeStore(v, () => changes++, () => 0, () => Promise.resolve(), (m) => warns.push(m));
	await k.load();
	assert.equal(k.size, 2);
	assert.equal(warns.length, 1);
	assert.match(warns[0], /skipped 2 knowledge files/);
	assert.equal(changes, 1);
	assert.equal(k.forNote("Obsi/Read/Books/Sapiens.md")?.id, "kr_book000001");
	assert.equal(k.byId("kr_video00001")?.source.title, "Breach talk");
	k.stop();
});

test("the loader gives way between slices", async () => {
	const files: Record<string, string> = {};
	for (let i = 0; i < 5; i++) files[`Obsi/Read/Knowledge/${i}.json`] = JSON.stringify({ ...BOOK, id: "k" + i, itemKey: "read:" + i });
	let t = 0;
	let pauses = 0;
	const k = new KnowledgeStore(fakeVault(files), () => undefined, () => (t += 5), () => {
		pauses++;
		return Promise.resolve();
	});
	await k.load();
	assert.equal(k.size, 5);
	assert.ok(pauses >= 2, "paused " + pauses);
	k.stop();
});

test("a changed, new, deleted or moved file updates only itself", async () => {
	const v = fakeVault({ "Obsi/Read/Knowledge/sapiens.json": JSON.stringify(BOOK) });
	const warns: string[] = [];
	const k = new KnowledgeStore(v, () => undefined, () => 0, () => Promise.resolve(), (m) => warns.push(m));
	await k.load();
	const before = k.version;
	v.files_["Obsi/Read/Knowledge/sapiens.json"] = JSON.stringify({ ...BOOK, updatedAt: 3000, summary: "Changed." });
	k.changed("Obsi/Read/Knowledge/sapiens.json");
	v.files_["Obsi/Tube/Knowledge/breach.json"] = JSON.stringify(VIDEO);
	k.changed("Obsi/Tube/Knowledge/breach.json");
	k.changed("Notes/ignored.json");
	await k.flush();
	assert.equal(k.size, 2);
	assert.equal(k.byId("kr_book000001")?.summary, "Changed.");
	assert.ok(k.version > before);
	// Moved: found under its new name only.
	v.files_["Obsi/Tube/Knowledge/breach2.json"] = v.files_["Obsi/Tube/Knowledge/breach.json"];
	delete v.files_["Obsi/Tube/Knowledge/breach.json"];
	k.renamed("Obsi/Tube/Knowledge/breach2.json", "Obsi/Tube/Knowledge/breach.json");
	await k.flush();
	assert.equal(k.byId("kr_video00001")?.path, "Obsi/Tube/Knowledge/breach2.json");
	// Broken by a half-written sync: dropped, one warning.
	v.files_["Obsi/Tube/Knowledge/breach2.json"] = "{";
	k.changed("Obsi/Tube/Knowledge/breach2.json");
	await k.flush();
	assert.equal(k.size, 1);
	assert.equal(warns.length, 1);
	k.removed("Obsi/Read/Knowledge/sapiens.json");
	assert.equal(k.size, 0);
	k.stop();
});

test("a file far over the apps' cap is not read", async () => {
	const big = JSON.stringify({ ...BOOK, summary: "x".repeat(200 * 1024) });
	const k = new KnowledgeStore(fakeVault({ "Obsi/Read/Knowledge/big.json": big }), () => undefined, () => 0, () => Promise.resolve(), () => undefined);
	await k.load();
	assert.equal(k.size, 0);
	k.stop();
});

// ---------------------------------------------------------------------------
// Where from, and citing
// ---------------------------------------------------------------------------

test("a book says its chapter, a video its time", () => {
	const book = rec(BOOK);
	const video = rec(VIDEO, "Obsi/Tube/Knowledge/b.json");
	assert.equal(whereOf(book, book.claims[0].at, 3), "ch. 4");
	assert.equal(whereOf(book, { ch: 9 }, 9), "ch. 10", "no part with a heading: the chapter number");
	assert.equal(whereOf(video, video.quotes[0].at, 0), "2:05");
	assert.equal(sourceLabel(book, "ch. 4"), "Sapiens · ch. 4");
	assert.equal(sourceLabel(video, "12:40"), "Breach talk · 12:40");
});

test("a video's time links to its second, as a highlight's time does", () => {
	const video = rec(VIDEO, "Obsi/Tube/Knowledge/b.json");
	assert.equal(momentText(video, { sec: 760 }), "[12:40](https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=760s)");
	const movie = rec({ ...VIDEO, source: { ...VIDEO.source, kind: "movie", videoId: "" }, itemKey: "tube:tt0113277" }, "Obsi/Tube/Knowledge/m.json");
	assert.equal(momentText(movie, { sec: 5025 }), "[1:23:45](obsitube://movie/tt0113277?t=5025)", "a film has no web page: the app's link");
	const lesson = rec({ ...VIDEO, app: "learn", source: { kind: "lesson", title: "L1" }, itemKey: "learn:abc 1" }, "Obsi/Learn/Knowledge/l.json");
	assert.equal(momentText(lesson, { sec: 61 }), "[1:01](obsilearn://open?id=abc%201&t=61)");
	const book = rec(BOOK);
	assert.equal(momentText(book, { ch: 3 }, 3), "ch. 4", "a book's place is words");
});

test("a quote cites on its own lines, a claim as a sentence, both with a link to the item note", () => {
	const link = wikiLink("Obsi/Read/Books/Sapiens.md", "Sapiens");
	assert.equal(link, "[[Obsi/Read/Books/Sapiens|Sapiens]]");
	assert.equal(citeQuote("Line one\nLine two", link, "ch. 4"), "> Line one\n> Line two\n>\n> [[Obsi/Read/Books/Sapiens|Sapiens]], ch. 4");
	assert.equal(citeLine("Wheat domesticated humans.", link, "ch. 4"), "Wheat domesticated humans. ([[Obsi/Read/Books/Sapiens|Sapiens]], ch. 4)");
	assert.equal(citeLine("Plain.", "", ""), "Plain.");
	assert.equal(wikiLink("", "Sapiens"), "Sapiens");
	assert.equal(wikiLink("Notes/A [b].md", "T|x"), "[[Notes/A [b]|Tx]]");
});

test("Find lists claims, quotes, part digests and section summaries", () => {
	const r = rec(BOOK);
	const kinds = entriesOf(r).map((e) => e.kind);
	assert.deepEqual(kinds, ["claim", "claim", "quote", "quote", "part", "part", "section"]);
	assert.equal(entriesOf(r).find((e) => e.kind === "section")?.where, "Part Two");
});

test("a quote that is one of your highlights from the same item shows once, as your clip", () => {
	const r = rec(BOOK);
	const left = withoutKnownQuotes(entriesOf(r), ["History’s biggest fraud was the Agricultural Revolution!"]);
	assert.ok(!left.some((e) => e.title.startsWith("History")));
	assert.equal(left.filter((e) => e.kind === "quote").length, 1);
	// A highlight inside a longer quote is the same one too; a short common phrase is not.
	assert.equal(withoutKnownQuotes(entriesOf(r), ["the agricultural revolution"]).filter((e) => e.kind === "quote").length, 1);
	assert.equal(withoutKnownQuotes(entriesOf(r), ["right"]).filter((e) => e.kind === "quote").length, 2);
	// Claims are never dropped.
	assert.equal(withoutKnownQuotes(entriesOf(r), ["Wheat domesticated humans, not the other way round."]).filter((e) => e.kind === "claim").length, 2);
});

test("a highlight's take comes from the record, with the entities it names", () => {
	const r = rec(BOOK);
	const t = takeFor(r, "HL-AB12");
	assert.equal(t?.take, "This is the book's core claim about farming.");
	assert.deepEqual(t?.ents.map((e) => e.n), ["Agricultural Revolution"]);
	assert.equal(takeFor(r, "hl-none"), null);
	assert.equal(entityKind("organization"), "organisation");
	assert.equal(entityKind("book"), "work");
	assert.equal(entityKind("theme"), "concept");
});

// ---------------------------------------------------------------------------
// Everything about X
// ---------------------------------------------------------------------------

test("one person named two ways in two items is one hub", () => {
	const hubs = entityHubs([rec(BOOK), rec(VIDEO, "Obsi/Tube/Knowledge/b.json")]);
	const darwin = hubs.find((h) => h.keys.includes("darwin"));
	assert.ok(darwin);
	assert.equal(darwin.mentions.length, 2);
	assert.equal(darwin.note, "People/Charles Darwin.md");
	assert.equal(darwin.about, "Naturalist whose theory frames the book.", "the fuller about line");
});

test("everything about a person: each item's about line and the quotes that name them", () => {
	const hubs = entityHubs([rec(BOOK), rec(VIDEO, "Obsi/Tube/Knowledge/b.json")]);
	const darwin = hubs.find((h) => h.keys.includes("darwin"));
	assert.ok(darwin);
	const groups = everythingAbout(darwin);
	assert.equal(groups.length, 2);
	const book = groups.find((g) => g.rec.id === "kr_book000001");
	assert.ok(book?.about?.title.startsWith("Charles Darwin: Naturalist"));
	assert.ok(book?.quotes.some((q) => q.title === "Darwin was right about this."));
	assert.ok(!book?.quotes.some((q) => q.title.startsWith("History")), "a quote from another part that does not name him is left out");
});

test("the name you point at: a selection names it, or the word under the cursor is part of its name", () => {
	const hubs = entityHubs([rec(BOOK), rec(VIDEO, "Obsi/Tube/Knowledge/b.json")]);
	assert.equal(hubAt(hubs, "what Darwin said", "", "")?.keys.includes("darwin"), true);
	assert.equal(hubAt(hubs, "", "As Darwin wrote, life changes.", "Darwin")?.keys.includes("darwin"), true);
	assert.equal(hubAt(hubs, "", "As Darwin wrote, life changes.", "wrote"), null, "a word that is no name");
	assert.equal(hubAt(hubs, "", "Darwin", "Da"), null, "too short a word");
	assert.equal(hubAt(hubs, "nothing known here", "", ""), null);
});

test("questions asked before: newest first, one per question", () => {
	const store: Record<string, SavedAnswer> = {
		a: { q: "Who is Darwin?", a: "1", s: [], t: 1 },
		b: { q: "who is darwin", a: "2", s: [], t: 3 },
		c: { q: "What is Sapiens about?", a: "3", s: [], t: 2 },
	};
	assert.deepEqual(recentAnswers(store).map((x) => x.a), ["2", "3"]);
	assert.equal(recentAnswers(store, 1).length, 1);
});

// ---------------------------------------------------------------------------
// Ask
// ---------------------------------------------------------------------------

test("a question reads like one", () => {
	assert.ok(looksLikeQuestion("who is charles darwin"));
	assert.ok(looksLikeQuestion("money and trust in sapiens?"));
	assert.ok(!looksLikeQuestion("who is"));
	assert.ok(!looksLikeQuestion("habits and identity"));
	assert.ok(!looksLikeQuestion("from:sapiens what is it"));
	assert.ok(!looksLikeQuestion("#tag what is this"));
});

const doc = (text: string, rec = "r"): Doc => ({ ref: { r: rec, k: "claim", i: 0 }, text, rec, label: rec });

test("BM25: a rare word counts more than a common one, and length does not win alone", () => {
	const docs = [doc("wheat farming changed humans", "a"), doc("farming farming farming everywhere", "b"), doc("money trust farming", "c"), doc("farming history long long long long long long long text about many other things", "d")];
	const bm = new Bm25(docs);
	const s = bm.scores(keywords("wheat farming"));
	const order = [...s.entries()].sort((x, y) => y[1] - x[1]).map(([n]) => docs[n].rec);
	assert.equal(order[0], "a", "the rare word wins");
	assert.ok((s.get(2) ?? 0) > (s.get(3) ?? 0), "a short doc beats a long one with the same word");
	assert.equal(bm.scores(["nothing"]).size, 0);
});

test("retrieve lifts what a named person (by alias) is about, and caps one item's share", () => {
	const recs = [rec(BOOK), rec(VIDEO, "Obsi/Tube/Knowledge/b.json")];
	const hubs = entityHubs(recs);
	const bm = new Bm25(docsOf(recs));
	const hits = retrieve("what did darwin think", bm, hubs, recs, 6, 2);
	assert.ok(hits.length > 0);
	assert.equal(hits[0].doc.ref.k, "entity", "his about line first");
	const per = new Map<string, number>();
	for (const h of hits) per.set(h.doc.rec, (per.get(h.doc.rec) ?? 0) + 1);
	assert.ok([...per.values()].every((n) => n <= 2));
	const farm = retrieve("why was farming a fraud", bm, hubs, recs);
	assert.ok(farm[0].doc.text.toLowerCase().includes("fraud"), farm[0].doc.text);
});

test("who, where and which questions with a clear hit need no AI", () => {
	const recs = [rec(BOOK), rec(VIDEO, "Obsi/Tube/Knowledge/b.json")];
	const hubs = entityHubs(recs);
	const who = lookup("Who is Darwin?", hubs, recs);
	assert.ok(who && !who.ai);
	assert.match(who.text, /^Charles Darwin: Naturalist whose theory frames the book\. \[1\] Also in Breach talk \[2\]\./);
	assert.equal(who.sources.length, 2);
	const which = lookup("Which book mentions Charles Darwin?", hubs, recs);
	assert.match(which?.text ?? "", /^Charles Darwin comes up in Sapiens \[1\] and Breach talk \[2\]\.$/);
	const where = lookup("where does the agricultural revolution come up", hubs, recs);
	assert.match(where?.text ?? "", /comes up in Sapiens \[1\]/);
	assert.equal(lookup("who wrote Sapiens", hubs, recs)?.text, "Sapiens is by Yuval Noah Harari [1].");
	assert.equal(lookup("What is Sapiens about?", hubs, recs)?.text, "A history of humankind from foragers to the modern age. [1]");
	assert.equal(lookup("why did farming spread so fast?", hubs, recs), null, "a why question goes to search and AI");
	assert.equal(lookup("who is Nobody Known?", hubs, recs), null);
});

test("only the best snippets go to AI, at most about 1,200 words, numbered", () => {
	const long = "word ".repeat(700).trim();
	const hits: Hit[] = [1, 2, 3].map((n) => ({ doc: { ref: { r: "r" + n, k: "claim", i: 0 }, text: long, rec: "r" + n, label: "Item " + n }, score: 3 - n }));
	const { user, used } = askPrompt("why?", hits);
	assert.equal(used.length, 1, "a second 700-word snippet would pass 1,200");
	assert.match(user, /^Question: why\?\n\nNotes:\n\[1\] \(Item 1\) word/);
	assert.deepEqual(citedNumbers("A [2] b [1] c [2] d [9]", 3), [2, 1]);
});

test("answers are kept by question and record version, and at most 200", () => {
	const r = rec(BOOK);
	const hits: Hit[] = [{ doc: doc("x", r.id), score: 1 }];
	const k1 = answerKey("Why farming?", hits, () => r);
	assert.equal(answerKey("why  farming", hits, () => r), k1, "case and punctuation aside");
	assert.notEqual(answerKey("Why farming?", hits, () => ({ ...r, updatedAt: 99 })), k1, "a record written again asks again");
	const store: Record<string, SavedAnswer> = {};
	for (let i = 0; i < 205; i++) keepAnswer(store, "k" + i, { q: "q", a: "a", s: [], t: i });
	assert.equal(Object.keys(store).length, 200);
	assert.ok(!("k0" in store) && "k204" in store, "the oldest go");
	const back = answersFrom({ good: { q: "q", a: "a", s: [{ r: "x", k: "claim", i: 0 }, { r: 1 }], t: 5 }, bad: { a: 1 }, list: [] });
	assert.deepEqual(Object.keys(back), ["good"]);
	assert.equal(back.good.s.length, 1);
	assert.deepEqual(answersFrom(null), {});
});

test("a kept answer's sources resolve to the record as it is now", () => {
	const r = rec(BOOK);
	const got = resolveRef({ r: r.id, k: "claim", i: 0 }, () => r);
	assert.equal(got?.label, "Sapiens · ch. 4");
	assert.equal(got?.entry.title, "Wheat domesticated humans, not the other way round.");
	assert.equal(resolveRef({ r: r.id, k: "claim", i: 40 }, () => r), null);
	assert.equal(resolveRef({ r: "gone", k: "claim", i: 0 }, () => undefined), null);
});
