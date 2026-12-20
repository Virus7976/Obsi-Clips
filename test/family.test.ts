import { test } from "node:test";
import assert from "node:assert/strict";
import { OBSI_FAMILY, otherMembers, memberDesc } from "../src/obsiFamily";

test("the family lists four apps and four plugins, each once", () => {
	assert.equal(OBSI_FAMILY.filter((m) => m.kind === "Android app").length, 4);
	assert.equal(OBSI_FAMILY.filter((m) => m.kind === "Obsidian plugin").length, 4);
	assert.equal(new Set(OBSI_FAMILY.map((m) => m.id)).size, OBSI_FAMILY.length);
});

test("this plugin is not listed in its own settings", () => {
	const others = otherMembers("clips");
	assert.equal(others.length, 7);
	assert.ok(!others.some((m) => m.id === "clips"));
});

test("apps link to their latest release, plugins to their page in Obsidian", () => {
	for (const m of OBSI_FAMILY) {
		if (m.kind === "Android app") assert.match(m.url, /^https:\/\/github\.com\/Virus7976\/[^/]+\/releases\/latest$/);
		else assert.equal(m.url, `obsidian://show-plugin?id=${m.id}`);
		assert.ok(memberDesc(m).startsWith(m.kind + ". "));
		assert.ok(m.what.endsWith("."));
	}
});
