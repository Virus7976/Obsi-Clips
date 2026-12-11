import { test } from "node:test";
import assert from "node:assert/strict";
import { firstWordAt, startBefore } from "../src/text";

const long = "For every heretic it burned at the stake, thousands of others rose up. Why was that? Because the Inquisition killed its enemies in the open, and killed them while they were still unrepentant.";

test("a match near the start: the clip shows from its start", () => {
	assert.equal(startBefore(long, 10), 0);
});

test("a match far in: the clip shows from a word a little before it", () => {
	const at = long.indexOf("unrepentant");
	const from = startBefore(long, at);
	assert.ok(from > 0 && from < at);
	assert.equal(long[from - 1], " ");
	assert.ok(at - from <= 60);
});

test("a word is found by its stem, and the first one counts", () => {
	assert.equal(firstWordAt(long, ["unrepentant", "kill"]), long.indexOf("killed"));
	assert.equal(firstWordAt(long, ["zebra"]), -1);
});
