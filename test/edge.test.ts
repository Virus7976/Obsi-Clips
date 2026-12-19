import { test } from "node:test";
import assert from "node:assert/strict";
import { addFootnote, appendText, fillTemplate, nextFootnote, sentences, waysFrom } from "../src/ways";
import { mergeData, DEFAULT_SETTINGS } from "../src/settings";
import { normalize, wordCount } from "../src/text";

test("template: a section with a capital close tag, and stray tags, leave no braces", () => {
	assert.equal(fillTemplate("{{#note}}N: {{note}}{{/NOTE}}!", { note: "hi" }), "N: hi!");
	assert.equal(fillTemplate("a{{/x}}b{{#y}}", {}), "ab");
});

test("footnotes: numbers in code do not count; CRLF notes keep CRLF", () => {
	assert.equal(nextFootnote("text[^2]\n```\n[^9]\n```\n`[^7]`"), 3);
	const out = addFootnote("Line one\r\n\r\n[^1]: one\r\n", "[^2]: two");
	assert.equal(out, "Line one\r\n\r\n[^1]: one\r\n[^2]: two\r\n");
	assert.ok(!/[^\r]\n/.test(out));
});

test("footnotes: a footnote with indented lines is still the last footnote", () => {
	const out = addFootnote("Text\n\n[^1]: one\n    more of one\n", "[^2]: two");
	assert.equal(out, "Text\n\n[^1]: one\n    more of one\n[^2]: two\n");
});

test("sentences: Chinese full stops cut; a long run with no stops is cut into pieces", () => {
	assert.deepEqual(sentences("今天天气很好。我们去公园散步吧！"), ["今天天气很好。", "我们去公园散步吧！"]);
	const long = Array.from({ length: 100 }, (_, i) => "w" + i).join(" ");
	const parts = sentences(long);
	assert.ok(parts.length >= 4);
	assert.equal(parts.join(" "), long);
});

test("ways: two ways with the same id get different ids", () => {
	const w = waysFrom([
		{ id: "a", name: "A", template: "x" },
		{ id: "a", name: "B", template: "y" },
	]);
	assert.equal(new Set(w.map((x) => x.id)).size, w.length);
});

test("saved data: wrong types and out-of-range numbers fall back to defaults", () => {
	const d = mergeData({ settings: { minWords: 9999, panelCount: "lots", libraryLook: "sparkly", vimKeys: "yes" }, clips: { x: { star: true, tags: ["a", 3] } }, welcomed: "true" });
	assert.ok(d.settings.minWords <= 50);
	assert.equal(d.settings.panelCount, DEFAULT_SETTINGS.panelCount);
	assert.equal(d.settings.libraryLook, DEFAULT_SETTINGS.libraryLook);
	assert.equal(d.settings.vimKeys, DEFAULT_SETTINGS.vimKeys);
	assert.equal(d.welcomed, false);
	assert.deepEqual(d.clips.x.tags, ["a"]);
});

test("saved data: nothing, null or junk gives defaults; defaults are never shared", () => {
	for (const raw of [undefined, null, 42, "x", []]) assert.equal(mergeData(raw).settings.minWords, DEFAULT_SETTINGS.minWords);
	const a = mergeData(null);
	a.settings.ignoreFolders.push("Secret");
	assert.ok(!mergeData(null).settings.ignoreFolders.includes("Secret"));
	assert.ok(!DEFAULT_SETTINGS.ignoreFolders.includes("Secret"));
});

test("text: accents fold; Cyrillic and Chinese keep their letters; Chinese counts by characters", () => {
	assert.equal(normalize("Café — “Déjà vu”"), "cafe deja vu");
	assert.equal(normalize("Привет, мир!"), "привет мир");
	assert.equal(normalize("你好"), "你 好");
	assert.equal(wordCount("one two three"), 3);
	assert.equal(wordCount("你好世界"), 2);
});

test("append: text goes above the footnotes at the end; CRLF stays CRLF", () => {
	assert.equal(appendText("Line one\r\n\r\n[^1]: old\r\n", "“Quote”[^2]", "[^2]: src"), "Line one\r\n\r\n“Quote”[^2]\r\n\r\n[^1]: old\r\n[^2]: src\r\n");
	assert.equal(appendText("Text\n", "> q"), "Text\n\n> q\n");
	assert.equal(appendText("", "> q"), "> q\n");
	assert.equal(appendText("A\n\n[^1]: one\n    more\n", "B"), "A\n\nB\n\n[^1]: one\n    more\n");
});
