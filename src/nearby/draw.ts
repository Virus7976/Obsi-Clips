// The side bar's paragraph part: your notes that fit, and your words, under the clips. Built from the Search
// pane's own parts, the same as the clip groups above them: a note is a result with its pieces as matches.
import { Menu, setIcon, setTooltip, type App, type Component } from "obsidian";
import type { Block } from "./blocks";
import type { NearbyEngine } from "./engine";
import type { Hit } from "./index";
import { KIND_NAME } from "./media";
import { onMenu, showMenu } from "../ui";
import { onKeys } from "../focus";
import { stop } from "../nav";
import { clip, counts, stem } from "./text";
import type { RankedWord } from "./words";

export interface NearState {
	/** Notes opened to their pieces, by path. */
	opened: Set<string>;
	redraw: () => void;
	app: App;
	/** For Obsidian's page preview on hover. */
	hoverParent: Component;
	source: string;
}

/** Notes and words that fit the paragraph, after the clips. Nothing when there is nothing to show. */
export function drawNear(body: HTMLElement, engine: NearbyEngine, st: NearState): void {
	const p = engine.progress;
	if (!p.ready) {
		body.createDiv({ cls: "oc-muted oc-pad", text: `Reading your notes: ${p.done.toLocaleString()} of ${p.total.toLocaleString()}` });
		return;
	}
	const r = engine.results;
	if (!r) return;
	const keys = new Set(r.keys);
	if (engine.showNotes && r.notes.length) {
		body.createDiv({ cls: "oc-divider", text: "Your notes" });
		for (const h of r.notes) result(body, engine, h, keys, st);
	}
	if (engine.words.size && r.words.length) {
		body.createDiv({ cls: "oc-divider", text: "Words" });
		const box = body.createDiv({ cls: "oc-near-words" });
		for (const w of r.words) word(box, engine, w);
	}
}

/** One note, as one result in the Search pane: its name with the count of pieces, folded. */
function result(body: HTMLElement, engine: NearbyEngine, h: Hit, keys: Set<string>, st: NearState) {
	const path = h.note.path;
	const isOpen = st.opened.has(path);
	const name = h.note.name ?? h.note.title;
	const pieces = [h.block, ...h.more].filter((b): b is Block => !!b);
	const group = body.createDiv({ cls: "search-result tree-item oc-near-note" + (isOpen ? "" : " is-collapsed") });
	const title = group.createDiv({ cls: "search-result-file-title tree-item-self is-clickable", attr: { role: "button", tabindex: "0", "aria-expanded": String(isOpen), draggable: "true" } });
	// Rows of the same kind as the clips above, so Sidebar Jump moves through all of them the same way.
	// data-oc-key finds the row again when the side bar draws itself again.
	title.setAttrs({ "data-sidebar-jump-label": name, "data-oc-key": "near:" + path });
	stop(title, "group");
	setIcon(title.createDiv({ cls: "tree-item-icon collapse-icon" + (isOpen ? "" : " is-collapsed") }), "right-triangle");
	const inner = title.createDiv({ cls: "tree-item-inner" });
	inner.createSpan({ text: name });
	const why = h.why.filter(Boolean).slice(0, 2);
	inner.createSpan({ cls: "oc-near-why", text: `${KIND_NAME[h.note.kind]}${why.length ? " · " + why.join(", ") : ""}` });
	setTooltip(title, h.why.length ? `Why: ${h.why.join(", ")}` : KIND_NAME[h.note.kind], { placement: "left" });
	if (pieces.length) title.createDiv({ cls: "tree-item-flair-outer" }).createSpan({ cls: "tree-item-flair", text: String(pieces.length) });

	if (isOpen) {
		const matches = group.createDiv({ cls: "search-result-file-matches" });
		pieces.forEach((b, n) => {
			// A piece is a row of its own: Enter opens it, Ctrl+Enter puts it in, and the Menu key has both.
			const m = stop(matches.createDiv({ cls: "search-result-file-match tappable", attr: { draggable: "true", role: "button", tabindex: "0", "data-oc-key": `piece:${path}:${n}` } }), "item");
			highlight(m, b, 220, keys);
			const insert = m.createEl("button", { cls: "search-result-hover-button", text: "Insert" });
			setTooltip(insert, "Insert as a quote");
			insert.addEventListener("click", (e) => {
				e.stopPropagation();
				engine.insertQuote(h, b);
			});
			m.addEventListener("click", () => void engine.openNote(h, b, true));
			onKeys(m, (e) => {
				if (e.altKey) return false;
				if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) engine.insertQuote(h, b);
				else if (e.key === "Enter" || e.key === " ") void engine.openNote(h, b, true);
				else return false;
				return true;
			});
			onMenu(m, (e) => {
				const menu = new Menu();
				menu.addItem((i) => i.setTitle("Insert quote").setIcon("text-quote").onClick(() => engine.insertQuote(h, b)));
				menu.addItem((i) => i.setTitle("Open in new tab").setIcon("file-plus").onClick(() => void engine.openNote(h, b, true)));
				showMenu(menu, e, { from: m });
			});
			m.addEventListener("dragstart", (e) => {
				e.dataTransfer?.setData("text/plain", "\n" + engine.markdownFor(h, b, true, engine.editorView()?.file?.path ?? "") + "\n");
			});
		});
		if (!pieces.length) matches.createDiv({ cls: "search-empty-state", text: "You named it. Nothing in it fits the paragraph." });
	}

	const toggle = () => {
		if (st.opened.has(path)) st.opened.delete(path);
		else st.opened.add(path);
		st.redraw();
	};
	title.addEventListener("click", (e) => {
		if (e.ctrlKey || e.metaKey) return void engine.openNote(h, h.block, true);
		toggle();
	});
	// Ctrl+Enter opens the note in a new tab, as Ctrl+click does. Enter or Space shows its pieces; h and l are in nav.ts.
	onKeys(title, (e) => {
		if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void engine.openNote(h, h.block, true);
		else if (e.key === "Enter" || e.key === " ") toggle();
		else return false;
		return true;
	});
	title.addEventListener("auxclick", (e) => {
		if (e.button === 1) void engine.openNote(h, h.block, true);
	});
	onMenu(title, (e) => {
		const menu = new Menu();
		menu.addItem((i) => i.setTitle("Insert link").setIcon("link").onClick(() => engine.insertLink(h)));
		if (h.block) menu.addItem((i) => i.setTitle("Insert quote").setIcon("text-quote").onClick(() => engine.insertQuote(h, h.block)));
		menu.addSeparator();
		menu.addItem((i) => i.setTitle("Open in new tab").setIcon("file-plus").onClick(() => void engine.openNote(h, h.block, true)));
		showMenu(menu, e, { from: title });
	});
	title.addEventListener("mouseover", (e) => {
		st.app.workspace.trigger("hover-link", { event: e, source: st.source, hoverParent: st.hoverParent, targetEl: title, linktext: path, state: h.block ? { scroll: h.block.line } : undefined });
	});
	title.addEventListener("dragstart", (e) => {
		e.dataTransfer?.setData("text/plain", engine.markdownFor(h, null, false, engine.editorView()?.file?.path ?? ""));
		if (e.dataTransfer) e.dataTransfer.effectAllowed = "copy";
	});
}

/** The piece, with the words it shares with the paragraph in Obsidian's search highlight. */
function highlight(box: HTMLElement, b: Block, n: number, keys: Set<string>) {
	const text = clip(b.text, n);
	let last = 0;
	for (const m of text.matchAll(/[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu)) {
		const w = m[0];
		if (!counts(w) || !keys.has(stem(w))) continue;
		const at = m.index ?? 0;
		if (at > last) box.appendText(text.slice(last, at));
		box.createSpan({ cls: "search-result-file-matched-text", text: w });
		last = at + w.length;
	}
	if (last < text.length) box.appendText(text.slice(last));
}

/** A word: one tree row, its meaning quiet after it. A check when it is in the paragraph. Click puts it in. */
function word(box: HTMLElement, engine: NearbyEngine, r: RankedWord) {
	const w = r.word;
	const row = stop(box.createDiv({ cls: "tree-item-self is-clickable oc-near-word", attr: { role: "button", tabindex: "0" } }), "item");
	row.toggleClass("is-used", r.used);
	row.setAttrs({ "data-sidebar-jump-label": w.word, "data-oc-key": "word:" + w.word });
	const inner = row.createDiv({ cls: "tree-item-inner" });
	inner.createSpan({ text: w.word });
	if (w.meaning) inner.createSpan({ cls: "oc-near-why", text: w.meaning });
	const tip = [w.meaning, w.context ? `“${w.context}”` : "", w.source ? `From ${w.source}` : ""].filter(Boolean).join("\n\n");
	if (tip) setTooltip(row, tip, { placement: "left" });
	if (r.used) setIcon(row.createDiv({ cls: "tree-item-flair-outer" }).createSpan({ cls: "tree-item-flair oc-near-used", attr: { "aria-label": "In this paragraph" } }), "check");
	const put = () => engine.insertWord(w);
	row.addEventListener("click", put);
	onKeys(row, (e) => {
		if (e.key !== "Enter" && e.key !== " ") return false;
		put();
		return true;
	});
}

