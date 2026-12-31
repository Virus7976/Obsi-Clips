import { test } from "node:test";
import assert from "node:assert/strict";
import { paragraphAt, splitBlocks } from "../src/nearby/blocks";
import { NearIndex, type NoteInfo } from "../src/nearby/index";
import { displayName, firstPicture, kindOf, pictureOf, pictureTarget, sameWorkKey } from "../src/nearby/media";
import { clip, plain, stem, terms } from "../src/nearby/text";
import { parseObsiVocabulary, usedIn, WordIndex, wordFromNote } from "../src/nearby/words";
import { cleanSettings, DEFAULTS } from "../src/nearby/settings";

test("word endings: the forms of a word share one key", () => {
	for (const [a, b] of [
		["fears", "fear"],
		["feared", "fear"],
		["fearing", "fear"],
		["stopped", "stop"],
		["carries", "carry"],
		["carried", "carry"],
		["quickly", "quick"],
	]) assert.equal(stem(a), stem(b), `${a} / ${b}`);
	assert.notEqual(stem("fall"), stem("fail"));
	assert.equal(stem("less"), "less");
});

test("plain text: links show their text, marks and ids go, small words are not keys", () => {
	assert.equal(plain("In [[Films/The Accountant (2016)|The Accountant]] he ==never== ran. ^abc"), "In The Accountant he never ran.");
	assert.equal(plain("See [[Bourne]] and [this](https://x.y) #fear"), "See Bourne and this fear");
	assert.equal(plain("![[poster.jpg]] Hi"), "Hi");
	assert.deepEqual(terms("The fear of the dark"), ["fear", "dark"]);
	assert.equal(clip("one two three four five", 12), "one two…");
});

test("a note in pieces: paragraphs, quotes, callouts and list items, with their heading and block id", () => {
	const md = [
		"---",
		"type: film",
		"---",
		"# Fear",
		"Fear makes you slow when you need to be fast.",
		"It also makes you rush.",
		"",
		"> Courage is not the absence of fear but the triumph over it. ^q1",
		"> [!context] Context",
		"> Said in the first scene of the film.",
		"",
		"- Freeze when you are afraid of the dark",
		"- Run away from the danger fast",
		"```",
		"code that is never a piece of text",
		"```",
		"## Other",
		"Short.",
	].join("\n");
	const b = splitBlocks(md);
	assert.deepEqual(
		b.map((x) => [x.kind, x.heading, x.line]),
		[
			["text", "Fear", 4],
			["quote", "Fear", 7],
			["callout", "Fear", 8],
			["item", "Fear", 11],
			["item", "Fear", 12],
		],
	);
	assert.equal(b[1].blockId, "q1");
	assert.equal(b[1].text, "Courage is not the absence of fear but the triumph over it.");
	assert.ok(!b.some((x) => x.text.includes("code")));
});

test("the paragraph at the cursor; a short one takes the one before it too", () => {
	const lines = ["# H", "First paragraph has many words in it so it stands alone here.", "", "Short one.", "", "Next"];
	assert.equal(paragraphAt(lines, 1).text, lines[1]);
	const short = paragraphAt(lines, 3);
	assert.ok(short.text.includes("First paragraph") && short.text.includes("Short one."));
	// On the empty line just after a paragraph: that paragraph.
	assert.ok(paragraphAt(lines, 4).text.includes("Short one."));
});

test("what a note is: from its properties, tags, source and folder", () => {
	assert.equal(kindOf({ type: "film" }, [], "x.md"), "film");
	assert.equal(kindOf({ type: "tv" }, [], "x.md"), "show");
	assert.equal(kindOf({ categories: ["[[Books]]"] }, [], "x.md"), "book");
	assert.equal(kindOf({}, ["#media/podcast"], "x.md"), "podcast");
	assert.equal(kindOf({ source: "https://www.youtube.com/watch?v=1" }, [], "x.md"), "video");
	assert.equal(kindOf({}, [], "Obsi/ObsiTube/Talk.md"), "video");
	assert.equal(kindOf({}, [], "Clippings/Post.md"), "article");
	assert.equal(kindOf({ type: "idea" }, ["#school"], "Notes/Thought.md"), "note");
	assert.equal(pictureOf({ Poster: "https://image.tmdb.org/a.jpg" }), "https://image.tmdb.org/a.jpg");
	assert.equal(pictureOf({ cover: "[[covers/dune.jpg]]" }), "[[covers/dune.jpg]]");
	assert.deepEqual(pictureTarget("[[covers/dune.jpg|100]]"), { link: "covers/dune.jpg" });
	assert.deepEqual(pictureTarget("https://x.y/a.png"), { url: "https://x.y/a.png" });
	assert.equal(firstPicture("text ![[a.png|200]] and ![x](https://y.z/b.jpg)"), "a.png");
});

const note = (path: string, kind: NoteInfo["kind"] = "note", aliases: string[] = []): NoteInfo => ({
	path,
	title: path.replace(/^.*\//, "").replace(/\.md$/, ""),
	kind,
	picture: "",
	aliases,
	tags: [],
});

function vault(): NearIndex {
	const ix = new NearIndex();
	ix.set(note("Films/The Accountant (2016).md", "film"), splitBlocks("Christian Wolff keeps a strict routine. He can leave his house with no trace in minutes."));
	ix.set(note("Films/The Sixth Sense.md", "film"), splitBlocks("> I see dead people. ^q\n\nCole is afraid all the time, and his fear makes him hide from everyone."));
	ix.set(note("Books/Dune.md", "book"), splitBlocks("> Fear is the mind-killer. Fear is the little death that brings total obliteration.\n\nThe litany against fear."));
	ix.set(note("Notes/Pasta.md"), splitBlocks("Boil the water with salt. Cook the pasta for nine minutes, then add the sauce."));
	ix.set(note("Notes/Writing now.md"), splitBlocks("Fear slows you down. Fear and afraid and fear again."));
	for (let i = 0; i < 30; i++) ix.set(note(`Daily/2026-11-${String(i + 1).padStart(2, "0")}.md`), splitBlocks(`Went to school and did homework number ${i}. Played games after dinner with friends.`));
	return ix;
}

test("a named film comes first, notes on the same idea next, an unrelated note never", () => {
	const ix = vault();
	const hits = ix.query({ text: "When you are afraid, fear slows you down. In The Accountant he was never caught.", from: "Notes/Writing now.md", limit: 6 });
	const paths = hits.map((h) => h.note.path);
	assert.equal(paths[0], "Films/The Accountant (2016).md");
	assert.ok(hits[0].named && hits[0].why[0] === "You named it");
	assert.ok(paths.includes("Books/Dune.md") && paths.includes("Films/The Sixth Sense.md"), paths.join());
	assert.ok(!paths.includes("Notes/Pasta.md"));
	assert.ok(!paths.includes("Notes/Writing now.md"), "the note you write is never shown");
	assert.ok(!paths.some((p) => p.startsWith("Daily/")));
	const dune = hits.find((h) => h.note.path === "Books/Dune.md")!;
	assert.ok(dune.why.includes("fear"));
	assert.equal(dune.block?.kind, "quote");
});

test("a linked note counts as named; the kind filter and removing a note work", () => {
	const ix = vault();
	const linked = ix.query({ text: "Something about a mind killer and fear.", linked: ["Films/The Sixth Sense.md"], limit: 6 });
	assert.equal(linked[0].note.path, "Films/The Sixth Sense.md");
	const books = ix.query({ text: "fear and being afraid", kinds: new Set(["book"]), limit: 6 });
	assert.deepEqual(books.map((h) => h.note.kind), ["book"]);
	ix.remove("Books/Dune.md");
	assert.ok(!ix.query({ text: "fear and being afraid", limit: 6 }).some((h) => h.note.path === "Books/Dune.md"));
});

test("one shared common word is chance, not a match", () => {
	const ix = vault();
	assert.deepEqual(ix.query({ text: "My friends came over and we talked about cars, houses, music and travel plans.", limit: 6 }).map((h) => h.note.path), []);
});

test("search: a note whose name has the words comes first", () => {
	const ix = vault();
	const hits = ix.query({ text: "sixth sense", search: true, limit: 10 });
	assert.equal(hits[0].note.path, "Films/The Sixth Sense.md");
});

test("meaning: a piece close in meaning shows even with no shared word", () => {
	const ix = new NearIndex();
	ix.set(note("A.md"), splitBlocks("Terror grips the hero before the battle begins at night."));
	ix.set(note("B.md"), splitBlocks("Boil the water with salt and cook the pasta."));
	// Two made-up directions: A points with the paragraph, B away from it.
	const dim = 4;
	const along = new Int8Array([127, 0, 0, 0]);
	const away = new Int8Array([0, 127, 0, 0]);
	let i = 0;
	for (const m of ix.missingMeaning()) ix.setMeaning(m.key, i++ === 0 ? along : away);
	const q = new Float32Array(dim);
	q[0] = 1;
	const hits = ix.query({ text: "Being scared makes you freeze.", meaning: q, near: 0.4, limit: 6 });
	assert.deepEqual(hits.map((h) => h.note.path), ["A.md"]);
	assert.deepEqual(hits[0].why, ["close in meaning"]);
});

test("words: ranked by what they mean, a word already used is marked and goes last", () => {
	const w = new WordIndex();
	w.set([
		{ id: "pallor", word: "pallor", meaning: "a pale look of the face, from fear or illness", context: "", source: "" },
		{ id: "gustation", word: "gustation", meaning: "the act of tasting food", context: "", source: "" },
		{ id: "elacrity", word: "alacrity", meaning: "brisk and cheerful readiness", context: "He moved with alacrity.", source: "Bourne" },
	]);
	const r = w.rank("His fear showed. He moved with alacrity out of the house.", null);
	assert.equal(r[0].word.word, "pallor");
	assert.ok(!r.some((x) => x.word.word === "gustation"));
	const used = r.find((x) => x.word.word === "alacrity");
	assert.ok(used?.used);
	assert.equal(r[r.length - 1].word.word, "alacrity");
	assert.ok(usedIn("carry", new Set(["carry"].map(stem))));
	assert.ok(usedIn("carry", new Set([stem("carried")])));
});

test("Obsi word files: newest change wins, removed and known words go, cards are not words", () => {
	const a = JSON.stringify({ items: { pallor: { at: 1, data: { word: "pallor", meaning: "old" } }, gone: { at: 1, data: { word: "gone" } }, card1: { at: 1, data: { word: "Paris is…", kind: "card" } } } });
	const b = JSON.stringify({ items: { pallor: { at: 2, data: { word: "pallor", meaning: "new" } }, known: { at: 1, data: { word: "known", status: "mastered" } } }, gone: { gone: 5 } });
	const words = parseObsiVocabulary([a, b, "not json"], false);
	assert.deepEqual(words.map((w) => [w.word, w.meaning]), [["pallor", "new"]]);
	assert.equal(parseObsiVocabulary([b], true).length, 2);
	const n = wordFromNote("W/vagary.md", "vagary", "---\ntags: word\n---\n# vagary\nAn odd change in a situation.\n", { tags: "word" });
	assert.equal(n.meaning, "An odd change in a situation.");
});

test("settings: missing or wrong values go back to the defaults", () => {
	assert.deepEqual(cleanSettings(undefined), DEFAULTS);
	const s = cleanSettings({ cards: 99, wait: -1, skip: ["/Templates/", 3], near: "far", wordTag: "#vocab" });
	assert.equal(s.cards, 12);
	assert.equal(s.wait, 0.5);
	assert.deepEqual(s.skip, ["Templates"]);
	assert.equal(s.near, "some");
	assert.equal(s.wordTag, "vocab");
});

test("copies of one note show once; a named note with no fitting piece still shows its first piece", () => {
	const ix = new NearIndex();
	const text = "Fear is the mind-killer and fear brings total obliteration to the one who is afraid.";
	ix.set(note("Clips/1984_v1.md"), splitBlocks(text));
	ix.set(note("Clips/1984_v2.md"), splitBlocks(text));
	ix.set(note("Films/Heat.md", "film"), splitBlocks("A crew of thieves plans one last job in Los Angeles."));
	const hits = ix.query({ text: "Being afraid, fear made me freeze. I watched Heat last night.", limit: 6 });
	assert.deepEqual(hits.map((h) => h.note.path), ["Films/Heat.md", "Clips/1984_v1.md"]);
	assert.ok(hits[0].block?.text.startsWith("A crew"));
});

test("names to show, and kinds from app types", () => {
	assert.equal(displayName("2026-12-23_clipping_andrew-tate-s-big-talk_v1", {}), "Andrew tate's big talk");
	assert.equal(displayName("The Accountant (2016)", { title: "The Accountant", year: 2016 }), "The Accountant (2016)");
	assert.equal(displayName("Plain note", undefined), "Plain note");
	assert.equal(kindOf({ type: "obsitube-video" }, [], "x.md"), "video");
	assert.equal(kindOf({ type: "obsitube-movie" }, [], "x.md"), "film");
	assert.equal(kindOf({}, [], "Obsi/ObsiRead/Book.md"), "book");
	assert.equal(kindOf({ url: "https://site.com/a" }, [], "Obsi/ObsiRead/Post.md"), "article");
	assert.equal(sameWorkKey("The Accountant (2016)"), sameWorkKey("accountant"));
});

test("two notes about one film are one row with the pieces of both", () => {
	const ix = new NearIndex();
	ix.set({ ...note("Movies/The Accountant (2016).md", "film"), name: "The Accountant (2016)" }, splitBlocks("I rated it five stars, my favorite film about a quiet accountant."));
	ix.set({ ...note("Obsi/ObsiTube/Movies/The Accountant (2016).md", "film"), name: "The Accountant (2016)" }, splitBlocks("> Life is a series of choices. People are afraid of you because you are different."));
	const hits = ix.query({ text: "Being afraid and different. In The Accountant he was never caught.", limit: 6 });
	assert.equal(hits.length, 1);
	assert.equal(hits[0].also.length, 1);
	assert.equal([hits[0].block, ...hits[0].more].length, 2);
});
