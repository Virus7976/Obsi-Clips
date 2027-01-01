// One keyboard cursor for the side bar and the library: which row has it, where each key moves it, and a line
// at the bottom that says the keys of the place you are on.
//
// Clips owns the keys in its own views. It takes them in the view's key scope, which Obsidian asks before any
// plugin hears the key, so Sidebar Jump sees them as used and leaves them alone. Keys Clips has no use for
// (H and L for tabs, : for commands) still go on to Sidebar Jump.
import { ItemView, Platform, Scope } from "obsidian";
import type ClipsPlugin from "./main";
import { ownKey } from "./focus";
import { menuOpenOrJustShut } from "./ui";

/** What a row is: it decides what h and l do on it. */
export type StopKind = "card" | "group" | "item" | "button";

/** Marks [el] as a row the cursor stops on. */
export function stop(el: HTMLElement, kind: StopKind): HTMLElement {
	el.setAttr("data-oc-stop", kind);
	if (!el.hasAttribute("tabindex") && !/^(BUTTON|A|INPUT)$/.test(el.tagName)) el.tabIndex = 0;
	return el;
}

export interface NavPlace {
	plugin: ClipsPlugin;
	view: ItemView;
	/** The whole view. */
	root: HTMLElement;
	/** The buttons at the top. */
	toolbar: HTMLElement;
	search: HTMLInputElement;
	/** Cards side by side: h j k l move as it looks. */
	grid?: () => boolean;
	/** Draws every card, for G. */
	all?: () => void;
	/** Draws the next page of cards. True when there were more. */
	load?: () => boolean;
	/** Shows more clips, for n. */
	more?: () => void;
	/** Searches deeper with AI. False when it cannot now. */
	deeper?: () => boolean;
	/** Opens the Filter menu. */
	filter?: () => void;
	/** Esc steps back one thing first (stops selecting, say). True when it did. */
	escape?: () => boolean;
	/** Esc with nothing to step back from. */
	back: () => void;
	/** Opens the list of keys. */
	help: () => void;
}

const SECOND_KEY_MS = 1000;
const TOOL = ".clickable-icon, .text-icon-button, button, [role='button']";
/** What counts as a button inside a row, for Tab and h / l on it. */
const CONTROL = "button:not([disabled]), input[type='checkbox'], a[href], [role='button'][tabindex]";

export class Nav {
	/** The row the cursor was on last: the list goes back there from the search box and the toolbar. */
	private lastKey = "";
	private lastTool = -1;
	private pending = "";
	private pendingAt = 0;
	private count = "";
	private hintsEl: HTMLElement | null = null;

	constructor(private at: NavPlace) {
		const { view, root } = at;
		// The view's own key scope: asked before Sidebar Jump and before Obsidian's hotkeys.
		if (!view.scope) view.scope = new Scope(view.app.scope);
		// A catch-all handler that gives nothing back lets the key go on to Obsidian's hotkeys (Ctrl+P and the rest).
		view.scope.register(null, null, (e) => (this.key(e) ? false : undefined));
		// If the view is not the active one yet (the first key after a click elsewhere), the keys still work.
		view.registerDomEvent(root, "keydown", (e) => {
			if (!e.defaultPrevented && this.key(e)) e.preventDefault();
		});
		view.registerDomEvent(root, "focusin", (e) => {
			const t = e.target as HTMLElement;
			const row = t.closest<HTMLElement>("[data-oc-stop]");
			if (row && root.contains(row)) this.lastKey = keyOf(row);
			const tools = this.tools();
			if (tools.includes(t)) this.lastTool = tools.indexOf(t);
			// The keys go to this view's scope only while it is the active view.
			const ws = view.app.workspace;
			if (ws.getActiveViewOfType(ItemView) !== view) ws.setActiveLeaf(view.leaf, { focus: false });
			this.hint();
		});
		view.registerDomEvent(root, "focusout", () => window.setTimeout(() => this.hint(), 0));
		if (!Platform.isMobile) {
			this.hintsEl = root.createDiv({ cls: "oc-key-hints prompt-instructions" });
			this.hint();
		}
	}

	/** The hints line moves to the bottom again after the view draws its parts anew. */
	keepHintsLast() {
		if (this.hintsEl && this.hintsEl.parentElement === this.at.root && this.at.root.lastElementChild !== this.hintsEl) this.at.root.appendChild(this.hintsEl);
	}

	/** The rows the cursor stops on, in the order you see them. Rows in a folded group are hidden, so not here. */
	stops(): HTMLElement[] {
		return Array.from(this.at.root.querySelectorAll<HTMLElement>("[data-oc-stop]")).filter((el) => el.getClientRects().length > 0 && !this.at.toolbar.contains(el));
	}

	/** The buttons inside a row, as they look: top line first, left to right. */
	controls(row: HTMLElement): HTMLElement[] {
		// Only this row's own buttons: not those of a row inside it.
		const all = Array.from(row.querySelectorAll<HTMLElement>(CONTROL)).filter((el) => el.parentElement?.closest("[data-oc-stop]") === row && el.getClientRects().length > 0 && !el.hasClass("is-hidden"));
		const at = new Map(all.map((el) => [el, el.getBoundingClientRect()] as const));
		const box = (el: HTMLElement) => at.get(el) ?? el.getBoundingClientRect();
		return all.sort((x, y) => {
			const a = box(x);
			const b = box(y);
			return Math.abs(a.top - b.top) > 6 ? a.top - b.top : a.left - b.left;
		});
	}

	private tools(): HTMLElement[] {
		const all = Array.from(this.at.toolbar.querySelectorAll<HTMLElement>(TOOL)).filter((el) => el.getClientRects().length > 0 && !el.hasClass("is-hidden"));
		return all.filter((el) => !all.some((o) => o !== el && o.contains(el)));
	}

	/** The row the cursor was on last, else the first clip, else the first row. */
	current(): HTMLElement | null {
		const rows = this.stops();
		return rows.find((r) => keyOf(r) === this.lastKey) ?? rows.find((r) => r.dataset.ocStop === "card") ?? rows[0] ?? null;
	}

	/** Puts the cursor on the list: the row it was on last. */
	toList(): boolean {
		const r = this.current();
		if (!r) return false;
		this.go(r);
		return true;
	}

	private go(el: HTMLElement | null | undefined) {
		if (!el) return;
		el.focus({ preventScroll: true });
		el.scrollIntoView({ block: "nearest" });
	}

	/** One key. True when Clips used it. */
	key(e: KeyboardEvent): boolean {
		const { root, plugin } = this.at;
		const a = root.doc.activeElement as HTMLElement | null;
		if (!a || !root.contains(a) || e.isComposing || e.altKey) return false;
		// A text box keeps its keys. A card's tick box is a button like the others.
		if (a.closest("input:not([type='checkbox']):not([type='radio']), textarea, select, [contenteditable='true']")) return false;
		// A menu or pop-up has its own keys. The Esc that just closed a menu is the menu's too.
		if (root.doc.querySelector(".menu, .modal-container") || menuOpenOrJustShut()) return false;
		const key = e.key;
		const ctrl = e.ctrlKey || e.metaKey;
		const vim = plugin.settings.vimKeys;
		const tools = this.tools();
		const onTool = tools.includes(a);
		const row = a.closest<HTMLElement>("[data-oc-stop]");
		const inRow = !!row && row !== a;

		// A second key: gg, gi, za.
		const before = performance.now() - this.pendingAt < SECOND_KEY_MS ? this.pending : "";
		this.pending = "";
		if (before === "g" && !ctrl) {
			if (key === "g") return this.top();
			if (key === "i") return this.toSearch();
			return true;
		}
		if (before === "z" && !ctrl && key === "a" && row && !inRow) return own(row, new KeyboardEvent("keydown", { key: " " }));

		// Counts, as in Vim: 3j.
		if (vim && !ctrl && /^[0-9]$/.test(key) && (key !== "0" || this.count)) {
			this.count += key;
			return true;
		}
		const n = Math.max(1, Math.min(Number(this.count) || 1, 999));
		this.count = "";

		const dir = !ctrl ? (key === "ArrowDown" || (vim && key === "j") ? "down" : key === "ArrowUp" || (vim && key === "k") ? "up" : key === "ArrowLeft" || (vim && key === "h") ? "left" : key === "ArrowRight" || (vim && key === "l") ? "right" : "") : "";

		if (onTool) {
			if (dir === "left" || dir === "right") {
				const i = tools.indexOf(a) + (dir === "left" ? -1 : 1);
				if (tools[i]) tools[i].focus();
				return true;
			}
			if (dir === "down") return this.toList() || true;
			if (dir === "up") return true;
			if (key === "Enter" || key === " ") {
				if (!own(a, e)) a.click();
				return true;
			}
			if (key === "Escape") {
				this.at.back();
				return true;
			}
			if (vim && !ctrl && (key === "/" || key === "g")) return key === "/" ? this.toSearch() : this.wait("g");
			if (vim && !ctrl && key === "?") return this.help();
			return false;
		}

		// On a button inside a row (reached with Tab): l / Tab and h / Shift+Tab move along the row's buttons, left
		// to right; past either end, or with Esc, back to the row. j and k move on from the row, as on the row.
		if (inRow && row) {
			const ctl = this.controls(row);
			const tab = key === "Tab" && !ctrl;
			if (dir === "left" || dir === "right" || tab) {
				const by = dir === "left" || (tab && e.shiftKey) ? -1 : 1;
				this.go(ctl[ctl.indexOf(a) + by] ?? row);
				return true;
			}
			if (key === "Escape") {
				this.go(row);
				return true;
			}
			if (dir === "up" || dir === "down") return this.vertical(row, dir === "down" ? n : -n);
			if (ctrl) return false;
			if (key === "Enter" || key === " ") {
				if (!own(a, e)) a.click();
				return true;
			}
			// The clip's letters (c, s, m and the rest) still act on its clip.
			if (own(row, e)) return true;
			if (vim && key === "?") return this.help();
			return key.length === 1 && !"HL:qK".includes(key);
		}

		// Not on a row (the pane itself, after the side bar opened): the keys start on the list.
		if (!row) {
			if (dir || key === "Home" || key === "End" || (vim && !ctrl && (key === "G" || key === "g"))) {
				if (key === "g") return this.wait("g");
				return this.toList();
			}
			if (key === "Escape") {
				this.at.back();
				return true;
			}
			return false;
		}

		// Tab goes into the row's buttons (Copy, Star, More, tags), Shift+Tab to its last one.
		if (key === "Tab" && !ctrl) {
			const ctl = this.controls(row);
			if (!ctl.length) return false;
			this.go(e.shiftKey ? ctl[ctl.length - 1] : ctl[0]);
			return true;
		}
		if (dir === "down" || dir === "up") return this.vertical(row, dir === "down" ? n : -n);
		if (dir === "left") return this.left(row);
		if (dir === "right") return this.right(row);
		if (key === "Home") return this.top();
		if (key === "End" || (vim && !ctrl && key === "G")) return this.bottom();
		if (vim && ctrl && (key === "d" || key === "u")) return this.vertical(row, key === "d" ? 5 : -5);

		// The row's own keys: Enter, Space and the letters of a clip.
		if (own(row, e)) return true;

		if (key === "Escape") {
			if (!this.at.escape?.()) this.at.back();
			return true;
		}
		if (ctrl) return false;
		if (key === "Enter" || key === " ") {
			row.click();
			return true;
		}
		if (!vim) return false;
		if (key === "g" || key === "z") return this.wait(key);
		if (key === "/") return this.toSearch();
		if (key === "?") return this.help();
		if (key === "m") {
			row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
			return true;
		}
		if (key === "n" && this.at.more) {
			this.at.more();
			return true;
		}
		if (key === "d" && this.at.deeper) {
			this.at.deeper();
			return true;
		}
		if (key === "f" && this.at.filter) {
			this.at.filter();
			return true;
		}
		if (key === "{" || key === "}") return this.group(row, key === "}" ? 1 : -1);
		// Other letters are not Clips keys. They stay here, so no other plugin moves a second cursor in the list.
		// H and L (the tab before and after), : (commands), q and K go on to Sidebar Jump.
		return key.length === 1 && !"HL:qK".includes(key);
	}

	private wait(p: string): boolean {
		this.pending = p;
		this.pendingAt = performance.now();
		return true;
	}

	private toSearch(): boolean {
		this.at.search.focus();
		this.at.search.select();
		return true;
	}

	private help(): boolean {
		this.at.help();
		return true;
	}

	private top(): boolean {
		this.go(this.stops()[0]);
		return true;
	}

	private bottom(): boolean {
		this.at.all?.();
		const rows = this.stops();
		this.go(rows[rows.length - 1]);
		return true;
	}

	/** j and k: the next row down or up. k on the first row goes up to the buttons at the top. */
	private vertical(row: HTMLElement, by: number): boolean {
		let at = row;
		for (let i = 0; i < Math.abs(by); i++) {
			const find = () => (this.at.grid?.() ? this.beside(at, by > 0 ? "down" : "up") : this.step(at, by > 0 ? 1 : -1));
			let next = find();
			// The cards below are drawn as you scroll: draw the next page, then look again.
			if (!next && by > 0 && this.at.load?.()) next = find();
			if (!next) {
				if (by < 0 && i === 0) return this.toTools();
				break;
			}
			at = next;
		}
		this.go(at);
		return true;
	}

	private step(row: HTMLElement, by: 1 | -1): HTMLElement | null {
		const rows = this.stops();
		return rows[rows.indexOf(row) + by] ?? null;
	}

	private toTools(): boolean {
		const tools = this.tools();
		(tools[this.lastTool] ?? tools[0])?.focus();
		return true;
	}

	/** h: in the grid, the card to the left. In the side bar: a group folds; a row goes up to its group. */
	private left(row: HTMLElement): boolean {
		if (this.at.grid?.() && row.dataset.ocStop !== "group") {
			const to = this.beside(row, "left");
			if (to) this.go(to);
			return true;
		}
		if (row.dataset.ocStop === "group" && row.getAttribute("aria-expanded") === "true") {
			row.click();
			// A group that draws itself again: back on the same group.
			this.again(row);
			return true;
		}
		this.go(this.parent(row));
		return true;
	}

	/** l: in the grid, the card to the right. A folded group opens; an open one goes to its first row; a row opens. */
	private right(row: HTMLElement): boolean {
		if (this.at.grid?.() && row.dataset.ocStop !== "group") {
			const to = this.beside(row, "right");
			if (to) this.go(to);
			return true;
		}
		if (row.dataset.ocStop === "group") {
			if (row.getAttribute("aria-expanded") === "false") {
				row.click();
				this.again(row);
			} else {
				const next = this.step(row, 1);
				if (next && this.parent(next) === row) this.go(next);
			}
			return true;
		}
		if (!own(row, new KeyboardEvent("keydown", { key: "Enter" }))) row.click();
		return true;
	}

	/** After a click that draws the list again: the cursor on the same row. */
	private again(row: HTMLElement) {
		const k = keyOf(row);
		window.setTimeout(() => {
			if (row.isConnected) return;
			const same = this.stops().find((r) => keyOf(r) === k);
			this.go(same);
		}, 0);
	}

	/** The group a row is in: its heading. */
	private parent(row: HTMLElement): HTMLElement | null {
		const box = row.parentElement?.closest<HTMLElement>(".search-result, .oc-group");
		const head = box ? Array.from(box.querySelectorAll<HTMLElement>("[data-oc-stop='group']")).find((g) => g.closest(".search-result, .oc-group") === box) : null;
		return head && head !== row ? head : null;
	}

	/** { and }: the next or last group heading. */
	private group(row: HTMLElement, by: 1 | -1): boolean {
		const rows = this.stops();
		const i = rows.indexOf(row);
		const heads = rows.filter((r) => r.dataset.ocStop === "group");
		const to = by > 0 ? heads.find((h) => rows.indexOf(h) > i) : heads.reverse().find((h) => rows.indexOf(h) < i);
		this.go(to);
		return true;
	}

	/** The row beside [row] as it looks on screen, for cards side by side. */
	private beside(row: HTMLElement, way: "up" | "down" | "left" | "right"): HTMLElement | null {
		const r = row.getBoundingClientRect();
		const cx = (r.left + r.right) / 2;
		const rows = this.stops().filter((s) => s !== row);
		const box = (s: HTMLElement) => s.getBoundingClientRect();
		if (way === "left" || way === "right") {
			const line = rows.filter((s) => {
				const b = box(s);
				return Math.min(b.bottom, r.bottom) - Math.max(b.top, r.top) > Math.min(b.height, r.height) / 2 && (way === "left" ? b.right <= r.left + 2 : b.left >= r.right - 2);
			});
			line.sort((x, y) => Math.abs((box(x).left + box(x).right) / 2 - cx) - Math.abs((box(y).left + box(y).right) / 2 - cx));
			return line[0] ?? null;
		}
		const ahead = rows.filter((s) => (way === "down" ? box(s).top >= r.bottom - 2 : box(s).bottom <= r.top + 2));
		if (!ahead.length) return null;
		const edge = way === "down" ? Math.min(...ahead.map((s) => box(s).top)) : Math.max(...ahead.map((s) => box(s).bottom));
		const line = ahead.filter((s) => Math.abs((way === "down" ? box(s).top : box(s).bottom) - edge) < 8);
		line.sort((x, y) => Math.abs((box(x).left + box(x).right) / 2 - cx) - Math.abs((box(y).left + box(y).right) / 2 - cx));
		return line[0] ?? null;
	}

	/** The keys of the place the cursor is on, at the bottom of the view. */
	hint() {
		const el = this.hintsEl;
		if (!el) return;
		el.empty();
		const { root, plugin } = this.at;
		const a = root.doc.activeElement as HTMLElement | null;
		const shown = !!a && root.contains(a) && plugin.settings.keyHints;
		el.toggleClass("is-hidden", !shown);
		if (!shown || !a) return;
		const vim = plugin.settings.vimKeys;
		const grid = !!this.at.grid?.();
		const v = (vimKey: string, arrow: string) => (vim ? vimKey : arrow);
		const row = a.closest<HTMLElement>("[data-oc-stop]");
		let keys: [string, string][];
		if (a === this.at.search) keys = [["↵", "to the list"], ["esc", "to the list"]];
		else if (this.tools().includes(a)) keys = [[v("h l", "← →"), "move"], ["↵", "press"], [v("j", "↓"), "back to the list"]];
		else if (row && row !== a) keys = [[v("h l", "← →") + " tab", "move"], ["↵", "press"], ["esc", row.dataset.ocStop === "card" ? "back to the clip" : "back to the row"]];
		else if (row?.dataset.ocStop === "card")
			keys = grid
				? [[v("h j k l", "← ↓ ↑ →"), "move"], ["↵", "pick words"], ["tab", "its buttons"], ...(vim ? ([["m", "menu"], ["gi", "search"]] as [string, string][]) : [])]
				: [[v("j k", "↓ ↑"), "move"], [v("l", "→ ↵"), "pick words"], [v("h", "←"), "to its group"], ["tab", "its buttons"], ...(vim ? ([["m", "menu"], ["gi", "search"]] as [string, string][]) : [])];
		else if (row?.dataset.ocStop === "group") keys = [[v("j k", "↓ ↑"), "move"], [v("h", "←"), "fold"], [v("l", "→"), "open"], ...(vim ? ([["gi", "search"]] as [string, string][]) : [])];
		else keys = [[v("j k", "↓ ↑"), "move"], ["↵", "press"], ...(vim ? ([["gi", "search"]] as [string, string][]) : [])];
		if (vim) keys.push(["?", "all keys"]);
		for (const [k, what] of keys) {
			const p = el.createDiv({ cls: "prompt-instruction" });
			p.createSpan({ cls: "prompt-instruction-command", text: k });
			p.createSpan({ text: what });
		}
	}
}

/** A row's name, to find it again after the list draws anew. */
function keyOf(el: HTMLElement): string {
	return el.dataset.id ? "id:" + el.dataset.id : el.dataset.ocKey ? "key:" + el.dataset.ocKey : "";
}

/** The row's own key handler (see ownKey). True when it used the key. */
function own(el: HTMLElement, e: KeyboardEvent): boolean {
	return ownKey(el, e);
}
