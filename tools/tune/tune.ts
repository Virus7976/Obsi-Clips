// Tunes "Search deeper with AI" on your own clips with your own AI service.
// Run it with tools/tune/tune.ps1, which asks for the key safely. See tools/tune/README.md.
//
// It runs the plugin's real AI code (src/ai.ts and src/deep.ts) on test searches whose right answers are known,
// tries one change at a time, keeps a change only when it beats the noise, and writes a report.
// Every answer is cached on disk, so a second run of the same thing costs nothing.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Ai, PROMPTS, TUNE } from "../../src/ai";
import { DEEP_ALL, DEEP_MAX, deepFind, type DeepMeaning } from "../../src/deep";
import { EMPTY_QUERY, runQuery, type Clip } from "../../src/model";
import { DEFAULT_SETTINGS, PROVIDERS, type AiProvider } from "../../src/settings";

// ---------------------------------------------------------------- Setup

const arg = (name: string, d = "") => {
	const i = process.argv.indexOf("--" + name);
	return i > 0 ? (process.argv[i + 1] ?? "") : d;
};
const flag = (name: string) => process.argv.includes("--" + name);

const DIR = arg("dir");
const PROVIDER = arg("provider", "deepseek") as AiProvider;
const MODEL = arg("model") || PROVIDERS[PROVIDER]?.model || "";
// Only for a model on this computer (provider "local"), to try the tuner without a paid key.
const URL_ = arg("url") || PROVIDERS[PROVIDER]?.url || "";
const BUDGET = Number(arg("budget", "2"));
const REPS = Number(arg("repeats", flag("quick") ? "1" : "2"));
const COMPARE = arg("compare").split(",").map((s) => s.trim()).filter(Boolean);
// Price per million tokens, in and out, for services that do not say what a call cost (DeepSeek does not).
const PRICE_IN = Number(arg("price-in", "0.28"));
const PRICE_OUT = Number(arg("price-out", "1.10"));
const PRICE_HIT = Number(arg("price-hit", "0.028"));

const KEY = process.env.CLIPS_TUNE_KEY ?? "";
delete process.env.CLIPS_TUNE_KEY;
if (!DIR || (!KEY && PROVIDER !== "local") || !PROVIDERS[PROVIDER] || !URL_ || !MODEL) {
	console.error("Start this with tools/tune/tune.ps1. It asks for the key and passes it on.");
	process.exit(1);
}
const CACHE = join(DIR, "cache");
mkdirSync(CACHE, { recursive: true });

interface RawClip {
	id: string;
	text: string;
	source: string;
	note: string;
	tags: string[];
	kind: Clip["kind"];
}
interface Case {
	q: string;
	find: string[];
}
const raw = JSON.parse(readFileSync(join(DIR, "clips.json"), "utf8")) as RawClip[];
const CASES = (JSON.parse(readFileSync(join(DIR, "cases.json"), "utf8")) as { cases: Case[] }).cases.slice(0, Number(arg("cases", "999")));
const POOL: Clip[] = raw.map((r) => ({
	id: r.id,
	text: r.text,
	norm: r.text.toLowerCase(),
	places: [{ path: "", line: 0, endLine: 0, blockId: "", format: "quote", where: "", link: "", color: "", note: r.note, tags: [], writtenOver: false }] as unknown as Clip["places"],
	kind: r.kind,
	source: r.source,
	author: "",
	url: "",
	clipped: 0,
	tags: r.tags ?? [],
	words: [],
	uses: [],
}));
const BY_ID = new Map(POOL.map((c) => [c.id, c]));

// ---------------------------------------------------------------- Calls: cache, tokens, money

let spent = 0;
let over = false;
let round = "r0";
const meter = { tin: 0, tout: 0, calls: 0, live: 0 };

type Req = { url: string; method?: string; headers?: Record<string, string>; body?: string };
interface Usage {
	prompt_tokens?: number;
	completion_tokens?: number;
	prompt_cache_hit_tokens?: number;
	cost?: number;
}
const costOf = (u: Usage | undefined) => {
	if (!u || PROVIDER === "local") return 0;
	if (typeof u.cost === "number") return u.cost;
	const hit = u.prompt_cache_hit_tokens ?? 0;
	return (((u.prompt_tokens ?? 0) - hit) * PRICE_IN + hit * PRICE_HIT + (u.completion_tokens ?? 0) * PRICE_OUT) / 1e6;
};

(globalThis as unknown as { __tuneRequest: (o: Req) => Promise<unknown> }).__tuneRequest = async (o: Req) => {
	const body = o.body ?? "";
	const id = createHash("sha256").update(o.url + "\n" + body + "\n" + round).digest("hex").slice(0, 32);
	const file = join(CACHE, id + ".json");
	let hit: { status: number; json: unknown; usage?: Usage } | null = null;
	if (existsSync(file)) hit = JSON.parse(readFileSync(file, "utf8"));
	if (!hit) {
		if (spent >= BUDGET) {
			over = true;
			throw new Error("Budget reached");
		}
		let send = body;
		// OpenRouter says what each call cost when asked.
		if (PROVIDER === "openrouter" && body) send = JSON.stringify({ ...JSON.parse(body), usage: { include: true } });
		const res = await fetch(o.url, { method: o.method ?? "GET", headers: o.headers, body: o.method === "POST" ? send : undefined });
		const text = await res.text();
		let json: unknown = null;
		try {
			json = JSON.parse(text);
		} catch {
			json = null;
		}
		const usage = (json as { usage?: Usage } | null)?.usage;
		spent += costOf(usage);
		meter.live++;
		hit = { status: res.status, json, usage };
		// Failed calls are not kept, so the next run tries again.
		if (res.status < 400) writeFileSync(file, JSON.stringify(hit));
		else console.log(`  the service said ${res.status}: ${text.slice(0, 160)}`);
	}
	meter.calls++;
	meter.tin += hit.usage?.prompt_tokens ?? 0;
	meter.tout += hit.usage?.completion_tokens ?? 0;
	return { status: hit.status, json: hit.json, text: JSON.stringify(hit.json) };
};

// ---------------------------------------------------------------- One run of one setup

interface Variant {
	name: string;
	why: string;
	depth: "all" | "likely";
	tune: Partial<typeof TUNE>;
	prompts: Partial<typeof PROMPTS>;
}
interface CaseResult {
	q: string;
	found: number;
	of: number;
	byWords: number;
	firstAt: number;
	returned: number;
	tokens: number;
	cost: number;
	ms: number;
	ok: boolean;
	extra: string[];
}
interface Score {
	v: Variant;
	recall: number;
	mrr: number;
	returned: number;
	noise: number;
	tokens: number;
	cost: number;
	seconds: number;
	failed: number;
	value: number;
	cases: CaseResult[][];
}

const BASE_TUNE = { ...TUNE };
const BASE_PROMPTS = { ...PROMPTS };
const noMeaning: DeepMeaning = { ready: false, usable: () => false, wake: async () => {}, near: () => [] };

/** The clips plain word search already shows strongly: search deeper skips them, as in the plugin. */
function wordHits(q: string): Set<string> {
	const n = q.split(/\s+/).filter(Boolean).length;
	return new Set(runQuery(POOL, {}, { ...EMPTY_QUERY, text: q }).filter((h) => h.score >= 8 * n).map((h) => h.clip.id));
}

async function runOnce(v: Variant, rep: number, model: string): Promise<CaseResult[]> {
	Object.assign(TUNE, BASE_TUNE, v.tune);
	Object.assign(PROMPTS, BASE_PROMPTS, v.prompts);
	round = "r" + rep;
	const data = {
		settings: { ...DEFAULT_SETTINGS, ai: { ...DEFAULT_SETTINGS.ai, on: true, provider: PROVIDER, baseUrl: URL_, model, meaning: true, depth: v.depth } },
		memo: { words: {}, picks: {}, tags: {} },
	};
	const app = { secretStorage: { getSecret: () => KEY } };
	const ai = new Ai(app as never, () => data as never, () => {});
	const out: CaseResult[] = [];
	// Three searches at a time: quick, and kind to the service's limits.
	const todo = [...CASES];
	const one = async (c: Case) => {
		const before = { ...meter, spent };
		const t0 = Date.now();
		const skip = wordHits(c.q);
		const found = await deepFind(ai, noMeaning, c.q, POOL, skip, v.depth === "all" ? DEEP_ALL : DEEP_MAX);
		const ids = (found ?? []).map((x) => x.id);
		const hits = c.find.filter((id) => ids.includes(id));
		const byWords = c.find.filter((id) => skip.has(id) && !ids.includes(id));
		const at = c.find.map((id) => ids.indexOf(id)).filter((i) => i >= 0);
		out.push({
			q: c.q,
			found: hits.length + byWords.length,
			of: c.find.length,
			byWords: byWords.length,
			firstAt: byWords.length ? 0 : at.length ? Math.min(...at) : -1,
			returned: ids.length,
			tokens: meter.tin + meter.tout - before.tin - before.tout,
			cost: spent - before.spent,
			ms: Date.now() - t0,
			ok: found !== null,
			extra: ids.filter((id) => !c.find.includes(id)).slice(0, 5),
		});
	};
	const workers = Array.from({ length: 3 }, async () => {
		for (let c = todo.shift(); c; c = todo.shift()) await one(c);
	});
	await Promise.all(workers);
	out.sort((a, b) => CASES.findIndex((c) => c.q === a.q) - CASES.findIndex((c) => c.q === b.q));
	return out;
}

async function score(v: Variant, reps = REPS, model = MODEL): Promise<Score> {
	const cases: CaseResult[][] = [];
	for (let r = 0; r < reps && !over; r++) cases.push(await runOnce(v, r, model));
	const all = cases.flat();
	const n = Math.max(1, all.length);
	const sum = (f: (c: CaseResult) => number) => all.reduce((a, c) => a + f(c), 0);
	const recall = sum((c) => c.found / c.of) / n;
	const mrr = sum((c) => (c.firstAt >= 0 ? 1 / (c.firstAt + 1) : 0)) / n;
	const returned = sum((c) => c.returned) / n;
	const noise = sum((c) => c.returned - (c.found - c.byWords)) / n;
	const cost = sum((c) => c.cost) / n;
	const tokens = sum((c) => c.tokens) / n;
	// Finding the right clip matters most; then finding it near the top; then fewer wrong clips; then cost.
	const value = recall + 0.2 * mrr - 0.004 * noise - tokens / 1e6;
	const s: Score = { v, recall, mrr, returned, noise, tokens, cost, seconds: sum((c) => c.ms) / n / 1000, failed: all.filter((c) => !c.ok).length, value, cases };
	console.log(`  ${v.name.padEnd(26)} found ${(recall * 100).toFixed(0).padStart(3)}%  top ${mrr.toFixed(2)}  wrong ${noise.toFixed(1).padStart(4)}  ${Math.round(tokens)} tokens  $${spent.toFixed(3)} spent`);
	return s;
}

// ---------------------------------------------------------------- What to try

const W2 =
	"A person searches their own saved quotes, often half-remembering one line. Guess what the original line most " +
	"likely says. Then give the single words it and quotes like it would use: its key nouns and verbs, their other " +
	"words and opposites, and the names of people or books it may come from. Lowercase single words. " +
	'Answer with JSON only: {"words": ["..."]} with 10 to 16 words.';
const R2 =
	"Score how well each numbered saved quote matches what the person looks for: 5 = exactly it, 4 = clearly the same " +
	"idea in other words, 3 = partly, 2 = same wider field, 1 = shares a word only, 0 = unrelated. They may remember it " +
	"wrong: match the idea, not the words. A quote that agrees, disagrees or shows it in a story counts. " +
	'Answer with JSON only: {"scores": [one number per quote, in order]}.';

const variant = (base: Variant, name: string, why: string, change: Partial<Variant>): Variant => ({
	...base,
	...change,
	name,
	why,
	tune: { ...base.tune, ...change.tune },
	prompts: { ...base.prompts, ...change.prompts },
});

// ---------------------------------------------------------------- The run

async function main() {
	console.log(`Clips AI tuning: ${CASES.length} test searches, ${POOL.length} clips, ${PROVIDERS[PROVIDER].name} ${MODEL}, budget $${BUDGET}, ${REPS} run(s) each.`);
	const tried: Score[] = [];
	let best = await score({ name: "now (as shipped)", why: "The plugin as it is today.", depth: DEFAULT_SETTINGS.ai.depth, tune: {}, prompts: {} });
	tried.push(best);
	// How much the same setup moves between runs: a change must beat this to count.
	let noise = 0.03;
	if (best.cases.length > 1) {
		const per = best.cases.map((run) => run.reduce((a, c) => a + c.found / c.of, 0) / run.length);
		noise = Math.max(noise, Math.abs(per[0] - per[1]));
	}
	console.log(`  (runs of the same setup differ by ${(noise * 100).toFixed(0)}%: a change must beat that)`);

	const stages: ((b: Variant) => Variant[])[] = [
		(b) => [variant(b, b.depth === "all" ? "likely 60 only" : "every clip", "Read only the likely clips, or all of them.", { depth: b.depth === "all" ? "likely" : "all" })],
		(b) => [variant(b, "words: half-remembered", "Other-words prompt aimed at a line remembered wrong.", { prompts: { words: W2 }, tune: { words: 16, wordsTokens: 130 } })],
		(b) => [variant(b, "rank: short prompt", "A shorter scoring prompt: fewer tokens.", { prompts: { rank: R2 } }), variant(b, "keep score 2+", "Keep clips scored 2 and up.", { tune: { keep: 2 } }), variant(b, "keep score 4+", "Keep only clips scored 4 and up.", { tune: { keep: 4 } })],
		(b) => [variant(b, "rank: shorter clips (200)", "Show 200 letters of each clip when scoring.", { tune: { rankCut: 200 } }), variant(b, "rank: longer clips (450)", "Show 450 letters of each clip when scoring.", { tune: { rankCut: 450 } })],
		(b) => (b.depth === "all" ? [variant(b, "skim: shorter (80)", "Skim 80 letters of each clip.", { tune: { skimCut: 80 } }), variant(b, "skim: bigger asks (120)", "Skim 120 clips per ask.", { tune: { skimBatch: 120 } })] : []),
	];
	for (const stage of stages) {
		if (over) break;
		for (const v of stage(best.v)) {
			if (over) break;
			const s = await score(v);
			tried.push(s);
			if (s.value > best.value + noise) best = s;
		}
	}
	const models: Score[] = [];
	for (const m of COMPARE) {
		if (over) break;
		console.log(`Model ${m}:`);
		models.push(await score({ ...best.v, name: m }, 1, m));
	}
	report(tried, best, models, noise);
}

function report(tried: Score[], best: Score, models: Score[], noise: number) {
	const pct = (x: number) => (x * 100).toFixed(0) + "%";
	const row = (s: Score) => `| ${s.v.name} | ${pct(s.recall)} | ${s.mrr.toFixed(2)} | ${s.noise.toFixed(1)} | ${Math.round(s.tokens)} | $${s.cost.toFixed(4)} | ${s.seconds.toFixed(1)}s | ${s.failed} |`;
	const head = "| Setup | Found | Near the top | Wrong clips | Tokens a search | Cost a search | Time | Failed |\n|---|---|---|---|---|---|---|---|";
	const lines = [
		`# Clips AI tuning, ${new Date().toISOString().slice(0, 16).replace("T", " ")}`,
		"",
		`${PROVIDERS[PROVIDER].name}, model ${MODEL}. ${CASES.length} test searches on ${POOL.length} clips, ${REPS} run(s) each. Spent $${spent.toFixed(3)} of $${BUDGET}.${over ? " **Stopped early: the budget ran out.**" : ""}`,
		"",
		`Runs of the same setup differ by ${pct(noise)}, so only a bigger gain counts. Meaning search on the device is not part of this test.`,
		"",
		"## Every setup tried",
		"",
		head,
		...tried.map(row),
		"",
		`## Best: ${best.v.name}`,
		"",
		best.v.why,
		"",
		"| Search | Found | First right clip at | Clips returned | Some wrong clips |\n|---|---|---|---|---|",
		...(best.cases[0] ?? []).map((c) => `| ${c.q} | ${c.found} of ${c.of}${c.byWords ? ` (${c.byWords} by words)` : ""} | ${c.firstAt >= 0 ? c.firstAt + 1 : "missed"} | ${c.returned} | ${c.extra.map((id) => (BY_ID.get(id)?.text ?? "").replace(/\s+/g, " ").slice(0, 50).replace(/\|/g, "/")).join(" · ")} |`),
		...(models.length ? ["", "## Other models with the best setup", "", head, ...models.map(row)] : []),
		"",
	];
	const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
	const md = join(DIR, `report-${stamp}.md`);
	writeFileSync(md, lines.join("\n"));
	writeFileSync(join(DIR, "recommend.json"), JSON.stringify({ provider: PROVIDER, model: MODEL, setup: best.v.name, depth: best.v.depth, tune: { ...BASE_TUNE, ...best.v.tune }, prompts: best.v.prompts, found: best.recall, cost: best.cost }, null, 2));
	console.log(`\nDone. Spent $${spent.toFixed(3)}. Report: ${md}`);
}

main().catch((e) => {
	console.error(e instanceof Error ? e.message : String(e));
	process.exit(1);
});
