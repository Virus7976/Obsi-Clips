// Find and cite: ranking and merging rows from Clips and the plugins that answer it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { collectProviders, FIND_EVENT, isProvider, loadItems, matchItem, mergeRows, rankRows, relevance, REL, type FindItem, type NoteCtx, type Row } from "../src/find";
import { splitSearch } from "../src/model";

const DAY = 86400000;
const NOW = Date.UTC(2026, 11, 23, 12);

// find.ts waits with window.setTimeout, as Obsidian asks; node has no window.
(globalThis as unknown as { window: typeof globalThis }).window ??= globalThis;
const item = (id: string, extra: Partial<FindItem> = {}): FindItem => ({ id, icon: "quote", kind: "Film quote", title: id, source: "Heat (1995)", cite: () => {}, ...extra });
const ctx = (extra: Partial<NoteCtx> = {}): NoteCtx => ({ path: "Writing/Essay.md", links: new Set(), tags: new Set(), fit: new Map(), fitCount: 0, ...extra });
const row = (it: FindItem, provider = "reel", score = 0, rel = 0): Row => ({ item: it, provider, score, ranges: [], rel });

test("saved for this note beats a link, a link beats a tag, a tag beats nothing", () => {
	const c = ctx({ links: new Set(["Films/Heat.md", "People/Mann.md"]), tags: new Set(["crime"]) });
	const saved = relevance(item("a", { forHere: true }), c);
	const home = relevance(item("b", { paths: ["Films/Heat.md"] }), c);
	const about = relevance(item("c", { paths: ["Other.md", "People/Mann.md"] }), c);
	const tag = relevance(item("d", { tags: ["Crime"] }), c);
	const none = relevance(item("e"), c);
	assert.ok(saved > home && home > about && about > tag && tag > none, `${saved} ${home} ${about} ${tag} ${none}`);
	assert.equal(none, 0);
});

test("a film quote with the note's #for/ tag is saved for it, like a clip", () => {
	const c = ctx({ forKey: "for/my-essay" });
	assert.equal(relevance(item("q", { tags: ["For/My-Essay"] }), c), REL.forHere);
	assert.equal(relevance(item("q", { tags: ["for/other"] }), c), 0);
});

test("a #for/ tag is not a shared tag, and shared things count at most three times", () => {
	const c = ctx({ tags: new Set(["for/essay", "a", "b", "c", "d"]), links: new Set(["1", "2", "3", "4", "5"]) });
	assert.equal(relevance(item("x", { tags: ["for/essay"] }), c), 0);
	assert.equal(relevance(item("x", { tags: ["a", "b", "c", "d"] }), c), 3 * REL.tag);
	assert.equal(relevance(item("x", { paths: ["home", "1", "2", "3", "4"] }), c), 3 * REL.linked);
});

test("Clips' fit by words lifts a clip, the best fit most", () => {
	const c = ctx({ fit: new Map([["first", 0], ["last", 9]]), fitCount: 10 });
	assert.equal(relevance(item("first"), c), REL.fit);
	assert.ok(relevance(item("last"), c) > 0 && relevance(item("last"), c) < REL.fit);
	assert.equal(relevance(item("other"), c), 0);
});

test("one already in the note goes below one that is not, even when the note links to it", () => {
	const c = ctx({ links: new Set(["Films/Heat.md"]) });
	assert.ok(relevance(item("cited", { paths: ["Films/Heat.md"], here: true }), c) < relevance(item("new"), c));
});

test("words rank first; closeness breaks a tie; with nothing typed, closeness comes first", () => {
	const exact = row(item("exact"), "reel", 12, 0);
	const typo = row(item("typo"), "clips", 5, 1000);
	const tie = row(item("tie"), "clips", 12, 60);
	assert.deepEqual(rankRows([exact, typo, tie], true).map((r) => r.item.id), ["tie", "exact", "typo"]);
	assert.deepEqual(rankRows([exact, typo, tie], false).map((r) => r.item.id), ["typo", "tie", "exact"]);
});

test("with the same closeness the newest comes first", () => {
	const old = row(item("old", { date: NOW - 9 * DAY }));
	const fresh = row(item("fresh", { date: NOW }));
	assert.deepEqual(rankRows([old, fresh], false).map((r) => r.item.id), ["fresh", "old"]);
});

test("the same highlight from Clips and Reel shows once, as Reel's row, keeping the clip's closeness", () => {
	const clip = row(item("c1", { key: "Films/Heat.md#hl-ab12" }), "clips", 12, REL.forHere);
	const quote = row(item("reel:Films/Heat.md#hl-ab12", { key: "Films/Heat.md#^HL-AB12" }), "reel", 8, 0);
	const other = row(item("other"), "clips", 3, 0);
	for (const order of [[clip, quote, other], [quote, clip, other]]) {
		const out = mergeRows(order);
		assert.equal(out.length, 2);
		const merged = out.find((r) => r.item.key);
		assert.equal(merged?.provider, "reel");
		assert.equal(merged?.score, 12);
		assert.equal(merged?.rel, REL.forHere);
	}
});

test("rows with no key are never merged", () => {
	assert.equal(mergeRows([row(item("a")), row(item("a"))]).length, 2);
});

test("another plugin's item answers words and the filters it can: #tag, from:, since:, color:, type:", () => {
	const it = item("q", { title: "I am never going back", text: "Neil McCauley", tags: ["crime/heist"], date: NOW - 2 * DAY, color: "yellow" });
	const m = (q: string) => matchItem(it, splitSearch(q), NOW, (w) => (w === "idea" ? "yellow" : w));
	assert.ok(m("never back"));
	assert.deepEqual(m("never")?.ranges, [[5, 10]]);
	assert.ok(m("mccauley"), "the hidden text is searched");
	assert.equal(m("mccauley")?.ranges.length, 0, "only the title is marked");
	assert.ok(m("#crime"));
	assert.equal(m("#drama"), null);
	assert.ok(m("from:heat"));
	assert.equal(m("from:alien"), null);
	assert.ok(m("since:7"));
	assert.equal(m("since:1"), null);
	assert.ok(m("color:idea"));
	assert.equal(m("color:red"), null);
	assert.ok(m("type:quote"));
	assert.equal(m("type:book"), null);
	assert.equal(m("is:unused"), null, "only clips have uses");
	assert.equal(m("about:mann"), null, "only clips have analyses");
	assert.equal(m("zebra"), null);
});

test("with no date, since: leaves an item out", () => {
	assert.equal(matchItem(item("q"), splitSearch("since:30"), NOW), null);
});

test("providers come from the event, once each, never Clips itself, never junk", () => {
	const reel = { v: 1, id: "reel", name: "Reel", keys: {}, items: () => [] };
	let name = "";
	const list = collectProviders((n, register) => {
		name = n;
		register(reel);
		register(reel);
		register({ id: "clips", items: () => [] });
		register({ id: "broken" });
		register(null);
		register({ v: 2, id: "future", items: () => [] });
	});
	assert.equal(name, FIND_EVENT);
	assert.deepEqual(list.map((p) => p.id), ["reel"]);
	assert.ok(isProvider(reel) && !isProvider("reel"));
});

test("a provider that fails never stops the others", async () => {
	const warn = console.warn;
	console.warn = () => {};
	try {
		const got = await loadItems(
			[
				{ v: 1, id: "bad", name: "Bad", keys: {}, items: () => Promise.reject(new Error("no")) },
				{ v: 1, id: "good", name: "Good", keys: {}, items: async () => [item("g")] },
			],
			{ path: "", links: [], tags: [] },
		);
		assert.deepEqual(got.map((g) => g.provider.id), ["good"]);
	} finally {
		console.warn = warn;
	}
});

test("a slow provider is left out after the wait, the others come", async () => {
	const warn = console.warn;
	console.warn = () => {};
	try {
		const started = Date.now();
		const got = await loadItems(
			[
				{ v: 1, id: "slow", name: "Slow", keys: {}, items: () => new Promise((r) => setTimeout(() => r([item("s")]), 2000)) },
				{ v: 1, id: "good", name: "Good", keys: {}, items: async () => [item("g")] },
			],
			{ path: "", links: [], tags: [] },
			50,
		);
		assert.deepEqual(got.map((g) => g.provider.id), ["good"]);
		assert.ok(Date.now() - started < 1000);
	} finally {
		console.warn = warn;
	}
});

test("merging keeps each highlight once and in place, with many duplicates", () => {
	const rows: Row[] = [];
	for (let i = 0; i < 300; i++) rows.push({ item: { ...item("c" + i), key: `A.md#^b${i}` }, provider: "clips", score: 1, ranges: [], rel: 5 });
	for (let i = 0; i < 300; i++) rows.push({ item: { ...item("r" + i), key: `a.md#b${i}` }, provider: "reel", score: 2, ranges: [], rel: 1 });
	const out = mergeRows(rows);
	assert.equal(out.length, 300);
	assert.equal(out[7].item.id, "r7");
	assert.equal(out[7].rel, 5);
	assert.equal(out[7].score, 2);
});
