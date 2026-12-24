// Picker footers in the quick switcher's words, and row names for Sidebar Jump.
import { test } from "node:test";
import assert from "node:assert/strict";
import { jumpLabel, pickerKeys, toPurpose } from "../src/jump";

test("a purpose reads lowercase, starting with 'to '", () => {
	assert.equal(toPurpose("Put in"), "to put in");
	assert.equal(toPurpose("cite all shown"), "to cite all shown");
	assert.equal(toPurpose("to dismiss"), "to dismiss");
	assert.equal(toPurpose("  open   the note "), "to open the note");
	assert.equal(toPurpose(""), "");
});

test("a picker footer is ↑↓, ↵, the other keys, then esc", () => {
	assert.deepEqual(pickerKeys("insert"), [
		{ command: "↑↓", purpose: "to navigate" },
		{ command: "↵", purpose: "to insert" },
		{ command: "esc", purpose: "to dismiss" },
	]);
	assert.deepEqual(
		pickerKeys("cite", [
			{ command: "shift ↵", purpose: "cite inline" },
			{ command: "ctrl ↵", purpose: "" },
		]).map((k) => k.command),
		["↑↓", "↵", "shift ↵", "esc"],
		"a key with nothing to say is left out",
	);
	assert.deepEqual(
		pickerKeys("", [{ command: "shift ↵", purpose: "copy" }]).map((k) => k.purpose),
		["to navigate", "to copy", "to dismiss"],
		"no Enter line when the row has no Enter",
	);
});

test("a row's name is its first words on one line", () => {
	assert.equal(jumpLabel("  The   first\nline "), "The first line");
	assert.equal(jumpLabel("… cut before"), "cut before");
	const long = "word ".repeat(40);
	const name = jumpLabel(long);
	assert.ok(name.length <= 80);
	assert.ok(!name.endsWith(" "));
	assert.ok(name.endsWith("word"), "cut at a space, not mid-word");
	assert.equal(jumpLabel("x".repeat(100)).length, 80, "one long word is cut at the limit");
});
