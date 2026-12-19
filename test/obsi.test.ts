// The note shapes the Obsi apps write this release, and the links Clips opens for them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseClips } from "../src/parse";
import { kindOf } from "../src/model";
import { isObsiLink, linkToOpen, obsiTubeLink } from "../src/links";

const FM_VIDEO = ["---", "obsi_id: abc123", "type: obsitube-video", "app: ObsiTube", "source: https://www.youtube.com/watch?v=abc123", "highlights: 2", "updated: 2026-12-19", "---", ""];

// #13
test("pictures under a quote are not the note", () => {
	const body = [
		"> ==🟡Tomorrow was never a day you could live in.==",
		"> [15:35](https://www.youtube.com/watch?v=abc&t=935s)",
		"",
		"![](https://img.example/a.jpg) ![](https://img.example/b.jpg)",
		"![[frame 1.png]]",
		"",
		"My own note. #time",
		"",
		"> ==🔴Today is the only day that exists for anyone.==",
		"> [16:02](https://www.youtube.com/watch?v=abc&t=962s)",
	].join("\n");
	const [a, b] = parseClips(body);
	assert.equal(a.note, "My own note.");
	assert.deepEqual(a.tags, ["time"]);
	assert.equal(a.endLine, 6);
	assert.equal(b.where, "16:02");
});

test("a quote with only pictures under it has no note", () => {
	const body = ["> ==🟡Tomorrow was never a day you could live in.== [↗](https://x)", "", "![](pic.jpg)", "", "> ==🔴Today is the only day that exists.== [↗](https://x)"].join("\n");
	const [a, b] = parseClips(body);
	assert.equal(a.note, "");
	assert.equal(a.endLine, 2);
	assert.ok(b);
});

// #18
test("an older movie note: the — 1:23:45 line is the time, and the note and tags are read", () => {
	const body = [
		"---", "type: obsitube-movie", 'title: "Heat"', "quotes: 2", "tags:", "  - movie", "---", "",
		"## Review", "", "Long and good.", "",
		"> 🟡 Don't let yourself get attached to anything",
		"> you are not willing to walk out on.",
		"> — 1:23:45",
		"",
		"The heat rule.",
		"",
		"#rules #crime",
		"",
		"> 🔴 All I am is what I'm going after.",
		"> — 2:01:10",
		"",
	].join("\n");
	const [a, b] = parseClips(body);
	assert.equal(a.text, "Don't let yourself get attached to anything you are not willing to walk out on.");
	assert.equal(a.where, "1:23:45");
	assert.equal(a.color, "yellow");
	assert.equal(a.note, "The heat rule.");
	assert.deepEqual(a.tags, ["rules", "crime"]);
	assert.equal(a.format, "obsi");
	assert.equal(b.where, "2:01:10");
	assert.equal(b.note, "");
});

test("the new movie shape: a time line with an <angle bracket> obsitube link and a ^hl- id", () => {
	const body = [
		"---", "obsi_id: m42", "type: obsitube-movie", "---", "",
		"> ==🟡Don't let yourself get attached to anything.==",
		"> [1:23:45](<obsitube://movie/heat-1995?t=5025>) ^hl-q1",
		"",
		"The heat rule.",
	].join("\n");
	const [a] = parseClips(body);
	assert.equal(a.where, "1:23:45");
	assert.equal(a.link, "obsitube://movie/heat-1995?t=5025");
	assert.equal(a.blockId, "hl-q1");
	assert.equal(a.note, "The heat rule.");
});

test("a dash line alone in a quote is not a time", () => {
	assert.equal(parseClips("> — 1:23:45\n").length, 0);
});

// #21
test("the app's ^hl- id on its own line after the note is the clip's id", () => {
	const body = ["> ==🟡Tomorrow was never a day.== [↗](https://x)", "", "My note.", "", "^hl-abc123", "", "> ==🔴Second highlight here today.== [↗](https://x)"].join("\n");
	const [a, b] = parseClips(body);
	assert.equal(a.blockId, "hl-abc123");
	assert.equal(a.note, "My note.");
	assert.equal(b.blockId, "");
});

test("the ^hl- id at the end of the quote line, and at the end of the note", () => {
	assert.equal(parseClips("> ==🟡Tomorrow was never a day.== [↗](https://x) ^hl-q1\n")[0].blockId, "hl-q1");
	const [n] = parseClips(["> ==🟡Tomorrow was never a day.==", "> [1:02](https://youtu.be/x?t=62)", "", "My note. #a ^hl-q2"].join("\n"));
	assert.equal(n.blockId, "hl-q2");
	assert.equal(n.note, "My note.");
	assert.deepEqual(n.tags, ["a"]);
});

test("a ^hl- id under the context box of an older note, with no note", () => {
	const body = ["> ==🟡Tomorrow was never a day.== [↗](https://x)", "", "> [!context] Context", "> Words around it.", "", "^hl-zz9"].join("\n");
	const [a] = parseClips(body);
	assert.equal(a.blockId, "hl-zz9");
	assert.equal(a.context, "Words around it.");
	assert.equal(a.note, "");
});

// #22
test("in an Obsi note, a note with no highlighted words is a clip", () => {
	const body = [
		...FM_VIDEO,
		"> ==🟡Tomorrow was never a day.==",
		"> [15:35](obsitube://watch?v=abc123&t=935) ^hl-a1",
		"",
		"My note on the quote.",
		"",
		"- [2:05](obsitube://watch?v=abc123&t=125) The drums come in here #music ^hl-b2",
		"",
		"- [3:10](https://www.youtube.com/watch?v=abc123&t=190s) Short",
		"^hl-c3",
		"",
		"- [4:00](obsitube://watch?v=abc123&t=240)",
	].join("\n");
	const got = parseClips(body);
	assert.equal(got.length, 3);
	assert.equal(got[0].note, "My note on the quote.");
	assert.deepEqual([got[1].text, got[1].where, got[1].link, got[1].tags, got[1].blockId, got[1].format], ["The drums come in here", "2:05", "obsitube://watch?v=abc123&t=125", ["music"], "hl-b2", "obsi-note"]);
	assert.deepEqual([got[2].text, got[2].blockId, got[2].line, got[2].endLine], ["Short", "hl-c3", FM_VIDEO.length + 7, FM_VIDEO.length + 8]);
});

test("in an ObsiRead note, a plain - note is a clip, and the Vocabulary list is not", () => {
	const body = [
		"---", "obsi_id: r1", "type: obsiread-article", "app: ObsiRead", "---", "",
		"> ==🟡Small habits add up.== [↗](https://x.com/a)",
		"",
		"My note.",
		"",
		"- Thought while reading the end #idea",
		"",
		"## Vocabulary",
		"",
		"- **laconic**: using few words",
		"- plain word",
	].join("\n");
	const got = parseClips(body);
	assert.deepEqual(got.map((c) => [c.text, c.note, c.format]), [
		["Small habits add up.", "My note.", "obsiread"],
		["Thought while reading the end", "", "obsi-note"],
	]);
	assert.deepEqual(got[1].tags, ["idea"]);
});

test("lists in other notes are not clips", () => {
	assert.equal(parseClips("- [2:05](https://x) a plain list item here\n- another item in a list\n").length, 0);
	// A saved web page: only a timed line counts, never the page's own list.
	const web = "---\nsource: https://ex.com/a\n---\n- the page's own list item here\n- [link text](https://ex.com/b) more words here\n- [2:05](https://youtu.be/x?t=125) My timed note here\n";
	assert.deepEqual(parseClips(web).map((c) => c.text), ["My timed note here"]);
	// A YouTube note from another app is not an Obsi note: its plain list stays a list.
	assert.equal(parseClips("---\ntype: video\n---\n- just a list item here\n").length, 0);
});

// minWords: an app's highlight is kept at any length
test("a one- or two-word highlight from an app is kept; loose short marks still follow the setting", () => {
	assert.deepEqual(parseClips("> ==🟡Carpe diem==\n> [0:12](https://youtu.be/x?t=12)\n").map((c) => c.text), ["Carpe diem"]);
	assert.deepEqual(parseClips("> ==🟡Serendipity== [↗](https://x)\n").map((c) => c.text), ["Serendipity"]);
	assert.deepEqual(parseClips("> ==Grace== ^hl-g1\n").map((c) => c.text), ["Grace"]);
	assert.equal(parseClips("Some text with ==two words== in it.\n").length, 0);
	assert.equal(parseClips("Some text with ==two words== in it.\n", { minWords: 2 }).length, 1);
	assert.equal(parseClips("> [!quote]\n> Two words\n").length, 0);
	// Nothing at all is never a clip.
	assert.equal(parseClips("> ==🟡==\n> [0:12](https://youtu.be/x?t=12)\n").length, 0);
});

// #18b / #23
test("kind: the type property comes first", () => {
	const k = (type: string, path = "x.md", extra: Record<string, unknown> = {}) => kindOf(path, { type, ...extra }, "", []);
	assert.equal(k("obsitube-video"), "video");
	assert.equal(k("obsitube-movie"), "film");
	assert.equal(k("obsitube-episode"), "show");
	assert.equal(k("obsiread-article", "Books/x.md"), "article");
	assert.equal(k("obsiread-book"), "book");
	assert.equal(k("obsilearn-lesson", "Bible/x.md"), "course");
	assert.equal(k("obsitube-short", "x.md", { obsi_id: "a" }), "video");
	assert.equal(k("obsitube-series", "x.md", { obsi_id: "a" }), "show");
	assert.equal(k("OBSITUBE-MOVIE"), "film");
});

test("kind: notes with no Obsi type are guessed as before", () => {
	assert.equal(kindOf("Bible/John.md", {}, "", []), "bible");
	assert.equal(kindOf("Books/x.md", {}, "", []), "book");
	assert.equal(kindOf("x.md", {}, "https://www.youtube.com/watch?v=a", []), "video");
	assert.equal(kindOf("x.md", {}, "https://ex.com", []), "article");
	assert.equal(kindOf("x.md", {}, "", []), "note");
	assert.equal(kindOf("x.md", { type: "podcast" }, "", []), "podcast");
});

// #10b
test("a YouTube link as an ObsiTube link", () => {
	assert.equal(obsiTubeLink("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=935s"), "obsitube://watch?v=dQw4w9WgXcQ&t=935");
	assert.equal(obsiTubeLink("https://youtu.be/dQw4w9WgXcQ?t=62"), "obsitube://watch?v=dQw4w9WgXcQ&t=62");
	assert.equal(obsiTubeLink("https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=1h2m3s"), "obsitube://watch?v=dQw4w9WgXcQ&t=3723");
	assert.equal(obsiTubeLink("https://www.youtube.com/shorts/dQw4w9WgXcQ"), "obsitube://watch?v=dQw4w9WgXcQ");
	assert.equal(obsiTubeLink("https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL1"), "obsitube://watch?v=dQw4w9WgXcQ");
	assert.equal(obsiTubeLink("https://www.youtube.com/@channel"), null);
	assert.equal(obsiTubeLink("https://www.youtube.com/playlist?list=PL1"), null);
	assert.equal(obsiTubeLink("https://vimeo.com/123"), null);
	assert.equal(obsiTubeLink("not a link"), null);
});

test("which link opens: only on a phone with the setting on does YouTube go to ObsiTube", () => {
	const yt = "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=935s";
	assert.equal(linkToOpen(yt, true, true), "obsitube://watch?v=dQw4w9WgXcQ&t=935");
	assert.equal(linkToOpen(yt, true, false), yt);
	assert.equal(linkToOpen(yt, false, true), yt);
	assert.equal(linkToOpen("https://ex.com/a#:~:text=x", true, true), "https://ex.com/a#:~:text=x");
	assert.equal(linkToOpen("obsiread://open?id=a&w=10", true, true), "obsiread://open?id=a&w=10");
	assert.ok(isObsiLink("obsilearn://open?id=a&t=5"));
	assert.ok(!isObsiLink("https://obsitube.app"));
});

test("in an Obsi note, a list item that starts with an ordinary link is not a note", () => {
	const body = [...FM_VIDEO, "- [Their website](https://ex.com) has more on this topic"].join("\n");
	assert.equal(parseClips(body).length, 0);
});

// A block id ends the clip: a paragraph after the ^hl- line is the user's own, outside the clip.
test("a paragraph after the ^hl- line is not the note (ObsiTube, movie, ObsiRead)", () => {
	const after = ["", "My own paragraph about something else.", "", "And another one."];
	const shapes: [string, string[]][] = [
		["obsi", [...FM_VIDEO, "> ==🟡Tomorrow was never a day.==", "> [15:35](obsitube://watch?v=abc123&t=935)", "", "My note. #time", "", "^hl-a1", ...after]],
		["movie", ["---", "obsi_id: m42", "type: obsitube-movie", "---", "", "> ==🟡Don't get attached.==", "> [1:23:45](<obsitube://movie/heat?t=5025>)", "", "The heat rule.", "^hl-a1", ...after]],
		["obsiread", ["---", "obsi_id: r1", "type: obsiread-article", "---", "", "> ==🟡Small habits add up.== [↗](https://x.com/a)", "", "My note. #time ^hl-a1", ...after]],
	];
	for (const [name, lines] of shapes) {
		const got = parseClips(lines.join("\n"));
		assert.equal(got.length, 1, name);
		const c = got[0];
		assert.equal(c.blockId, "hl-a1", name);
		assert.ok(!/paragraph|another/.test(c.note), name + ": " + c.note);
		assert.ok(c.note.startsWith(name === "movie" ? "The heat rule." : "My note."), name);
		assert.equal(lines[c.endLine].includes("^hl-a1"), true, name);
	}
});

test("a paragraph after a context box and its ^hl- line is not the note either", () => {
	const body = ["> ==🟡Tomorrow was never a day.== [↗](https://x)", "", "My note.", "", "**Context:** Words around it. ^hl-a1", "", "**Linked:** [[#^hl-b2|Other]]: Both.", "", "My own paragraph after it."].join("\n");
	const [c] = parseClips(body);
	assert.equal(c.note, "My note.");
	assert.equal(c.blockId, "hl-a1");
	assert.equal(c.endLine, 6);
});
