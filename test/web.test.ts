import { test } from "node:test";
import assert from "node:assert/strict";
import { parseClips } from "../src/parse";
import { textFragmentLink } from "../src/links";
import { colourLabel, colourOfMarkTag, findColour, mergeWords, parseKeyNote, recolourLines, isKeyNote } from "../src/colours";
import { toClipNote, unmark } from "../src/webclip";
import { kindOf } from "../src/model";

const FM = '---\ntitle: "Deep work"\nsource: "https://ex.com/post#top"\nauthor:\n  - "[[Cal]]"\ncreated: 2026-12-20\ntags:\n  - clippings\n---\n';

test("text fragment links are made the way ObsiRead makes them", () => {
	assert.equal(textFragmentLink("https://e.com/p#x", "one two three"), "https://e.com/p#:~:text=one%20two%20three");
	assert.equal(textFragmentLink("https://e.com/p", "one two three four five six seven eight nine ten"), "https://e.com/p#:~:text=one%20two%20three%20four,seven%20eight%20nine%20ten");
	assert.equal(textFragmentLink("https://e.com/p", "well-known, a"), "https://e.com/p#:~:text=well%2Dknown%2C%20a");
	assert.equal(textFragmentLink("obsiread://x", "a b"), "obsiread://x");
});

test("Web Clipper marks in the page are clips of any length, with a link to their words and their heading", () => {
	const body = FM + "# Deep work\n\n## Rules\n\nWork ==deeply== every day. Then ==rest well==.\n";
	const got = parseClips(body);
	assert.deepEqual(got.map((c) => [c.text, c.format, c.where]), [["deeply", "web", "Rules"], ["rest well", "web", "Rules"]]);
	assert.equal(got[0].link, "https://ex.com/post#:~:text=deeply");
});

test("a Web Clipper mark split by bold is one clip", () => {
	const got = parseClips(FM + "Text ==the start of it ==**==bold middle==**== and the end== here.\n");
	assert.deepEqual(got.map((c) => c.text), ["the start of it bold middle and the end"]);
});

test("outside a web page, marks keep the shortest-clip rule and are not joined", () => {
	const got = parseClips("Text ==one== and ==two words== and ==three words here==.\n");
	assert.deepEqual(got.map((c) => [c.text, c.format]), [["three words here", "mark"]]);
});

test("<mark> spans are clips, with their colour", () => {
	const got = parseClips(FM + 'Some <mark style="background: #ff6b6b">red marked words</mark> and <mark>plain ones here</mark>.\n');
	assert.deepEqual(got.map((c) => [c.text, c.color]), [["red marked words", "red"], ["plain ones here", ""]]);
});

test("Web Clipper's own highlights list is web clips, not book clips", () => {
	const body = FM + "## Highlights\n\n- The first highlighted thing\n- 🔴 A second one\n";
	const got = parseClips(body);
	assert.deepEqual(got.map((c) => [c.text, c.format, c.color]), [["The first highlighted thing", "web", ""], ["A second one", "web", "red"]]);
	assert.equal(kindOf("Clippings/Deep work.md", { source: "https://ex.com/post" }, "https://ex.com/post", got), "article");
});

test("an Obsi-style web quote gets a link to its words, and the paragraph after is your note", () => {
	const body = FM + "## Highlights\n\n> ==🟢Focus is a skill.==\n\nI agree. #focus\n";
	const [c] = parseClips(body);
	assert.equal(c.format, "web");
	assert.equal(c.color, "green");
	assert.equal(c.note, "I agree.");
	assert.deepEqual(c.tags, ["focus"]);
	assert.equal(c.link, "https://ex.com/post#:~:text=Focus%20is%20a%20skill.");
});

test("colour key notes: your words, not the jobs", () => {
	const key = "---\ntype: obsiread-colours\n---\n\n# Highlight colours\n\nWhat each colour means.\n\n- 🟡 Yellow: Idea\n- 🔴 Red: Peril\n- 🟢 Green: Proof\n- 🔵 Blue\n- 🟣 Purple: Path\n- 🟠 Orange: Ask later\n";
	assert.deepEqual(parseKeyNote(key), { yellow: "Idea", orange: "Ask later" });
	assert.equal(parseKeyNote("just a note\n- a list"), null);
	assert.ok(isKeyNote("Obsi/ObsiRead/Highlight colours.md"));
	assert.ok(isKeyNote("x.md", "obsitube-colours"));
	const words = mergeWords([{ at: 2, words: { yellow: "Idea" } }, { at: 1, words: { yellow: "Old", red: "No" } }], { red: "" , blue: "Word" });
	assert.deepEqual(words, { yellow: "Idea", blue: "Word" });
	assert.equal(colourLabel("yellow", words), "Yellow · Idea");
	assert.equal(colourLabel("green", words), "Green");
	assert.equal(colourLabel("green", words, true), "Green · Proof");
	assert.equal(findColour("idea", words), "yellow");
	assert.equal(findColour("peril", words), "red");
	assert.equal(findColour("Purple", words), "purple");
	assert.equal(findColour("🟠", words), "orange");
	assert.equal(findColour("nope", words), null);
});

test("mark colours from CSS go to the nearest app colour", () => {
	assert.equal(colourOfMarkTag(' style="background:#F2C14E"'), "yellow");
	assert.equal(colourOfMarkTag(' style="background:#F0A04B"'), "orange");
	assert.equal(colourOfMarkTag(' style="background: rgb(91, 217, 140)"'), "green");
	assert.equal(colourOfMarkTag(' class="hl-blue"'), "blue");
	assert.equal(colourOfMarkTag(' style="background:#888888"'), "");
});

test("recolouring a clip writes the circle the apps write", () => {
	assert.deepEqual(recolourLines(["> ==🟡The words here== [↗](x)"], 0, 0, "The words here", "red"), ["> ==🔴The words here== [↗](x)"]);
	assert.deepEqual(recolourLines(["Some ==one bit== and ==other bit== here"], 0, 0, "other bit", "blue"), ["Some ==one bit== and ==🔵other bit== here"]);
	assert.deepEqual(recolourLines(["a <mark class='x'>marked words</mark> b"], 0, 0, "marked words", "green"), ["a ==🟢marked words== b"]);
	assert.deepEqual(recolourLines(["> [!readest-highlight|yellow] [Page 3](l)", "> words"], 0, 1, "words", "purple"), ["> [!readest-highlight|purple] [Page 3](l)", "> words"]);
	assert.deepEqual(recolourLines(["> 🟡 A film line", "> — 1:02:03"], 0, 1, "A film line", "orange"), ["> 🟠 A film line", "> — 1:02:03"]);
	assert.deepEqual(recolourLines(["> ==🔴Words==", ""], 0, 0, "Words", ""), ["> ==Words==", ""]);
	assert.equal(recolourLines(["plain words"], 0, 0, "plain words", "red"), null);
});

test("Make this a clip: marks in the page move under Highlights as the apps write them", () => {
	const body = FM + "# Deep work\n\nIntro text.\n\nWork ==deeply== every day, and ==🔴never multitask==.\n";
	const r = toClipNote(body);
	assert.ok(r);
	assert.equal(r.count, 2);
	assert.equal(
		r.text,
		FM + "# Deep work\n\n## Highlights\n\n> ==🟡deeply== [↗](https://ex.com/post#:~:text=deeply)\n\n> ==🔴never multitask== [↗](https://ex.com/post#:~:text=never%20multitask)\n\nIntro text.\n\nWork deeply every day, and never multitask.\n",
	);
	// The clips read back with the same words, so their stars and uses stay.
	const again = parseClips(r.text);
	assert.deepEqual(again.map((c) => [c.text, c.format, c.color]), [["deeply", "obsiread", "yellow"], ["never multitask", "obsiread", "red"]]);
	// Done once: nothing more to do.
	assert.equal(toClipNote(r.text), null);
});

test("Make this a clip: Web Clipper's highlights list becomes quotes in place, notes kept", () => {
	const body = FM + "## Highlights\n\n- First thing said here\n- Second thing\n\n## Page\n\nThe page text.\n";
	const r = toClipNote(body);
	assert.ok(r);
	assert.equal(r.text, FM + "## Highlights\n\n> ==🟡First thing said here== [↗](https://ex.com/post#:~:text=First%20thing%20said%20here)\n\n> ==🟡Second thing== [↗](https://ex.com/post#:~:text=Second%20thing)\n\n## Page\n\nThe page text.\n");
	assert.equal(toClipNote("no frontmatter ==here and there=="), null);
	assert.equal(unmark("a ==🟡b== `==c==` <mark>d</mark>"), "a b `==c==` d");
});

test("Make this a clip keeps CRLF notes CRLF", () => {
	const body = (FM + "Some ==marked words here== now.\n").replace(/\n/g, "\r\n");
	const r = toClipNote(body);
	assert.ok(r && !/[^\r]\n/.test(r.text));
});

test("the Obsi-style Web Clipper template imports cleanly", async () => {
	const { default: t } = await import("../web-clipper/obsi-template.json", { with: { type: "json" } });
	// What Web Clipper's import checks (src/utils/import-export.ts): these keys, and each property's type from its list.
	for (const k of ["name", "behavior", "properties", "noteContentFormat", "noteNameFormat", "path"]) assert.ok(k in t, k);
	assert.ok(["create", "append-specific", "prepend-specific", "overwrite"].includes(t.behavior));
	for (const p of t.properties as { name: string; value: string; type: string }[]) {
		assert.ok(p.name && typeof p.value === "string", p.name);
		assert.ok(["text", "multitext", "number", "checkbox", "date", "datetime"].includes(p.type), p.name);
	}
	assert.equal(t.path, "Obsi/Web");
	assert.ok(t.properties.some((p: { name: string; value: string }) => p.name === "source" && p.value === "{{url}}"));
	// Tags must close on the same line they open, and every block is closed.
	const tags = [...t.noteContentFormat.matchAll(/\{%\s*(\w+)/g)].map((m: RegExpMatchArray) => m[1]);
	assert.equal(tags.filter((x: string) => x === "if").length, tags.filter((x: string) => x === "endif").length);
	assert.equal(tags.filter((x: string) => x === "for").length, tags.filter((x: string) => x === "endfor").length);
});

// Rendered by Web Clipper's template engine (knap 0.6.0, the version Web Clipper uses) from the template above, for
// three highlights: one of two paragraphs with a note, one with a link and bold, one with an "=" in it.
const RENDERED =
	"## Highlights\n\n> ==🟡Focus is a skill.==\n\nI agree. #focus\n\n> ==🟡Rest well, [then](https://x.com) **work**.==\n\n> ==🟡x = y is not equal==\n";
const RENDERED_SELECTION = "## Highlights\n\n> ==🟡Picked words here==\n";

test("a note the Obsi-style template writes reads as web clips, with your note on its clip", () => {
	const got = parseClips(FM + RENDERED);
	assert.deepEqual(
		got.map((c) => [c.text, c.format, c.color, c.note, c.tags]),
		[
			["Focus is a skill.", "web", "yellow", "I agree.", ["focus"]],
			["Rest well, then work.", "web", "yellow", "", []],
			["x = y is not equal", "web", "yellow", "", []],
		],
	);
	assert.equal(got[0].link, "https://ex.com/post#:~:text=Focus%20is%20a%20skill.");
	assert.deepEqual(parseClips(FM + RENDERED_SELECTION).map((c) => [c.text, c.format]), [["Picked words here", "web"]]);
	// An "=" inside a mark does not end it, in a paragraph either.
	assert.deepEqual(parseClips(FM + "Text ==a = b here== and ==c== now.\n").map((c) => c.text), ["a = b here", "c"]);
	assert.equal(unmark("==🟡x = y== z"), "x = y z");
});

test("Make this a clip on a template note adds the links and keeps the notes", () => {
	const r = toClipNote(FM + RENDERED);
	assert.ok(r);
	assert.equal(r.count, 3);
	const body = r.text.slice(FM.length);
	assert.match(body, /^## Highlights\n\n> ==🟡Focus is a skill\.== \[↗\]\(https:\/\/ex\.com\/post#:~:text=Focus%20is%20a%20skill\.\)\n\nI agree\. #focus\n\n> ==🟡Rest well/);
	// Already in shape now: a second run does nothing.
	assert.equal(toClipNote(r.text), null);
});

test("search by your colour word, source and date", async () => {
	const { runQuery, EMPTY_QUERY, splitSearch } = await import("../src/model");
	const { normalize, keywords } = await import("../src/text");
	const NOW = Date.UTC(2026, 11, 20);
	const mk = (id: string, color: string, source: string, days: number) => ({
		id, text: "words of " + id, norm: normalize("words of " + id), kind: "article" as const, source, author: "", url: "", clipped: NOW - days * 86400000, tags: [], words: keywords(id), uses: [],
		places: [{ path: id + ".md", line: 0, endLine: 0, blockId: "", format: "web" as const, where: "", link: "", color, note: "", tags: [], writtenOver: false }],
	});
	const clips = [mk("a", "yellow", "Deep Work", 2), mk("b", "red", "Breach", 40), mk("c", "yellow", "Breach", 1)];
	const ctx = { colourOf: (w: string) => findColour(w, { yellow: "Idea" }), colourName: (id: string) => colourLabel(id, { yellow: "Idea" }) };
	const ids = (text: string) => runQuery(clips, {}, { ...EMPTY_QUERY, text }, NOW, ctx).map((h) => h.clip.id).sort();
	assert.deepEqual(ids("color:idea"), ["a", "c"]);
	assert.deepEqual(ids("color:peril"), ["b"]);
	assert.deepEqual(ids("from:breach"), ["b", "c"]);
	assert.deepEqual(ids("since:7"), ["a", "c"]);
	assert.deepEqual(ids("since:2m from:breach"), ["b", "c"]);
	assert.equal(splitSearch("since:2w x").since, 14);
});

test("Make this a clip keeps the rest of a line whose highlight is only part of it", () => {
	const r = toClipNote(FM + "# Deep work\n\n- ==Key point== about why it matters\n\n> ==Claim==, said the author\n");
	assert.ok(r);
	assert.equal(r.count, 2);
	assert.match(r.text, /^- Key point about why it matters$/m);
	assert.match(r.text, /^> Claim, said the author$/m);
	assert.match(r.text, /^> ==🟡Key point== \[↗\]/m);
	assert.match(r.text, /^> ==🟡Claim== \[↗\]/m);
});

test("recolouring finds a mark with a single = in it, and never colours another one", () => {
	assert.deepEqual(recolourLines(["We know ==x = y is true== and ==z==."], 0, 0, "x = y is true", "red"), ["We know ==🔴x = y is true== and ==z==."]);
	assert.equal(recolourLines(["Only ==this one== here."], 0, 0, "something else entirely", "red"), null);
});

test("a web clip in the full Obsi shape: quote, your note and tags, then the context box and the id", () => {
	const body = FM + "## Highlights\n\n> ==🟣Attention is the new currency.== [↗](https://ex.com/post#:~:text=Attention)\n\nTrue for me. #focus\n\n> [!context] Context\n> The author argues from ad markets.\n\n^hl-ab12\n\n> ==🟠Second one here.==\n";
	const got = parseClips(body);
	assert.deepEqual(
		got.map((c) => [c.text, c.format, c.color, c.note, c.tags, c.blockId]),
		[
			["Attention is the new currency.", "obsiread", "purple", "True for me.", ["focus"], "hl-ab12"],
			["Second one here.", "web", "orange", "", [], ""],
		],
	);
	assert.match(got[0].context, /ad markets/);
	assert.equal(got[0].link, "https://ex.com/post#:~:text=Attention");
});
