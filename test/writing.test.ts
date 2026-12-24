// Highlights saved for a note you write: the #for/ tag the Obsi apps write, read back here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseClips } from "../src/parse";
import { forKeys, forTag, isFor, isForTag, isMadeNote, noteName, rememberRecent, renameForKeys, renameForTags, renameRecent, tagSlug, waitingFor, withFor, withoutFor, writingNotes } from "../src/writing";

const FM_VIDEO = ["---", "obsi_id: abc123", "type: obsitube-video", "app: ObsiTube", "source: https://www.youtube.com/watch?v=abc123", "---", ""];

interface C {
	id: string;
	tags: string[];
	uses: { path: string }[];
	places: { path: string }[];
	clipped: number;
}
const clip = (id: string, tags: string[], clipped = 1, uses: string[] = [], places = ["Obsi/ObsiTube/v.md"]): C => ({ id, tags, uses: uses.map((path) => ({ path })), places: places.map((path) => ({ path })), clipped });

test("tag slugs are made the way the apps' NoteKit.tagSlug makes them", () => {
	assert.equal(tagSlug("my tag"), "my-tag");
	assert.equal(tagSlug("#Big Idea!"), "Big-Idea");
	assert.equal(tagSlug("  a  --  b "), "a-b");
	assert.equal(tagSlug("Ünïcode café"), "Ünïcode-café");
	assert.equal(tagSlug("!!!"), "");
});

test("a note's for tag comes from its name, never its folder", () => {
	assert.equal(noteName("Writing/Essays/My essay.md"), "My essay");
	assert.equal(forTag("Writing/My essay: part 2.md"), "for/My-essay-part-2");
	assert.equal(forTag("🔥.md"), "");
	assert.ok(isForTag("for/x") && isForTag("#For/x") && !isForTag("for/") && !isForTag("form/x"));
	assert.deepEqual(forKeys(["idea", "for/My-Essay", "#for/my-essay", "for/Other"]), ["for/my-essay", "for/other"]);
});

test("the tag an app writes on a highlight's note line is read as a clip tag, in every app shape", () => {
	const tube = parseClips([...FM_VIDEO, "> ==🟡Tomorrow was never a day.==", "> [15:35](obsitube://watch?v=abc123&t=935) #for/My-essay", "", "^hl-a1"].join("\n"));
	assert.ok(isFor(tube[0], "Writing/My essay.md"));
	const noted = parseClips([...FM_VIDEO, "> ==🟡Tomorrow was never a day.==", "> [15:35](obsitube://watch?v=abc123&t=935)", "", "My note. #time #for/My-essay", "", "^hl-a1"].join("\n"));
	assert.equal(noted[0].note, "My note.");
	assert.deepEqual(noted[0].tags, ["time", "for/My-essay"]);
	const read = parseClips(["---", "obsi_id: r1", "type: obsiread-article", "---", "", "> ==🟡Small habits add up.== [↗](https://x.com/a) #for/My-essay", "", "^hl-a2"].join("\n"));
	assert.ok(isFor(read[0], "My essay.md"));
	const bare = parseClips([...FM_VIDEO, "- [2:05](obsitube://watch?v=abc123&t=125) The drums come in #for/My-essay ^hl-b2"].join("\n"));
	assert.ok(isFor(bare[0], "My essay.md"));
});

test("waiting: saved for the note, not in it yet, not archived, newest first", () => {
	const note = "Writing/My essay.md";
	const clips = [clip("a", ["for/My-essay"], 1), clip("b", ["for/my-essay"], 3), clip("c", ["for/My-essay"], 2, [note]), clip("d", ["idea"], 4), clip("e", ["for/My-essay"], 5), clip("f", ["for/My-essay"], 6, [], [note])];
	assert.deepEqual(waitingFor(clips, note, (id) => id === "e").map((c) => c.id), ["b", "a"]);
	assert.deepEqual(waitingFor(clips, "🔥.md"), []);
});

test("Writing lists each note with highlights waiting, the latest saved first, and keeps tags whose note is gone", () => {
	const clips = [clip("a", ["for/Essay"], 1), clip("b", ["for/Talk"], 5), clip("c", ["for/Essay", "for/Talk"], 3), clip("d", ["for/Old-name"], 2), clip("e", ["for/Essay"], 9, ["A/Essay.md"])];
	const got = writingNotes(clips, ["A/Essay.md", "B/Talk.md", "C/Unrelated.md"]);
	assert.deepEqual(got.map((n) => [n.path, n.name, n.waiting.map((c) => c.id)]), [
		["B/Talk.md", "Talk", ["b", "c"]],
		["A/Essay.md", "Essay", ["c", "a"]],
		["", "Old name", ["d"]],
	]);
	assert.deepEqual(writingNotes(clips, ["A/Essay.md", "B/Talk.md"], (id) => id !== "d").map((n) => n.name), ["Old name"]);
	// Two notes with the same name both get them, as a [[link]] would not know which either.
	assert.deepEqual(writingNotes([clip("a", ["for/Essay"])], ["A/Essay.md", "Z/Essay.md"]).map((n) => n.path), ["A/Essay.md", "Z/Essay.md"]);
});

test("saving for a note replaces the note before; recents put the latest first", () => {
	assert.deepEqual(withFor(["idea", "for/Old"], "W/New one.md"), ["idea", "for/New-one"]);
	assert.deepEqual(withFor(["idea"], "🔥.md"), ["idea"]);
	assert.deepEqual(withoutFor(["idea", "#for/Old"]), ["idea"]);
	assert.deepEqual(rememberRecent(["a", "b", "c"], "c", 3), ["c", "a", "b"]);
	assert.deepEqual(rememberRecent(["a", "b", "c"], "d", 3), ["d", "a", "b"]);
});

test("a renamed note keeps the tags Clips keeps for it, whatever their case", () => {
	assert.deepEqual(renameForTags(["idea", "for/Old-name", "#FOR/old-name"], "Writing/Old name.md", "Writing/New name.md"), ["idea", "for/New-name"]);
	assert.equal(renameForTags(["for/Other"], "Old name.md", "New name.md"), null);
	// A move to another folder keeps the name, so nothing changes.
	assert.equal(renameForTags(["for/Old-name"], "A/Old name.md", "B/Old name.md"), null);
	assert.deepEqual(renameForKeys(["for/old-name", "for/x"], "Old name.md", "New name.md"), ["for/new-name", "for/x"]);
	assert.deepEqual(renameRecent(["A.md", "Old name.md"], "Old name.md", "Writing/New.md"), ["A.md", "Writing/New.md"]);
	assert.equal(renameRecent(["A.md"], "Old name.md", "New.md"), null);
});

test("a clip Gather put in with no link stops waiting for that note only", () => {
	const a = clip("a", ["for/Essay", "for/Other"]);
	const done = (id: string) => (id === "a" ? ["for/essay"] : undefined);
	assert.deepEqual(waitingFor([a], "Essay.md", () => false, done), []);
	assert.deepEqual(waitingFor([a], "Other.md", () => false, done).map((c) => c.id), ["a"]);
	assert.deepEqual(writingNotes([a], ["Essay.md", "Other.md"], () => false, done).map((n) => n.path), ["Other.md"]);
});

test("notes an app made are not offered to save for; your own notes with highlights are", () => {
	assert.ok(isMadeNote("Obsi/ObsiTube/Heat.md", undefined));
	assert.ok(isMadeNote("Clips/Page.md", { source: "https://example.com/a" }));
	assert.ok(isMadeNote("Films/Heat.md", { obsi_id: "x" }));
	assert.ok(isMadeNote("Films/Heat.md", { type: "obsitube-movie" }));
	assert.ok(isMadeNote("Drawing.excalidraw.md", undefined));
	assert.ok(!isMadeNote("Writing/My essay.md", { tags: ["essay"] }));
	assert.ok(!isMadeNote("Writing/My essay.md", { source: "a book" }));
});
