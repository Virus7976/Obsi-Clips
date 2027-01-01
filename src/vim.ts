// Vim keys for the side bar and the library: move, act on clips and press the buttons without the mouse.
import { Modal, type App } from "obsidian";
import type ClipsPlugin from "./main";
import { backOnClose } from "./focus";

/** The keys, for the help list. Arrow keys always work; the letters only with Vim keys on. */
export const VIM_KEYS: [string, string][] = [
	["j  k", "Down or up one row"],
	["h  l", "Side bar: h goes up to the group, then folds it. l opens a group, or picks words. Library: left or right"],
	["gg  G", "First or last row"],
	["Ctrl+d  Ctrl+u", "Down or up 5 rows"],
	["{  }", "Last or next group"],
	["k", "On the first row: up to the buttons at the top. h and l move along them, j comes back"],
	["gi  /", "Search. Enter or Esc goes back to the list"],
	["Enter", "Pick the words and the way to put it in"],
	["Ctrl+Enter", "Put all of it in, the default way"],
	["Space  za", "Show all of the clip"],
	["y  c", "Copy, the default way"],
	["o", "Open where it came from"],
	["s", "Star or unstar"],
	["p", "Change its colour"],
	["u", "Where it is used"],
	["r", "Related clips: the same people, ideas or tags"],
	["m  Menu key", "The menu of the row"],
	["Tab", "Into the clip's buttons: Put in note, Copy, Star, More, tags, used. h and l (or Tab) move along them, Enter presses, Esc goes back to the clip"],
	["n", "Show more"],
	["f", "Filter"],
	["d", "Search deeper with AI"],
	["3j", "A number first moves that many rows"],
	["Esc", "Stop selecting, or back to your note"],
	["?", "This list"],
];

export interface SearchPlace {
	plugin: ClipsPlugin;
	search: HTMLInputElement;
	/** Puts the cursor on the list, on the row it was on last. False when the list is empty. */
	toList: () => boolean;
	/** Up to the buttons at the top. */
	toTools: () => void;
	/** Empties the search. */
	clear: () => void;
	/** Searches deeper with AI. False when it cannot now. */
	deeper?: () => boolean;
	/** Runs a search that waits for a pause in typing, now. */
	flush?: () => void;
}

/**
 * Keys in the search box. Enter, Down and Esc go to the list, so the search is kept and the list is one key
 * away. Esc with an empty list goes back to your note. With Vim keys off, Esc empties the box first, as before.
 */
export function searchKeys(at: SearchPlace): (e: KeyboardEvent) => void {
	return (e: KeyboardEvent) => {
		if (e.isComposing || e.altKey) return;
		if (e.key === "Enter" || e.key === "ArrowDown" || e.key === "Escape") at.flush?.();
		// "Enter searches deeper with AI" in Settings: Enter asks AI, and the list moves to what it finds.
		if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey && at.plugin.settings.ai.enter && at.deeper?.()) {
			e.preventDefault();
			return;
		}
		if ((e.key === "ArrowDown" || e.key === "Enter") && !e.ctrlKey && !e.metaKey) {
			if (at.toList()) e.preventDefault();
			return;
		}
		if (e.key === "ArrowUp" && !e.ctrlKey && !e.metaKey) {
			e.preventDefault();
			at.toTools();
			return;
		}
		if (e.key !== "Escape") return;
		e.preventDefault();
		e.stopPropagation();
		if (!at.plugin.settings.vimKeys && at.search.value) {
			at.clear();
			return;
		}
		if (!at.toList()) at.plugin.target.backToNote();
	};
}

/**
 * The place of a list, kept while its tab is hidden behind another one. A hidden list has no scroll place: one
 * drawn again there would come back at its top.
 */
export class ListPlace {
	private top = 0;

	constructor(private el: HTMLElement) {
		el.addEventListener("scroll", () => {
			if (!this.waiting && el.isShown()) this.top = el.scrollTop;
		});
	}

	/** Set while hidden: goes on when the list shows again. */
	private waiting = false;

	get(): number {
		return this.waiting || !this.el.isShown() ? this.top : this.el.scrollTop;
	}

	set(top: number) {
		this.top = top;
		this.waiting = !this.el.isShown();
		if (!this.waiting) this.el.scrollTop = top;
	}

	/** The view shows, or has a new size. */
	shown() {
		if (this.waiting && this.el.isShown()) this.set(this.top);
	}
}

/**
 * Keeps the cursor on the same row when a view draws again: the same clip or row (by its key), else the row now
 * in its place. Call before, then call what it returns after. A cursor you moved meanwhile is left alone.
 */
export function holdFocus(box: HTMLElement): () => void {
	const a = activeDocument.activeElement as HTMLElement | null;
	const row = a && box.contains(a) ? a.closest<HTMLElement>("[data-oc-stop], .oc-card") : null;
	if (!a || !row) return () => undefined;
	const sel = row.dataset.id ? `.oc-card[data-id="${CSS.escape(row.dataset.id)}"]` : row.dataset.ocKey ? `[data-oc-key="${CSS.escape(row.dataset.ocKey)}"]` : "";
	const rows = () => Array.from(box.querySelectorAll<HTMLElement>("[data-oc-stop]")).filter((r) => r.getClientRects().length > 0);
	const at = rows().indexOf(row);
	return () => {
		if (a.isConnected) return;
		const now = activeDocument.activeElement;
		if (now && now !== activeDocument.body) return;
		const same = sel ? box.querySelector<HTMLElement>(sel) : null;
		const list = rows();
		(same && same.getClientRects().length ? same : at >= 0 ? list[Math.min(at, list.length - 1)] : null)?.focus({ preventScroll: true });
	};
}

export class KeysModal extends Modal {
	constructor(app: App) {
		super(app);
		backOnClose(this);
	}
	onOpen() {
		this.setTitle("Keys");
		this.modalEl.addClass("oc-keys-modal");
		const t = this.contentEl.createEl("table", { cls: "oc-keys" });
		for (const [k, what] of VIM_KEYS) {
			const r = t.createEl("tr");
			const kc = r.createEl("td");
			for (const part of k.split("  ")) kc.createEl("kbd", { text: part });
			r.createEl("td", { text: what });
		}
		this.contentEl.createDiv({ cls: "oc-muted", text: "These work in the side bar and the library. The line at the bottom shows the keys of the row you are on. Turn the letters off in Settings > Keys." });
	}
	onClose() {
		this.contentEl.empty();
	}
}
