import { test } from "node:test";
import assert from "node:assert/strict";
import { addFootnote, fillTemplate, nextFootnote, pageOf, PRESET_WAYS, sentences, timeOf, usesField, waysFrom, waysFromOld } from "../src/ways";

test("fields fill, and a section shows only when its field has a value", () => {
	const t = "{{source}}{{#page}}, p. {{page}}{{/page}}{{^page}} (no page){{/page}}";
	assert.equal(fillTemplate(t, { source: "Meditations", page: "12" }), "Meditations, p. 12");
	assert.equal(fillTemplate(t, { source: "Meditations", page: "" }), "Meditations (no page)");
	assert.equal(fillTemplate("{{ Source }}", { source: "X" }), "X");
	assert.equal(fillTemplate("{{missing}}!", {}), "!");
});

test("sections inside sections", () => {
	const t = "{{#author}}by {{author}}{{#where}} ({{where}}){{/where}}{{/author}}";
	assert.equal(fillTemplate(t, { author: "Seneca", where: "Letter 1" }), "by Seneca (Letter 1)");
	assert.equal(fillTemplate(t, { author: "Seneca" }), "by Seneca");
	assert.equal(fillTemplate(t, { where: "Letter 1" }), "");
});

test("a long clip keeps the quote mark on every line", () => {
	const out = fillTemplate("> [!quote] {{link}}\n> {{text}}", { link: "[[A]]", text: "one\ntwo" });
	assert.equal(out, "> [!quote] [[A]]\n> one\n> two");
	assert.equal(fillTemplate("{{text}}", { text: "a\nb" }), "a\nb");
});

test("page and time come out of where", () => {
	assert.equal(pageOf("Page 12"), "12");
	assert.equal(pageOf("p. 4-5"), "4-5");
	assert.equal(pageOf("Chapter 3"), "");
	assert.equal(pageOf("44"), "44");
	assert.equal(timeOf("15:35"), "15:35");
	assert.equal(timeOf("Page 3"), "");
});

test("footnotes number on and gather at the end", () => {
	assert.equal(nextFootnote("no notes"), 1);
	assert.equal(nextFootnote("a[^1] b[^3]\n\n[^1]: x\n[^3]: y"), 4);
	assert.equal(nextFootnote("a[^note]"), 1);
	assert.equal(addFootnote("Text[^1]\n\n", "[^1]: Src"), "Text[^1]\n\n[^1]: Src\n");
	assert.equal(addFootnote("A[^1] B[^2]\n\n[^1]: One\n", "[^2]: Two"), "A[^1] B[^2]\n\n[^1]: One\n[^2]: Two\n");
});

test("sentences for the part picker", () => {
	assert.deepEqual(sentences("One small thing. Two more things! Is it three? Yes."), ["One small thing.", "Two more things!", "Is it three? Yes."]);
	assert.deepEqual(sentences("He said “go.” Then he left."), ["He said “go.”", "Then he left."]);
	const transcript = Array.from({ length: 60 }, (_, i) => "w" + i).join(" ");
	assert.equal(sentences(transcript).length, 3);
	assert.deepEqual(sentences(""), []);
});

test("which ways need a block id", () => {
	const embed = PRESET_WAYS.find((w) => w.id === "embed")!;
	const link = PRESET_WAYS.find((w) => w.id === "link")!;
	const quote = PRESET_WAYS.find((w) => w.id === "quote")!;
	assert.ok(usesField(embed, "embed"));
	assert.ok(usesField(link, "blocklink"));
	assert.ok(!usesField(quote, "blocklink") && !usesField(quote, "embed"));
	assert.ok(usesField({ id: "x", name: "x", template: "{{#embed}}{{embed}}{{/embed}}" }, "embed"));
});

test("saved ways are read safely, and old settings carry over", () => {
	assert.equal(waysFrom(undefined).length, PRESET_WAYS.length);
	assert.equal(waysFrom([{ name: 1 }]).length, PRESET_WAYS.length);
	const mine = waysFrom([{ id: "a", name: "Mine", template: "{{text}}", inline: 1 }]);
	assert.deepEqual(mine, [{ id: "a", name: "Mine", template: "{{text}}", footnote: undefined, inline: true }]);
	const old = waysFromOld({ calloutType: "cite", insertWhere: false, insertNote: true });
	assert.match(old[0].template, /^> \[!cite\] \{\{link\}\}\n/);
	assert.ok(!old[0].template.includes("wherelink"));
	assert.ok(old[0].template.includes("{{note}}"));
	// The presets are copies: changing one never changes the next start.
	old[1].name = "changed";
	assert.notEqual(PRESET_WAYS[1].name, "changed");
});
