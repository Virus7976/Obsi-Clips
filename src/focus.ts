// Keeping the keyboard in place when a screen draws itself again, or a menu or pop-up closes.
import type { Modal } from "obsidian";

const ROWS = ".oc-card, [data-oc-key]";

/** A key to find a row again after a redraw: a card's clip, or the row's own data-oc-key. */
function rowKey(el: HTMLElement): string {
	const row = el.closest<HTMLElement>(ROWS);
	if (!row) return "";
	if (row.hasClass("oc-card") && row.dataset.id) return `.oc-card[data-id="${CSS.escape(row.dataset.id)}"]`;
	return row.dataset.ocKey ? `[data-oc-key="${CSS.escape(row.dataset.ocKey)}"]` : "";
}

/** Where the keyboard is now, and how to get back there. */
export interface Spot {
	el: HTMLElement;
	doc: Document;
	/** The row again: the same element, the same clip or row after a redraw, else the row now in its place. */
	find(): HTMLElement | null;
}

/** Remembers [from] (else what has the keyboard now), to put the keyboard back later. Null on the page itself. */
export function spot(from?: HTMLElement | null): Spot | null {
	const el = from ?? (activeDocument.activeElement as HTMLElement | null);
	if (!el || el === el.doc.body) return null;
	const key = rowKey(el);
	const root = el.closest<HTMLElement>(".workspace-leaf-content, .modal-container");
	const rows = () => (root ? Array.from(root.querySelectorAll<HTMLElement>(ROWS)) : []);
	const row = el.closest<HTMLElement>(ROWS);
	const at = row ? rows().indexOf(row) : -1;
	return {
		el,
		doc: el.doc,
		find: () => {
			if (el.isConnected) return el;
			if (!root?.isConnected) return null;
			const same = key ? root.querySelector<HTMLElement>(key) : null;
			if (same) return same;
			// The row went away (archived, say): the one now in its place.
			const now = rows();
			return at >= 0 && now.length ? now[Math.min(at, now.length - 1)] : null;
		},
	};
}

/**
 * When [m] closes and the keyboard was left on the page, it goes back to what opened it. Obsidian's pick lists
 * leave it on the page, so a keyboard user would have to find their place again.
 */
export function backOnClose(m: Modal, from?: HTMLElement | null): void {
	const s = spot(from);
	if (!s) return;
	const close = m.onClose.bind(m);
	m.onClose = () => {
		close();
		const back = () => {
			const a = s.doc.activeElement;
			// Another pop-up is open (not this one, which stays a moment while it fades).
			const other = Array.from(s.doc.querySelectorAll(".modal-container")).some((c) => c !== m.containerEl);
			if ((a && a !== s.doc.body) || other) return;
			s.find()?.focus({ preventScroll: true });
		};
		window.setTimeout(back, 0);
		window.setTimeout(back, 200);
	};
}

/** What a control is, to find it again after a redraw: its key, else its kind and words. */
function focusId(el: HTMLElement): string {
	return el.dataset.ocKey || `${el.tagName}:${el.getAttribute("type") ?? ""}:${(el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 60)}`;
}

/**
 * Draws [box] again and keeps the keyboard where it was: on the same control (a tab, a button with the same
 * words), else the nearest one. A pop-up that draws itself again would otherwise drop the cursor on the page.
 */
export function keepFocus(box: HTMLElement, draw: () => void): void {
	const sel = "button:not([disabled]), input, select, textarea, a[href], [tabindex]:not([tabindex='-1'])";
	const all = () => Array.from(box.querySelectorAll<HTMLElement>(sel));
	const a = box.doc.activeElement as HTMLElement | null;
	const was = a && a !== box && box.contains(a) ? a : null;
	const key = was ? focusId(was) : "";
	const at = was ? all().indexOf(was) : -1;
	draw();
	if (!was || (was.isConnected && box.doc.activeElement === was)) return;
	const list = all();
	if (!list.length) return;
	const near = (els: HTMLElement[]) => els.sort((x, y) => Math.abs(list.indexOf(x) - at) - Math.abs(list.indexOf(y) - at))[0];
	(near(list.filter((el) => focusId(el) === key)) ?? list[Math.max(0, Math.min(at, list.length - 1))]).focus({ preventScroll: true });
}

const keyHandlers = new WeakMap<HTMLElement, (e: KeyboardEvent) => boolean>();

/**
 * The keys of one row or button (Enter, Space, a clip's letters). They run from its own keydown, and from the
 * view's key scope (see nav.ts), which is asked first. [fn] gives true when it used the key.
 */
export function onKeys(el: HTMLElement, fn: (e: KeyboardEvent) => boolean): void {
	keyHandlers.set(el, fn);
	el.addEventListener("keydown", (e) => {
		if (e.defaultPrevented || e.target !== el) return;
		if (fn(e)) e.preventDefault();
	});
}

/** Runs the keys [el] has from onKeys. True when it used the key. */
export function ownKey(el: HTMLElement, e: KeyboardEvent): boolean {
	return keyHandlers.get(el)?.(e) ?? false;
}
