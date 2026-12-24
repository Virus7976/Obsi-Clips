import { test } from "node:test";
import assert from "node:assert/strict";
import { setFlag, type ClipState } from "../src/model";
import { rankTags, tagFit } from "../src/text";

function box(start: Record<string, ClipState>) {
	const data: Record<string, ClipState> = structuredClone(start);
	let writes = 0;
	return {
		data,
		get writes() {
			return writes;
		},
		get: (id: string) => data[id] ?? {},
		set: (id: string, next: ClipState) => {
			writes++;
			data[id] = next;
		},
	};
}

test("starring many clips touches only the ones not starred yet, and Undo puts back only those", () => {
	const b = box({ a: { star: 1, tags: ["x"] }, b: { tags: ["y"] }, c: {} });
	const changed = setFlag(b.get, b.set, ["a", "b", "c"], "star", true);
	assert.deepEqual(changed, ["b", "c"]);
	assert.equal(b.writes, 2);
	assert.deepEqual(b.data.b, { tags: ["y"], star: 1 });
	// Undo: a stays starred, b and c lose it, b keeps its tags.
	setFlag(b.get, b.set, changed, "star", false);
	assert.deepEqual(b.data.a, { star: 1, tags: ["x"] });
	assert.deepEqual(b.data.b, { tags: ["y"] });
	assert.equal(b.data.c.star, undefined);
});

test("archiving and bringing back are the same flag; nothing to change changes nothing", () => {
	const b = box({ a: { arch: 1 }, b: {} });
	assert.deepEqual(setFlag(b.get, b.set, ["a"], "arch", true), []);
	assert.equal(b.writes, 0);
	assert.deepEqual(setFlag(b.get, b.set, ["a", "b"], "arch", false), ["a"]);
	assert.equal(b.data.a.arch, undefined);
	assert.equal(b.data.b.arch, undefined);
});

test("tag suggestions are loose like Obsidian's search, the closest fit first, then the most used", () => {
	const tags = [
		{ tag: "focus", count: 3 },
		{ tag: "deep-work", count: 9 },
		{ tag: "for/My-essay", count: 2 },
		{ tag: "philosophy", count: 5 },
		{ tag: "work", count: 1 },
	];
	assert.deepEqual(rankTags(tags, "work").map((t) => t.tag), ["work", "deep-work"]);
	assert.deepEqual(rankTags(tags, "dpwk").map((t) => t.tag), ["deep-work"]);
	assert.deepEqual(rankTags(tags, "#fo").map((t) => t.tag), ["focus", "for/My-essay"]);
	assert.deepEqual(rankTags(tags, "essay").map((t) => t.tag), ["for/My-essay"]);
	// No words: every tag, the most used first.
	assert.deepEqual(rankTags(tags, "").map((t) => t.tag), ["deep-work", "philosophy", "focus", "for/My-essay", "work"]);
	assert.equal(tagFit("zz", "focus"), 0);
	assert.ok(tagFit("phil", "philosophy") > tagFit("soph", "philosophy"));
	assert.ok(tagFit("soph", "philosophy") > tagFit("plsy", "philosophy"));
});

test("Gather opens grouped the way you picked last time, unless that grouping has nothing to show", async () => {
	const { gatherByFor } = await import("../src/writing");
	const { mergeData } = await import("../src/settings");
	// Nothing picked yet: person or idea when most clips have an analysis.
	assert.equal(gatherByFor("", [true, true, false]), "about");
	assert.equal(gatherByFor("", [true, false, false]), "source");
	// Picked before: kept.
	assert.equal(gatherByFor("color", [true, true, true]), "color");
	assert.equal(gatherByFor("tag", []), "tag");
	assert.equal(gatherByFor("about", [false, true]), "about");
	// By person or idea with no clip analysed would put all of them under Other.
	assert.equal(gatherByFor("about", [false, false]), "source");
	assert.equal(gatherByFor("sparkly", [false]), "source");
	// It is remembered in the settings, and a bad saved value falls back to none.
	assert.equal(mergeData({ settings: { gatherBy: "tag" } }).settings.gatherBy, "tag");
	assert.equal(mergeData({ settings: { gatherBy: "nope" } }).settings.gatherBy, "");
});
