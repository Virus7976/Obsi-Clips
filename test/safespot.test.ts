// Where text may be put: never in the frontmatter or a code block.
import { test } from "node:test";
import assert from "node:assert/strict";
import { frontmatterEnd, safeSpot } from "../src/safeSpot";

test("a cursor in the frontmatter goes to the end of the note", () => {
	const lines = ["---", "tags: [a]", "---", "", "Text here."];
	assert.equal(frontmatterEnd(lines), 2);
	assert.deepEqual(safeSpot(lines, 0), { line: 4, ch: 10 });
	assert.deepEqual(safeSpot(lines, 2), { line: 4, ch: 10 });
	assert.equal(safeSpot(lines, 3), null);
	assert.equal(safeSpot(lines, 4), null);
	// A new note with only its frontmatter: after it.
	assert.deepEqual(safeSpot(["---", "a: 1", "---"], 0), { line: 2, ch: 3 });
	// "---" that never closes is not frontmatter, and a rule further down is not either.
	assert.equal(safeSpot(["---", "text"], 0), null);
	assert.equal(safeSpot(["Text", "---", "more", "---"], 2), null);
	assert.equal(safeSpot([], 0), null);
});

test("a cursor in a code block goes after its closing fence", () => {
	const lines = ["Intro", "```js", "let a = 1;", "```", "After"];
	assert.equal(safeSpot(lines, 0), null);
	assert.deepEqual(safeSpot(lines, 1), { line: 3, ch: 3 });
	assert.deepEqual(safeSpot(lines, 2), { line: 3, ch: 3 });
	assert.deepEqual(safeSpot(lines, 3), { line: 3, ch: 3 });
	assert.equal(safeSpot(lines, 4), null);
	// A longer fence holds a shorter one; tildes do not close backticks.
	const nested = ["````md", "```", "x", "```", "~~~", "````", "end"];
	assert.deepEqual(safeSpot(nested, 3), { line: 5, ch: 4 });
	assert.equal(safeSpot(nested, 6), null);
	// One that never closes runs to the end of the note.
	assert.deepEqual(safeSpot(["a", "```", "b"], 2), { line: 2, ch: 1 });
	// In a callout, and after the frontmatter.
	assert.deepEqual(safeSpot(["---", "a: 1", "---", "> ```", "> x", "> ```", "y"], 4), { line: 5, ch: 5 });
	// A fence with words after it does not close.
	assert.deepEqual(safeSpot(["```", "a", "``` not", "b", "```"], 3), { line: 4, ch: 3 });
});
