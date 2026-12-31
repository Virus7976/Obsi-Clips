// Pieces shared by the screens: the clip card, the clip menu, and small pickers.
import { forName, notFor, recolour, saveFor, savedFor } from "./tools";
import { FuzzySuggestModal, Menu, Modal, Notice, Platform, SuggestModal, TFile, TFolder, setIcon, type App, type FuzzyMatch } from "obsidian";
import type ClipsPlugin from "./main";
import { KINDS, type Clip, type Entity, type Kind, type Place } from "./model";
import type { RelatedClip } from "./analysisIndex";
import { PartPicker } from "./picker";
import { DEEP_ALL, DEEP_MAX, deepFind } from "./deep";
import { firstWordAt, plural, rankTags, startBefore, type Range } from "./text";
import { jumpLabel, jumpOpen, jumpRow, pickerKeys } from "./jump";
import { backOnClose, onKeys, spot } from "./focus";

export const kindName = (k: Kind) => KINDS.find((x) => x.id === k)?.name.replace(/s$/, "") ?? k;

const KIND_ICON: Record<Kind, string> = {
	video: "play-circle",
	film: "clapperboard",
	show: "tv",
	article: "newspaper",
	book: "book-open",
	bible: "book-marked",
	course: "graduation-cap",
	podcast: "podcast",
	note: "file-text",
};
export const kindIcon = (k: Kind) => KIND_ICON[k] ?? "file-text";

/** "today", "yesterday", "3 days ago", "12 Nov", "12 Nov 2025". */
export function when(t: number, now = Date.now()): string {
	if (!t) return "";
	const d = new Date(t);
	const today = new Date(now);
	today.setHours(0, 0, 0, 0);
	const days = Math.floor((today.getTime() - new Date(d).setHours(0, 0, 0, 0)) / 86400000);
	if (days <= 0) return "today";
	if (days === 1) return "yesterday";
	if (days < 7) return `${days} days ago`;
	const opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" };
	if (d.getFullYear() !== today.getFullYear()) opts.year = "numeric";
	return d.toLocaleDateString(undefined, opts);
}

export function usedLabel(c: Clip): string {
	return c.uses.length ? `Used ${c.uses.length}×` : "Not used yet";
}

/** Writes text with the matched ranges marked. */
export function markText(el: HTMLElement, text: string, ranges: Range[] = []): void {
	let at = 0;
	for (const [a, b] of ranges) {
		if (a < at || b > text.length) continue;
		if (a > at) el.appendText(text.slice(at, a));
		el.createEl("mark", { cls: "oc-hit", text: text.slice(a, b) });
		at = b;
	}
	if (at < text.length) el.appendText(text.slice(at));
}

export function iconButton(parent: HTMLElement, icon: string, label: string, onClick: (e: MouseEvent) => void, cls = ""): HTMLButtonElement {
	const b = parent.createEl("button", { cls: "clickable-icon oc-icon-btn " + cls, attr: { "aria-label": label, type: "button" } });
	setIcon(b, icon);
	b.addEventListener("click", (e) => {
		e.stopPropagation();
		onClick(e);
	});
	return b;
}

export interface CardOptions {
	ranges?: Range[];
	/** Details as a Bases card shows its properties: a small grey name, and the value under it. */
	props?: boolean;
	/** Short card for the side bar. */
	compact?: boolean;
	/** The calm side bar card: two lines of text and one small source line, actions on hover. */
	quiet?: boolean;
	/** Only the words: no source line. */
	textOnly?: boolean;
	/** Words that made it match, shown small. */
	why?: string[];
	/**
	 * Words of the search. A long clip is shown from the part with the first match (or else the first of these
	 * words), with "…" before it, as Obsidian's Search shows a match. Opening the card shows all of it.
	 */
	focus?: string[];
	/** Shown instead of the source line, for clips listed inside their own note. */
	here?: boolean;
	/** Show what an analysis makes of the clip, and who it links to. */
	take?: boolean;
	/** Clicking the card does this instead of opening it. */
	onOpen?: () => void;
	selected?: boolean;
	onSelect?: (on: boolean) => void;
	/** A row for Sidebar Jump: j/k stop on the card, and Enter puts it in your note, as the card's own Enter does. */
	jump?: boolean;
}

/** One clip as a card: colour bar, text, note, details, tags and actions. */

/** Search deeper with AI: see deep.ts. Returns null when AI did not answer. */
export function aiFind(plugin: ClipsPlugin, query: string, pool: Clip[], skip: Set<string>): Promise<Clip[] | null> {
	return deepFind(plugin.ai, plugin.meaning, query, pool, skip, plugin.settings.ai.depth === "likely" ? DEEP_MAX : DEEP_ALL);
}

export function clipCard(parent: HTMLElement, plugin: ClipsPlugin, c: Clip, o: CardOptions = {}): HTMLElement {
	const st = plugin.store.state(c.id);
	const p = c.places[0];
	const card = parent.createDiv({ cls: "oc-card" + (o.compact || o.quiet ? " is-compact" : "") + (o.quiet ? " is-quiet" : "") + (o.textOnly ? " is-text-only" : "") + (st.arch ? " is-archived" : "") });
	card.dataset.id = c.id;
	card.tabIndex = 0;
	card.setAttr("role", "article");
	// A row the keyboard cursor stops on, in the side bar and the library (see nav.ts).
	card.setAttr("data-oc-stop", "card");
	// Its name for Sidebar Jump's f and t. A row of its own only where asked: the side panel's rows keep their own keys.
	card.setAttr("data-sidebar-jump-label", jumpLabel(c.text));
	if (o.jump) jumpRow(card);
	if (p.color) card.dataset.color = p.color;
	if (o.onSelect) {
		const box = card.createEl("input", { cls: "oc-select", attr: { type: "checkbox", "aria-label": "Select" } });
		box.checked = !!o.selected;
		box.addEventListener("click", (e) => e.stopPropagation());
		box.addEventListener("change", () => o.onSelect?.(box.checked));
		// While selecting, Enter ticks the clip, as a tap does.
		if (o.jump) jumpOpen(box);
	}
	const main = card.createDiv({ cls: "oc-card-main" });
	const text = main.createDiv({ cls: "oc-text" });
	const at = o.ranges?.length ? o.ranges[0][0] : o.focus?.length ? firstWordAt(c.text, o.focus) : -1;
	const from = at > 0 ? startBefore(c.text, at) : 0;
	const showText = (whole: boolean) => {
		text.empty();
		if (whole || !from) return markText(text, c.text, o.ranges);
		// "…" stands for the part cut off before; the marks move with the text.
		text.appendText("…");
		markText(text, c.text.slice(from), (o.ranges ?? []).filter((r) => r[0] >= from).map((r) => [r[0] - from, r[1] - from] as Range));
	};
	showText(false);
	const note = p.note.trim();
	const context = (p.context ?? "").trim();
	// Your word for the clip's colour ("Idea"), beside its dot. Only a word you gave: a colour alone says nothing new.
	const word = p.color ? (plugin.colours.words[p.color] ?? "") : "";
	if (p.color) card.setAttr("aria-label", plugin.colourLabel(p.color));
	if (o.props) {
		// As a Bases card: each detail is a property, its name in small grey letters over its value.
		const prop = (name: string, cls = "") => {
			const el = main.createDiv({ cls: "oc-prop " + cls });
			el.createDiv({ cls: "oc-prop-label", text: name });
			return el.createDiv({ cls: "oc-prop-line" });
		};
		if (note && !o.compact) prop("my note", "oc-prop-note").setText(note);
		if (context && !o.compact) prop("context", "oc-prop-context").setText(context);
		if (c.analysis?.take && !o.compact) prop("analysis", "oc-prop-take").setText(c.analysis.take);
		if (c.analysis?.about.length && !o.compact) entityChips(prop("people and ideas", "oc-prop-ents"), plugin, c.analysis.about);
		const src = prop(c.kind === "video" ? "video" : c.kind === "article" ? "article" : c.kind === "film" ? "film" : "source", "oc-prop-src");
		setIcon(src.createSpan({ cls: "oc-src-icon" }), kindIcon(c.kind));
		src.createSpan({ cls: "oc-src-name", text: (word ? word + " · " : "") + c.source + filmBit(c) + (p.where ? " · " + p.where : "") });
		const usedLine = prop("used");
		const usedBtn = usedLine.createEl("button", { cls: "oc-used" + (c.uses.length ? " is-used" : ""), text: c.uses.length ? `${c.uses.length}×` : "Not yet", attr: { type: "button" } });
		usedBtn.addEventListener("click", (e) => {
			e.stopPropagation();
			if (c.uses.length) new UsesModal(plugin, c).open();
		});
		if (c.places.length > 1) usedLine.createSpan({ cls: "oc-dupes", text: `in ${c.places.length} notes` });
		if (st.star) setIcon(usedLine.createSpan({ cls: "oc-star-mark", attr: { "aria-label": "Starred" } }), "star");
		if (c.tags.length && !o.compact) {
			const tags = prop("tags", "oc-prop-tags");
			for (const t of c.tags.slice(0, 8)) {
				const chip = tags.createEl("button", { cls: "oc-tag", text: "#" + t, attr: { type: "button" } });
				chip.addEventListener("click", (e) => {
					e.stopPropagation();
					plugin.openLibrary({ text: "#" + t });
				});
			}
		}
		card.title = "Clipped " + new Date(c.clipped).toLocaleDateString();
	}
	if (note && !o.compact && !o.props) main.createDiv({ cls: "oc-note", text: note });
	if (context && !o.compact && !o.quiet && !o.props) main.createDiv({ cls: "oc-context", text: context });
	const take = !o.props && !o.textOnly && (o.take || (!o.compact && !o.quiet)) ? c.analysis : undefined;
	if (take?.take) main.createDiv({ cls: "oc-take", text: take.take });
	if (take?.about.length) entityChips(main.createDiv({ cls: "oc-ents" }), plugin, take.about);

	const meta = o.props ? createDiv() : main.createDiv({ cls: "oc-meta" });
	if (!o.here) {
		const src = meta.createSpan({ cls: "oc-src" });
		setIcon(src.createSpan({ cls: "oc-src-icon" }), kindIcon(c.kind));
		src.createSpan({ text: c.source + filmBit(c) });
	}
	if (word && !o.quiet) meta.createSpan({ cls: "oc-colour-word", text: word });
	if (p.where) meta.createSpan({ cls: "oc-where", text: p.where });
	if (o.quiet) {
		if (st.star) setIcon(meta.createSpan({ cls: "oc-star-mark", attr: { "aria-label": "Starred" } }), "star");
	}
	const used = o.quiet ? null : meta.createEl("button", { cls: "oc-used" + (c.uses.length ? " is-used" : ""), text: usedLabel(c), attr: { type: "button" } });
	used?.addEventListener("click", (e) => {
		e.stopPropagation();
		if (c.uses.length) new UsesModal(plugin, c).open();
	});
	if (!o.compact && !o.quiet) meta.createSpan({ cls: "oc-date", text: when(c.clipped), attr: { title: "Clipped " + new Date(c.clipped).toLocaleDateString() } });
	if (c.places.length > 1 && !o.quiet) meta.createSpan({ cls: "oc-dupes", text: `In ${c.places.length} notes` });
	if (st.star && !o.quiet) setIcon(meta.createSpan({ cls: "oc-star-mark", attr: { "aria-label": "Starred" } }), "star");

	if (o.quiet || o.props) {
		// Nothing more: the calm card keeps to its text and source; a Bases card has its details already.
	} else if (o.why?.length) main.createDiv({ cls: "oc-why", text: "Matches " + o.why.join(", ") });
	else if (c.tags.length && !o.compact) {
		const tags = main.createDiv({ cls: "oc-tags" });
		for (const t of c.tags.slice(0, 8)) {
			const chip = tags.createEl("button", { cls: "oc-tag", text: "#" + t, attr: { type: "button" } });
			chip.addEventListener("click", (e) => {
				e.stopPropagation();
				plugin.openLibrary({ text: "#" + t });
			});
		}
	}

	const actions = card.createDiv({ cls: "oc-actions" });
	const put = iconButton(actions, "corner-down-left", "Put in note", () => plugin.pickPart(c), "oc-put");
	if (o.jump && !o.onSelect) jumpOpen(put);
	iconButton(actions, "copy", "Copy", () => void plugin.copyClip(c));
	iconButton(actions, st.star ? "star-off" : "star", st.star ? "Unstar" : "Star", () => plugin.toggleStar(c));
	iconButton(actions, "more-horizontal", "More", (e) => clipMenu(plugin, c, e));

	card.addEventListener("click", (e) => {
		if ((e.target as HTMLElement).closest("button, a, input")) return;
		// In select mode a tap anywhere on the clip selects it, as the bar says.
		const box = o.onSelect ? card.querySelector<HTMLInputElement>(".oc-select") : null;
		if (box) {
			box.checked = !box.checked;
			o.onSelect?.(box.checked);
			return;
		}
		if (o.onOpen) o.onOpen();
		else {
			card.toggleClass("is-open", !card.hasClass("is-open"));
			showText(card.hasClass("is-open"));
		}
	});
	onMenu(card, (e) => clipMenu(plugin, c, e, undefined, card));
	// The clip's own keys. The side bar and the library ask these first too (see nav.ts).
	onKeys(card, (e) => {
		if (e.altKey || menuOpenOrJustShut()) return false;
		const ctrl = e.ctrlKey || e.metaKey;
		// While selecting, Enter and Space tick the clip, as a tap does.
		if (o.onSelect && !ctrl && (e.key === "Enter" || e.key === " ")) {
			const box = card.querySelector<HTMLInputElement>(".oc-select");
			if (box) {
				box.checked = !box.checked;
				o.onSelect(box.checked);
			}
			return true;
		}
		// Enter: pick the words and the way. Ctrl+Enter: put all of it in at once, the default way.
		if (e.key === "Enter" && ctrl) {
			if (!e.repeat) void plugin.putClip(c);
			return true;
		}
		if (ctrl) return false;
		if (e.key === "Enter") {
			plugin.pickPart(c);
			return true;
		}
		if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey) || (e.key === "m" && plugin.settings.vimKeys)) {
			const r = card.getBoundingClientRect();
			clipMenu(plugin, c, { x: r.left + 24, y: r.top + 24 }, undefined, card);
			return true;
		}
		// Space shows all of the clip, or less again.
		if (e.key === " ") {
			card.toggleClass("is-open", !card.hasClass("is-open"));
			showText(card.hasClass("is-open"));
			return true;
		}
		// Letters act on a clip only with Vim keys on, as the key list says.
		if (!plugin.settings.vimKeys || e.shiftKey) return false;
		if (e.key === "c" || e.key === "y") void plugin.copyClip(c);
		else if (e.key === "o") void plugin.openPlace(c);
		else if (e.key === "s") plugin.toggleStar(c);
		else if (e.key === "p") recolour(plugin, c);
		else if (e.key === "u") {
			if (c.uses.length) new UsesModal(plugin, c).open();
			else new Notice("Not used yet.");
		} else if (e.key === "r") {
			const related = plugin.analysis.related(c, 40);
			if (related.length) new RelatedModal(plugin, c, related).open();
			else new Notice("No related clips yet. They share people, ideas or tags.");
		} else return false;
		return true;
	});
	// Drag a clip into a note: it lands as a quote.
	if (!Platform.isMobile) {
		card.draggable = true;
		card.addEventListener("dragstart", (e) => {
			const from = plugin.target.file()?.path ?? "";
			e.dataTransfer?.setData("text/plain", plugin.quoteText(c, from));
		});
	}
	return card;
}

/** Everything you can do with a clip, as one menu. */
let menuShut = -1e9;
/** When a menu last opened, while it is open: the Menu key can send a second right-click a moment later. */
let menuOpened = -1e9;
let menuShown: Menu | null = null;

/**
 * Shows a menu, and puts the keyboard back on what it was opened from when it closes: after Esc, or after an item
 * that did not take the keyboard itself (Star, Copy). Obsidian puts the cursor in the note when a menu closes, so
 * this undoes that. A click outside the menu leaves the cursor where it was clicked. A menu opened from the
 * keyboard (a click with no place) opens under the row, not in the corner.
 */
export function showMenu(m: Menu, at: MouseEvent | { x: number; y: number }, o: { from?: HTMLElement | null; onHide?: () => void } = {}): Menu {
	const home = spot(o.from);
	const doc = home?.doc ?? activeDocument;
	const inModal = !!home?.el.closest(".modal-container");
	// The notes' text as it was, to tell "the item put something in" from "Obsidian only moved the cursor there".
	const before = new Map<Element, string>();
	doc.querySelectorAll(".cm-content").forEach((c) => before.set(c, c.textContent ?? ""));
	let picked = false;
	let outside = false;
	const watch = (ev: Event) => {
		const t = ev.target as HTMLElement | null;
		const inMenu = !!t?.closest?.(".menu");
		if (ev.type === "keydown") {
			const k = (ev as KeyboardEvent).key;
			if ((k === "Enter" || k === " ") && doc.querySelector(".menu .menu-item.selected")) picked = true;
		} else if (inMenu) picked = true;
		else outside = true;
	};
	for (const t of ["mousedown", "click", "keydown"]) doc.addEventListener(t, watch, true);
	m.onHide(() => {
		if (menuShown === m) menuShown = null;
		for (const t of ["mousedown", "click", "keydown"]) doc.removeEventListener(t, watch, true);
		menuShut = performance.now();
		o.onHide?.();
		if (!home || outside) return;
		const back = () => {
			const target = home.find();
			const a = doc.activeElement as HTMLElement | null;
			if (!target || a === target) return;
			// A pop-up the item opened has the keyboard.
			if (!inModal && doc.querySelector(".modal-container")) return;
			if (a && a !== doc.body && a.isConnected && !a.contains(target)) {
				const note = a.closest(".cm-content");
				// The item went somewhere on purpose: put the clip in, opened a note, moved to another row.
				if (picked && (!note || before.get(note) !== note.textContent)) return;
				if (!note && !picked) return;
			}
			target.focus({ preventScroll: true });
		};
		// Twice: the cursor can be moved again just after the menu closes.
		window.setTimeout(back, 0);
		window.setTimeout(back, 80);
	});
	menuOpened = performance.now();
	menuShown = m;
	// Opened from the Menu key: when the key comes back up, the window sends a right-click of its own, which would
	// close this menu again. That one is stopped.
	const up = (e: KeyboardEvent) => {
		if (e.key === "ContextMenu") e.preventDefault();
	};
	doc.addEventListener("keyup", up, { capture: true, once: true });
	window.setTimeout(() => doc.removeEventListener("keyup", up, { capture: true }), 1000);
	const keyboard = at instanceof MouseEvent && at.clientX === 0 && at.clientY === 0;
	if (keyboard && home) {
		const r = home.el.getBoundingClientRect();
		m.showAtPosition({ x: r.left, y: r.bottom }, doc);
	} else if (at instanceof MouseEvent) m.showAtMouseEvent(at);
	else m.showAtPosition(at, doc);
	return m;
}

/**
 * A right-click menu that the Menu key and Shift+F10 open too, on a row that has the keyboard. Sidebar Jump and
 * the window can both send it for one key press: the second one finds the menu open and does nothing.
 */
export function onMenu(el: HTMLElement, open: (e: MouseEvent) => void, stop = false): void {
	el.addEventListener("contextmenu", (e) => {
		e.preventDefault();
		if (stop) e.stopPropagation();
		// The second right-click of one key press: the menu is open already. Nothing else may close it either.
		if (menuShown && (performance.now() - menuOpened < 1000 || e.button !== 2)) {
			e.stopImmediatePropagation();
			return;
		}
		open(e);
	});
}
/** True while a key that closed a clip menu is still on its way: that key is for the menu, not the clip. */
export function menuOpenOrJustShut(): boolean {
	return !!activeDocument.querySelector(".menu") || performance.now() - menuShut < 100;
}

export function clipMenu(plugin: ClipsPlugin, c: Clip, at: MouseEvent | { x: number; y: number }, onHide?: () => void, from?: HTMLElement): Menu {
	const st = plugin.store.state(c.id);
	const p = c.places[0];
	const m = new Menu();
	m.addItem((i) => i.setSection("put").setTitle("Pick words to put in…").setIcon("text-select").onClick(() => new PartPicker(plugin, c).open()));
	m.addItem((i) => i.setSection("put").setTitle("Put all of it in").setIcon("corner-down-left").onClick(() => void plugin.putClip(c)));
	m.addItem((i) => i.setSection("put").setTitle("Put in another note…").setIcon("file-plus").onClick(() => plugin.putInOther(c)));
	m.addItem((i) => i.setSection("copy").setTitle("Copy").setIcon("copy").onClick(() => void plugin.copyClip(c)));
	m.addItem((i) => i.setSection("copy").setTitle("Copy text only").setIcon("clipboard").onClick(() => void plugin.copyClip(c, "text")));
	for (const pl of c.places.slice(0, 5)) {
		m.addItem((i) =>
			i
				.setSection("open")
				.setTitle(c.places.length > 1 ? `Open in ${plugin.store.titleOf(pl.path)}` : "Open where it was clipped")
				.setIcon("file-search")
				.onClick(() => void plugin.openPlace(c, pl)),
		);
	}
	const link = plugin.originalFor(c, p);
	if (link) {
		const site = /youtube\.com/.test(link) && !/youtube\.com/.test(p.link) ? "Open on YouTube" : /imdb\.com/.test(link) ? "Open on IMDb" : "Open the original";
		m.addItem((i) => i.setSection("open").setTitle(p.where && !/imdb\.com/.test(link) ? `${site} at ${p.where}` : site).setIcon("external-link").onClick(() => plugin.openOriginal(c, p)));
	}
	if (c.analysis) {
		const a = c.analysis;
		m.addItem((i) => i.setSection("open").setTitle("Open the analysis").setIcon("network").onClick(() => void plugin.openNote(a.note)));
	}
	if (c.uses.length) m.addItem((i) => i.setSection("open").setTitle(`Show uses (${c.uses.length})`).setIcon("list").onClick(() => new UsesModal(plugin, c).open()));
	const related = plugin.analysis.related(c, 40);
	if (related.length) m.addItem((i) => i.setSection("open").setTitle(`Related clips (${related.length})`).setIcon("git-fork").onClick(() => new RelatedModal(plugin, c, related).open()));
	addKeepItems(plugin, m, c, p, "keep");
	m.addItem((i) => i.setSection("keep").setTitle("Clips like this").setIcon("sparkle").onClick(() => plugin.openLibrary({ text: likeQuery(c) })));
	m.addItem((i) => i.setSection("danger").setTitle(st.arch ? "Bring back" : "Archive").setIcon(st.arch ? "archive-restore" : "archive").onClick(() => plugin.toggleArchive(c)));
	return showMenu(m, at, { from, onHide });
}

/**
 * Star, tags, the note it is saved for and its colour, in this order. The clip menu and the note's right-click menu
 * both use it, so a clip's actions sit in the same order wherever you open them.
 */
export function addKeepItems(plugin: ClipsPlugin, m: Menu, c: Clip, p: Place, section: string): void {
	const st = plugin.store.state(c.id);
	m.addItem((i) => i.setSection(section).setTitle(st.star ? "Unstar" : "Star").setIcon(st.star ? "star-off" : "star").onClick(() => plugin.toggleStar(c)));
	m.addItem((i) => i.setSection(section).setTitle("Edit tags…").setIcon("tags").onClick(() => new TagsModal(plugin, [c]).open()));
	// The note it is saved for sits on the item itself, so the menu says it without a new badge.
	const sf = savedFor(plugin, c);
	const forNow = [...sf.own, ...sf.fromNote][0];
	m.addItem((i) => i.setSection(section).setTitle(forNow ? `For ${forName(plugin, forNow)}…` : "Save for a note…").setIcon("pen-line").onClick(() => saveFor(plugin, [c])));
	if (sf.own.length) m.addItem((i) => i.setSection(section).setTitle(`Not for ${forName(plugin, sf.own[0])}`).setIcon("x").onClick(() => notFor(plugin, c)));
	m.addItem((i) => i.setSection(section).setTitle(p.color ? `Colour: ${plugin.colourLabel(p.color)}…` : "Colour…").setIcon("palette").onClick(() => recolour(plugin, c, p)));
}

/** " · 2007" for a film, " · S2E5" for an episode. */
function filmBit(c: Clip): string {
	const f = c.film;
	if (!f) return "";
	if (c.kind === "show" && f.season) return ` · S${f.season}${f.episode ? "E" + f.episode : ""}`;
	return f.year ? ` · ${f.year}` : "";
}

/**
 * The people, places and ideas a clip links to, as small buttons. A click opens the note (the side bar then lists
 * every clip about it); right-click shows only their clips in the library.
 */
export function entityChips(el: HTMLElement, plugin: ClipsPlugin, list: Entity[], max = 6): void {
	for (const e of list.slice(0, max)) {
		const b = el.createEl("button", { cls: "oc-ent", text: e.name, attr: { type: "button", "data-kind": e.kind, "aria-label": `Open ${e.name}` } });
		b.addEventListener("click", (ev) => {
			ev.stopPropagation();
			void plugin.openNote(e.path, ev.ctrlKey || ev.metaKey);
		});
		onMenu(
			b,
			(ev) => {
				const m = new Menu();
				m.addItem((i) => i.setTitle(`Open ${e.name}`).setIcon("file-text").onClick(() => void plugin.openNote(e.path)));
				m.addItem((i) => i.setTitle("Only clips about this").setIcon("list-filter").onClick(() => plugin.openLibrary({ about: [e.path] })));
				showMenu(m, ev, { from: b });
			},
			true,
		);
	}
}

/** Clips that share people, ideas or tags with one clip, from any app. Enter opens the part picker. */
export class RelatedModal extends SuggestModal<RelatedClip> {
	private current: RelatedClip | null = null;

	constructor(
		private plugin: ClipsPlugin,
		private from: Clip,
		private list: RelatedClip[],
	) {
		super(plugin.app);
		backOnClose(this);
		this.setPlaceholder("Clips related to this one");
		this.setInstructions(
			pickerKeys("pick words", [
				{ command: "shift ↵", purpose: "put all in" },
				{ command: Platform.isMacOS ? "cmd ↵" : "ctrl ↵", purpose: "copy" },
			]),
		);
		// The same keys as Insert a clip: Shift+Enter puts the whole clip in, Ctrl+Enter copies it.
		for (const mod of ["Shift", "Mod"] as const) {
			this.scope.register([mod], "Enter", (e) => {
				e.preventDefault();
				const r = this.current;
				if (r) {
					this.close();
					if (mod === "Shift") void this.plugin.putClip(r.clip);
					else void this.plugin.copyClip(r.clip);
				}
				return false;
			});
		}
	}

	getSuggestions(query: string): RelatedClip[] {
		const q = query.trim().toLowerCase();
		return q ? this.list.filter((r) => (r.clip.text + " " + r.clip.source + " " + r.why.join(" ")).toLowerCase().includes(q)) : this.list;
	}

	renderSuggestion(r: RelatedClip, el: HTMLElement) {
		el.addClass("oc-related");
		el.createDiv({ cls: "oc-related-text", text: r.clip.text });
		const meta = el.createDiv({ cls: "oc-related-meta" });
		setIcon(meta.createSpan({ cls: "oc-src-icon" }), kindIcon(r.clip.kind));
		meta.createSpan({ text: r.clip.places[0]?.path === this.from.places[0]?.path ? "Same source" : r.clip.source });
		if (r.why.length) meta.createSpan({ cls: "oc-related-why", text: "Shares " + r.why.join(", ") });
		// Ctrl+Enter acts on the row the keys are on.
		el.addEventListener("mousemove", () => (this.current = r));
		new MutationObserver(() => {
			if (el.hasClass("is-selected")) this.current = r;
		}).observe(el, { attributes: true, attributeFilter: ["class"] });
	}

	onChooseSuggestion(r: RelatedClip) {
		this.plugin.pickPart(r.clip);
	}
}

/** A search for clips like this one: its rarest words. */
export function likeQuery(c: Clip): string {
	const seen = new Set<string>();
	return c.words.filter((w) => w.length > 4 && !seen.has(w) && seen.add(w)).slice(0, 3).join(" ");
}

export function openLink(url: string, plugin?: ClipsPlugin): void {
	if (plugin) plugin.openUrl(url);
	else window.open(url, "_blank");
}

// ---------------------------------------------------------------------------
// Uses
// ---------------------------------------------------------------------------

const HOW_LABEL = { embed: "Embedded", link: "Linked", quote: "Quoted" } as const;

/** Where a clip is used, newest first. Tap one to open that note at the clip. */
export class UsesModal extends Modal {
	constructor(
		private plugin: ClipsPlugin,
		private clip: Clip,
	) {
		super(plugin.app);
		backOnClose(this);
	}

	onOpen() {
		const { contentEl } = this;
		this.modalEl.addClass("oc-modal");
		this.setTitle(plural(this.clip.uses.length, "use"));
		contentEl.createDiv({ cls: "oc-uses-quote", text: this.clip.text });
		const list = contentEl.createDiv({ cls: "oc-uses" });
		for (const u of this.clip.uses) {
			const f = this.app.vault.getFileByPath(u.path);
			const row = list.createEl("button", { cls: "oc-use-row", attr: { type: "button" } });
			jumpRow(row, f?.basename ?? u.path, true);
			setIcon(row.createSpan({ cls: "oc-use-icon" }), u.how === "embed" ? "file-input" : u.how === "link" ? "link" : "quote");
			const body = row.createDiv({ cls: "oc-use-body" });
			body.createDiv({ cls: "oc-use-title", text: f?.basename ?? u.path });
			body.createDiv({ cls: "oc-use-meta", text: `${HOW_LABEL[u.how]} · ${when(u.since)}${f?.parent && f.parent.path !== "/" ? " · " + f.parent.path : ""}` });
			row.addEventListener("click", () => {
				this.close();
				void this.plugin.openUse(this.clip, u.path);
			});
		}
	}

	onClose() {
		this.contentEl.empty();
	}
}

// ---------------------------------------------------------------------------
// Tags
// ---------------------------------------------------------------------------

/**
 * Tags kept by this plugin for one or more clips. Tags already in the note are shown and cannot be removed
 * here (they live in the note). Tag ideas show when AI is set up.
 */
export class TagsModal extends Modal {
	private added = new Set<string>();
	private removed = new Set<string>();

	constructor(
		private plugin: ClipsPlugin,
		private clips: Clip[],
	) {
		super(plugin.app);
		backOnClose(this);
	}

	private own(c: Clip): string[] {
		return this.plugin.store.state(c.id).tags ?? [];
	}

	onOpen() {
		this.modalEl.addClass("oc-modal");
		this.setTitle(this.clips.length === 1 ? "Tags" : `Tags for ${plural(this.clips.length, "clip")}`);
		// Ctrl+Enter saves from anywhere in the box, a tag button too.
		this.scope.register(["Mod"], "Enter", (e) => {
			e.preventDefault();
			this.save();
			this.close();
			return false;
		});
		this.draw();
		if (this.plugin.ai.usable() && this.clips.length <= 24) void this.ideas();
	}

	private current(): string[] {
		const all = new Map<string, string>();
		for (const c of this.clips) for (const t of [...c.tags.filter((x) => !this.own(c).includes(x)), ...this.own(c)]) all.set(t.toLowerCase(), t);
		for (const t of this.added) all.set(t.toLowerCase(), t);
		for (const t of this.removed) all.delete(t.toLowerCase());
		return [...all.values()];
	}

	private fromNotes(t: string): boolean {
		return this.clips.some((c) => c.tags.some((x) => x.toLowerCase() === t.toLowerCase()) && !this.own(c).some((x) => x.toLowerCase() === t.toLowerCase()));
	}

	private ideaList: string[] = [];

	private draw() {
		const { contentEl } = this;
		contentEl.empty();
		const chips = contentEl.createDiv({ cls: "oc-tag-edit" });
		const cur = this.current();
		if (!cur.length) chips.createSpan({ cls: "oc-muted", text: "No tags yet." });
		for (const t of cur) {
			const chip = chips.createSpan({ cls: "oc-tag is-static", text: "#" + t });
			if (this.fromNotes(t)) chip.setAttr("aria-label", "From the note");
			else iconButton(chip, "x", "Remove", () => {
				this.added.delete(t);
				this.removed.add(t);
				this.draw();
			});
		}
		const input = contentEl.createEl("input", { cls: "oc-tag-input", attr: { type: "text", placeholder: "Add a tag, then Enter. Enter again saves.", enterkeyhint: "done" } });
		const sugg = contentEl.createDiv({ cls: "oc-tag-sugg" });
		const all = this.plugin.store.allTags();
		const showSugg = () => {
			sugg.empty();
			const q = input.value.trim().toLowerCase().replace(/^#/, "");
			const have = new Set(this.current().map((t) => t.toLowerCase()));
			// Loose like Obsidian's search: "dpwk" finds #deep-work, the closest fit first.
			const list = rankTags(all, q).filter((t) => !have.has(t.tag.toLowerCase())).slice(0, 12);
			for (const t of list) {
				const b = sugg.createEl("button", { cls: "oc-tag", text: "#" + t.tag, attr: { type: "button" } });
				b.addEventListener("click", () => add(t.tag));
			}
		};
		const add = (raw: string) => {
			const t = raw.trim().replace(/^#/, "").replace(/\s+/g, "-");
			if (!t) return;
			this.removed.delete(t);
			this.added.add(t);
			this.draw();
			window.setTimeout(() => this.contentEl.querySelector<HTMLInputElement>(".oc-tag-input")?.focus(), 0);
		};
		input.addEventListener("input", showSugg);
		input.addEventListener("keydown", (e) => {
			if (e.isComposing) return;
			if (e.key === "Enter" && !(e.ctrlKey || e.metaKey)) {
				e.preventDefault();
				// Enter with nothing typed saves, so the keyboard needs no trip to the Save button.
				if (!input.value.trim()) {
					this.save();
					this.close();
				} else add(input.value);
			}
		});
		showSugg();
		if (this.ideaList.length) {
			const have = new Set(this.current().map((t) => t.toLowerCase()));
			const fresh = this.ideaList.filter((t) => !have.has(t.toLowerCase()));
			if (fresh.length) {
				const box = contentEl.createDiv({ cls: "oc-ideas" });
				box.createDiv({ cls: "oc-ideas-label", text: "Ideas" });
				const row = box.createDiv({ cls: "oc-tag-sugg" });
				for (const t of fresh) row.createEl("button", { cls: "oc-tag is-idea", text: "#" + t, attr: { type: "button" } }).addEventListener("click", () => add(t));
			}
		}
		const bar = contentEl.createDiv({ cls: "modal-button-container" });
		bar.createEl("button", { text: "Save", cls: "mod-cta" }).addEventListener("click", () => {
			this.save();
			this.close();
		});
		bar.createEl("button", { text: "Cancel" }).addEventListener("click", () => this.close());
		if (!Platform.isMobile) window.setTimeout(() => input.focus(), 0);
	}

	private async ideas() {
		const ideas = await this.plugin.ai.tagIdeas(
			this.clips.map((c) => ({ id: c.id, text: c.text, note: c.places[0].note })),
			this.plugin.store.allTags().map((t) => t.tag),
		);
		const count = new Map<string, number>();
		for (const list of Object.values(ideas)) for (const t of list) count.set(t, (count.get(t) ?? 0) + 1);
		this.ideaList = [...count.entries()].sort((a, b) => b[1] - a[1]).map((x) => x[0]).slice(0, 10);
		if (!this.ideaList.length || !this.modalEl.isConnected) return;
		// Keep what is being typed: the box is drawn again with the ideas.
		const was = this.contentEl.querySelector<HTMLInputElement>(".oc-tag-input");
		const typed = was?.value ?? "";
		const focused = !!was && was === this.contentEl.doc.activeElement;
		const caret = was?.selectionStart ?? typed.length;
		this.draw();
		const now = this.contentEl.querySelector<HTMLInputElement>(".oc-tag-input");
		if (now && typed) {
			now.value = typed;
			now.dispatchEvent(new Event("input"));
		}
		if (now && focused) {
			now.focus();
			now.setSelectionRange(caret, caret);
		}
	}

	private save() {
		for (const c of this.clips) {
			const own = new Set(this.own(c));
			for (const t of this.added) if (!c.tags.some((x) => x.toLowerCase() === t.toLowerCase()) || own.has(t)) own.add(t);
			for (const t of this.removed) for (const o of [...own]) if (o.toLowerCase() === t.toLowerCase()) own.delete(o);
			const st = this.plugin.store.state(c.id);
			this.plugin.store.setState(c.id, { ...st, tags: [...own] });
			this.plugin.store.refreshTags(c.id);
		}
		new Notice(this.clips.length === 1 ? "Tags saved" : `Tags saved for ${plural(this.clips.length, "clip")}`);
	}

	onClose() {
		this.contentEl.empty();
	}
}

// ---------------------------------------------------------------------------
// Pickers
// ---------------------------------------------------------------------------

/** Pick a note, recent ones first. Type to search like the quick switcher. */
export class NotePicker extends FuzzySuggestModal<TFile> {
	constructor(
		app: App,
		private onPick: (f: TFile) => void,
		placeholder = "Put it in which note?",
	) {
		super(app);
		backOnClose(this);
		this.setPlaceholder(placeholder);
		this.setInstructions(pickerKeys("pick"));
	}

	getItems(): TFile[] {
		const recent = this.app.workspace.getLastOpenFiles();
		const files = this.app.vault.getMarkdownFiles();
		const rank = (f: TFile) => {
			const i = recent.indexOf(f.path);
			return i < 0 ? 1000 : i;
		};
		return files.sort((a, b) => rank(a) - rank(b) || b.stat.mtime - a.stat.mtime);
	}

	getItemText(f: TFile): string {
		return f.path.replace(/\.md$/, "");
	}

	onChooseItem(f: TFile): void {
		this.onPick(f);
	}
}

/** Pick a folder. */
export class FolderPicker extends FuzzySuggestModal<TFolder> {
	constructor(
		app: App,
		private onPick: (f: TFolder) => void,
	) {
		super(app);
		backOnClose(this);
		this.setPlaceholder("Pick a folder");
		this.setInstructions(pickerKeys("pick"));
	}

	getItems(): TFolder[] {
		return this.app.vault.getAllFolders(true);
	}

	getItemText(f: TFolder): string {
		return f.path === "/" ? "(Whole vault)" : f.path;
	}

	onChooseItem(f: TFolder): void {
		this.onPick(f);
	}
}

/** Pick from a list with search (sources, tags). Used by filters. */
export class ListPicker<T> extends FuzzySuggestModal<{ label: string; hint: string; value: T }> {
	constructor(
		app: App,
		private items: { label: string; hint: string; value: T }[],
		private onPick: (v: T) => void,
		placeholder: string,
	) {
		super(app);
		backOnClose(this);
		this.setPlaceholder(placeholder);
		this.setInstructions(pickerKeys("pick"));
	}

	getItems() {
		return this.items;
	}

	getItemText(i: { label: string }) {
		return i.label;
	}

	renderSuggestion(m: FuzzyMatch<{ label: string; hint: string; value: T }>, el: HTMLElement) {
		el.addClass("oc-pick-row");
		el.createSpan({ text: m.item.label });
		if (m.item.hint) el.createSpan({ cls: "oc-pick-hint", text: m.item.hint });
	}

	onChooseItem(i: { value: T }) {
		this.onPick(i.value);
	}
}

export function placeLabel(plugin: ClipsPlugin, p: Place): string {
	return plugin.store.titleOf(p.path) + (p.where ? " · " + p.where : "");
}
