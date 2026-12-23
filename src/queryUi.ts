// Filter, Sort and Group: the same menus and pills for the library and the side bar.
import { Menu, setIcon } from "obsidian";
import type ClipsPlugin from "./main";
import { COLORS, GROUPS, KINDS, SORTS, clearFilters, filterCount, splitSearch, type Query, type SortKey } from "./model";
import { ListPicker } from "./ui";
import { ENTITY_KINDS } from "./analysis";

/** Only in the side bar: the clips that fit the open note come first. */
const FIT: { id: SortKey; name: string } = { id: "fit", name: "Fits this note" };

/**
 * Filter, as an Obsidian menu under the button. Each choice applies at once; a tick shows what is on.
 * `first` can put items above them. Tags and sources open a quick switcher to search them.
 */
export function filterMenu(plugin: ClipsPlugin, q: Query, e: MouseEvent, done: () => void, first?: (m: Menu) => void) {
	const store = plugin.store;
	const live = store.clips.filter((c) => !store.state(c.id).arch);
	const m = new Menu();
	const apply = done;
	first?.(m);
	const label = (text: string) => m.addItem((i) => i.setTitle(text).setIsLabel(true));
	const pick = (title: string, on: boolean, flip: () => void, n?: number) =>
		m.addItem((i) =>
			i
				.setTitle(n === undefined ? title : `${title} (${n})`)
				.setChecked(on)
				.onClick(() => {
					flip();
					apply();
				}),
		);
	const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

	const kindCounts = new Map<string, number>();
	for (const c of live) kindCounts.set(c.kind, (kindCounts.get(c.kind) ?? 0) + 1);
	label("Type");
	for (const k of KINDS) {
		const n = kindCounts.get(k.id) ?? 0;
		if (n || q.kinds.includes(k.id)) pick(k.name, q.kinds.includes(k.id), () => (q.kinds = toggle(q.kinds, k.id)), n);
	}
	const colorCounts = new Map<string, number>();
	for (const c of live) for (const col of new Set(c.places.map((p) => p.color).filter(Boolean))) colorCounts.set(col, (colorCounts.get(col) ?? 0) + 1);
	if (colorCounts.size || q.colors.length) {
		m.addSeparator();
		label("Colour");
		for (const col of COLORS) {
			const n = colorCounts.get(col) ?? 0;
			if (n || q.colors.includes(col)) pick(col[0].toUpperCase() + col.slice(1), q.colors.includes(col), () => (q.colors = toggle(q.colors, col)), n);
		}
	}
	const one = <T extends string>(title: string, value: T, options: [T, string][], set: (v: T) => void) => {
		m.addSeparator();
		label(title);
		for (const [v, name] of options) if (v !== options[0][0]) pick(name, value === v, () => set(value === v ? options[0][0] : v));
	};
	one("Used", q.use, [["any", "Any"], ["unused", "Not used yet"], ["used", "Used"], ["often", "Used 3+ times"]], (v) => (q.use = v));
	one("Saved", q.saved, [["any", "Any"], ["starred", "Starred"], ["archived", "Archived"]], (v) => (q.saved = v));
	one("My note", q.noted, [["any", "Any"], ["yes", "Has my note"], ["no", "No note"]], (v) => (q.noted = v));
	one("Clipped", q.since, [["any", "Any time"], ["7", "Last 7 days"], ["30", "Last 30 days"], ["90", "Last 90 days"], ["365", "Last year"]], (v) => (q.since = v));

	m.addSeparator();
	label("Tags (all must match)");
	for (const t of q.tags) pick("#" + t, true, () => (q.tags = q.tags.filter((x) => x !== t)));
	m.addItem((i) =>
		i
			.setTitle("Add tag…")
			.setIcon("hash")
			.onClick(() => {
				const items = store.allTags().filter((t) => !q.tags.includes(t.tag)).map((t) => ({ label: "#" + t.tag, hint: String(t.count), value: t.tag }));
				new ListPicker(plugin.app, items, (v) => {
					q.tags = [...q.tags, v];
					apply();
				}, "Pick a tag").open();
			}),
	);
	const ents = plugin.analysis.allEntities();
	if (ents.length || q.about.length) {
		label("People and ideas (all must match)");
		for (const p of q.about) pick(plugin.analysis.entity(p)?.name ?? p.split("/").pop()?.replace(/\.md$/, "") ?? p, true, () => (q.about = q.about.filter((x) => x !== p)));
		m.addItem((i) =>
			i
				.setTitle("Add person or idea…")
				.setIcon("users")
				.onClick(() => {
					const kind = (k: string) => ENTITY_KINDS.find((x) => x.id === k)?.name ?? k;
					const items = ents.filter((x) => !q.about.includes(x.path)).map((x) => ({ label: x.name, hint: `${kind(x.kind)} · ${x.count}`, value: x.path }));
					new ListPicker(plugin.app, items, (v) => {
						q.about = [...q.about, v];
						apply();
					}, "Pick a person, place or idea").open();
				}),
		);
	}
	label("Sources (any of them)");
	for (const src of q.sources) pick(store.titleOf(src), true, () => (q.sources = q.sources.filter((x) => x !== src)));
	m.addItem((i) =>
		i
			.setTitle("Add source…")
			.setIcon("book-open")
			.onClick(() => {
				const items = store.allSources().filter((x) => !q.sources.includes(x.path)).map((x) => ({ label: x.title, hint: String(x.count), value: x.path }));
				new ListPicker(plugin.app, items, (v) => {
					q.sources = [...q.sources, v];
					apply();
				}, "Pick a source").open();
			}),
	);
	if (filterCount(q)) {
		m.addSeparator();
		m.addItem((i) => i.setTitle("Clear filters").setIcon("x").onClick(() => {
			Object.assign(q, clearFilters());
			apply();
		}));
	}
	m.showAtMouseEvent(e);
}

/** The filters that are on, as pills: a click takes one off. */
export function filterChips(plugin: ClipsPlugin, el: HTMLElement, q: Query, done: () => void) {
	el.empty();
	const chip = (label: string, off: () => void) => {
		const c = el.createDiv({ cls: "multi-select-pill oc-pill", attr: { role: "button", tabindex: "0", "aria-label": "Remove filter " + label } });
		c.createDiv({ cls: "multi-select-pill-content", text: label });
		setIcon(c.createDiv({ cls: "multi-select-pill-remove-button" }), "x");
		c.addEventListener("keydown", (e) => {
			if (e.key === "Enter" || e.key === " " || e.key === "Backspace" || e.key === "Delete") {
				e.preventDefault();
				c.click();
			}
		});
		c.addEventListener("click", () => {
			off();
			done();
		});
	};
	for (const k of q.kinds) chip(KINDS.find((x) => x.id === k)?.name ?? k, () => (q.kinds = q.kinds.filter((x) => x !== k)));
	for (const c of q.colors) chip(c[0].toUpperCase() + c.slice(1), () => (q.colors = q.colors.filter((x) => x !== c)));
	if (q.use !== "any") chip(q.use === "unused" ? "Not used yet" : q.use === "used" ? "Used" : "Used 3+ times", () => (q.use = "any"));
	if (q.saved !== "any") chip(q.saved === "starred" ? "Starred" : "Archived", () => (q.saved = "any"));
	if (q.noted !== "any") chip(q.noted === "yes" ? "Has my note" : "No note", () => (q.noted = "any"));
	if (q.since !== "any") chip(q.since === "365" ? "Last year" : `Last ${q.since} days`, () => (q.since = "any"));
	for (const t of q.tags) chip("#" + t, () => (q.tags = q.tags.filter((x) => x !== t)));
	for (const s of q.sources) chip(plugin.store.titleOf(s), () => (q.sources = q.sources.filter((x) => x !== s)));
	for (const p of q.about ?? []) chip(plugin.analysis.entity(p)?.name ?? p.split("/").pop()?.replace(/\.md$/, "") ?? p, () => (q.about = q.about.filter((x) => x !== p)));
	if (filterCount(q) > 1) {
		const all = el.createEl("button", { cls: "oc-chip-clear", text: "Clear all", attr: { type: "button" } });
		all.addEventListener("click", () => {
			Object.assign(q, clearFilters());
			done();
		});
	}
	el.toggleClass("is-hidden", el.childElementCount === 0);
}

/** The sorts, and reverse. `fit`: the side bar can also sort by what fits the open note. */
export function sortMenu(q: Query, e: MouseEvent, done: () => void, fit = false) {
	const m = new Menu();
	const searching = !!splitSearch(q.text).words;
	const base: SortKey = fit ? "fit" : "clipped";
	for (const s of fit ? [FIT, ...SORTS] : SORTS) {
		if (s.id === "relevance" && !searching) continue;
		m.addItem((i) =>
			i
				.setTitle(`${s.name}`)
				.setChecked(q.sort === s.id || (q.sort === "relevance" && !searching && s.id === base))
				.onClick(() => {
					q.sort = s.id;
					if (s.id === "shuffle") q.seed = Math.floor(Math.random() * 1e9);
					done();
				}),
		);
	}
	m.addSeparator();
	m.addItem((i) =>
		i
			.setTitle("Reverse order")
			.setIcon("arrow-up-down")
			.setChecked(q.reverse)
			.onClick(() => {
				q.reverse = !q.reverse;
				done();
			}),
	);
	m.showAtMouseEvent(e);
}

export function groupMenu(q: Query, e: MouseEvent, done: () => void, foldAll: (fold: boolean) => void) {
	const m = new Menu();
	for (const g of GROUPS)
		m.addItem((i) =>
			i
				.setTitle(g.name)
				.setChecked(q.group === g.id)
				.onClick(() => {
					q.group = g.id;
					done();
				}),
		);
	if (q.group !== "none") {
		m.addSeparator();
		m.addItem((i) => i.setTitle("Fold all groups").setIcon("chevrons-down-up").onClick(() => foldAll(true)));
		m.addItem((i) => i.setTitle("Open all groups").setIcon("chevrons-up-down").onClick(() => foldAll(false)));
	}
	m.showAtMouseEvent(e);
}
