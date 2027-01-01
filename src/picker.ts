// The part picker: pick the words of a clip to put in, and the way to put them in.
// Built like Obsidian's command palette (.prompt, .suggestion-item, .prompt-instructions) with no text box,
// so j and k move as they do in a list.
import { Menu, Modal, Platform, setIcon } from "obsidian";
import type ClipsPlugin from "./main";
import type { Clip, Place } from "./model";
import { kindIcon, showMenu } from "./ui";
import { sentences } from "./ways";
import { backOnClose } from "./focus";

export class PartPicker extends Modal {
	private rows: HTMLElement[] = [];
	/** The same sentences in the viewer beside the list, as one flowing text. */
	private marks: HTMLElement[] = [];
	private parts: string[] = [];
	private ticked = new Set<number>();
	private at = 0;
	/** Where a Shift+move started, to tick a run of sentences. */
	private anchor = -1;

	constructor(
		private plugin: ClipsPlugin,
		private clip: Clip,
		private place: Place = clip.places[0],
	) {
		super(plugin.app);
		backOnClose(this);
	}

	onOpen() {
		const el = this.modalEl;
		el.empty();
		el.className = "prompt oc-pick";
		// A keyboard list of its own: Sidebar Jump leaves its keys alone (j, k, gg, G, the number keys). Esc still
		// closes it, and the keyboard goes back to the clip it came from (backOnClose).
		this.containerEl.setAttr("data-sidebar-jump-own-keys", "");
		el.setAttr("data-sidebar-jump-own-keys", "");
		el.tabIndex = -1;
		const c = this.clip;

		const head = el.createDiv({ cls: "oc-pick-head" });
		setIcon(head.createSpan({ cls: "oc-pick-icon" }), kindIcon(c.kind));
		head.createSpan({ cls: "oc-pick-source", text: c.source });
		if (this.place.where) head.createSpan({ cls: "oc-pick-where", text: this.place.where });
		head.createSpan({ cls: "oc-pick-count" });

		const body = el.createDiv({ cls: "oc-pick-body" });
		const results = body.createDiv({ cls: "prompt-results oc-pick-rows", attr: { role: "listbox", "aria-multiselectable": "true" } });
		const viewer = body.createDiv({ cls: "oc-pick-viewer", attr: { "aria-hidden": "true" } });
		this.parts = sentences(c.text);
		this.parts.forEach((s, i) => {
			const row = results.createDiv({ cls: "suggestion-item mod-complex oc-pick-row", attr: { role: "option", "aria-selected": "false" } });
			row.createDiv({ cls: "suggestion-content" }).createDiv({ cls: "suggestion-title", text: s });
			setIcon(row.createDiv({ cls: "suggestion-aux" }).createDiv({ cls: "suggestion-flair oc-pick-tick" }), "check");
			row.addEventListener("mousemove", () => this.move(i, false));
			// A click ticks the sentence; a drag selects words instead, and those win.
			row.addEventListener("click", () => {
				if (this.selectedText()) return;
				this.toggle(i);
			});
			this.rows.push(row);
			// The space goes inside the sentence, so a run of picked sentences reads as one highlight.
			const mark = viewer.createSpan({ cls: "oc-pick-mark", text: i < this.parts.length - 1 ? s + " " : s });
			// Pointing at the viewer marks the sentence but never scrolls it: the text would slide under the pointer.
			mark.addEventListener("mouseenter", () => this.move(i, false, false));
			mark.addEventListener("click", () => {
				if (this.selectedText()) return;
				this.toggle(i);
			});
			this.marks.push(mark);
		});

		const keys = el.createDiv({ cls: "prompt-instructions" });
		const hint = (cmd: string, purpose: string, run?: (e: MouseEvent) => void) => {
			const i = keys.createDiv({ cls: "prompt-instruction" + (run ? " oc-pick-way" : "") });
			if (cmd) i.createSpan({ cls: "prompt-instruction-command", text: cmd });
			i.createSpan({ text: purpose });
			if (run) {
				i.setAttrs({ role: "button", tabindex: "0", "aria-label": purpose });
				i.addEventListener("click", run);
				i.addEventListener("keydown", (e) => {
					if (e.key === "Enter" || e.key === " ") {
						e.preventDefault();
						e.stopPropagation();
						i.click();
					}
				});
			}
		};
		if (!Platform.isMobile) {
			hint("↑↓ j k", "to navigate");
			hint("gg G", "first or last");
			hint("space", "to pick");
			hint("shift ↑↓", "to pick more");
		}
		const s = this.plugin.settings;
		const def = s.ways.find((w) => w.id === s.defaultWay) ?? s.ways[0];
		// Ways are named as things ("Quote callout"), so their hints stay names, as the menu shows them.
		hint("↵", def ? def.name.toLowerCase() : "to put in", () => this.put(def?.id));
		s.ways.slice(0, 9).forEach((w, i) => {
			if (w !== def) hint(String(i + 1), w.name.toLowerCase(), () => this.put(w.id));
		});
		// More than nine ways: the rest are in a menu.
		const more = s.ways.slice(9).filter((w) => w !== def);
		if (more.length)
			hint("", "more ways…", (e) => {
				const m = new Menu();
				for (const w of more) m.addItem((it) => it.setTitle(w.name).onClick(() => this.put(w.id)));
				showMenu(m, e);
			});
		hint(Platform.isMacOS ? "cmd ↵" : "ctrl ↵", "to copy", () => this.copy());
		if (!Platform.isMobile) hint("esc", "to dismiss");

		this.scope.register([], "Enter", (e) => this.key(e, () => this.put()));
		this.scope.register(["Mod"], "Enter", (e) => this.key(e, () => this.copy()));
		for (const k of ["ArrowDown", "j"]) this.scope.register([], k, (e) => this.key(e, () => this.move(this.at + 1)));
		for (const k of ["ArrowUp", "k"]) this.scope.register([], k, (e) => this.key(e, () => this.move(this.at - 1)));
		for (const k of ["ArrowDown", "J"]) this.scope.register(["Shift"], k, (e) => this.key(e, () => this.extend(1)));
		for (const k of ["ArrowUp", "K"]) this.scope.register(["Shift"], k, (e) => this.key(e, () => this.extend(-1)));
		for (const k of [" ", "x"]) this.scope.register([], k, (e) => this.key(e, () => this.toggle(this.at)));
		this.scope.register([], "a", (e) => this.key(e, () => this.all()));
		this.scope.register([], "g", (e) => this.key(e, () => this.move(0)));
		this.scope.register(["Shift"], "G", (e) => this.key(e, () => this.move(this.rows.length - 1)));
		this.scope.register([], "Home", (e) => this.key(e, () => this.move(0)));
		this.scope.register([], "End", (e) => this.key(e, () => this.move(this.rows.length - 1)));
		for (let n = 1; n <= 9; n++) {
			const w = s.ways[n - 1];
			if (w) this.scope.register([], String(n), (e) => this.key(e, () => this.put(w.id)));
		}
		this.move(0);
		this.count();
		// The keys go to this list, not to the card left behind it in the side bar.
		el.focus({ preventScroll: true });
	}

	onClose() {
		this.contentEl.empty();
	}

	private key(e: KeyboardEvent, run: () => void): false {
		e.preventDefault();
		run();
		return false;
	}

	private move(i: number, scroll = true, follow = true) {
		if (!this.rows.length) return;
		this.at = Math.max(0, Math.min(this.rows.length - 1, i));
		this.rows.forEach((r, n) => r.toggleClass("is-selected", n === this.at));
		this.marks.forEach((m, n) => m.toggleClass("is-selected", n === this.at));
		if (scroll) this.rows[this.at].scrollIntoView({ block: "nearest" });
		if (follow) this.keepInView(this.marks[this.at]);
	}

	/** Scrolls the viewer so the sentence you are on stays near its middle. */
	private keepInView(mark: HTMLElement | undefined) {
		const box = mark?.parentElement;
		if (!mark || !box) return;
		const b = box.getBoundingClientRect();
		const r = mark.getBoundingClientRect();
		const third = b.height / 3;
		if (r.top < b.top + third || r.bottom > b.bottom - third) box.scrollTop += r.top + r.height / 2 - (b.top + b.height / 2);
	}

	/** Shift+move: ticks every sentence from where the run started to the new one. */
	private extend(by: number) {
		this.clearSelection();
		if (this.anchor < 0) {
			this.anchor = this.at;
			this.ticked.add(this.at);
		}
		this.move(this.at + by);
		const [a, b] = [Math.min(this.anchor, this.at), Math.max(this.anchor, this.at)];
		for (let i = a; i <= b; i++) this.ticked.add(i);
		this.draw();
	}

	private toggle(i: number) {
		this.clearSelection();
		this.anchor = -1;
		if (this.ticked.has(i)) this.ticked.delete(i);
		else this.ticked.add(i);
		this.move(i, false);
		this.draw();
	}

	private all() {
		this.clearSelection();
		this.anchor = -1;
		if (this.ticked.size === this.rows.length) this.ticked.clear();
		else this.rows.forEach((_, i) => this.ticked.add(i));
		this.draw();
	}

	private draw() {
		this.rows.forEach((r, i) => {
			r.toggleClass("is-picked", this.ticked.has(i));
			r.setAttr("aria-selected", String(this.ticked.has(i)));
			this.marks[i]?.toggleClass("is-picked", this.ticked.has(i));
		});
		this.count();
	}

	private count() {
		const el = this.modalEl.querySelector(".oc-pick-count");
		if (!el) return;
		const n = this.ticked.size;
		el.setText(n ? `${n} of ${this.rows.length} picked` : "All of it");
	}

	/** Words selected with the mouse inside the list or inside the viewer (not across both), if any. */
	private selectedText(): string {
		const sel = this.modalEl.win.getSelection();
		if (!sel || sel.isCollapsed || !sel.anchorNode || !sel.focusNode) return "";
		for (const box of [this.modalEl.querySelector(".oc-pick-rows"), this.modalEl.querySelector(".oc-pick-viewer")]) {
			if (box && box.contains(sel.anchorNode) && box.contains(sel.focusNode)) return sel.toString().replace(/\s+/g, " ").trim();
		}
		return "";
	}

	/** Ticking with the keys means the ticks count, not an old mouse selection. */
	private clearSelection() {
		const sel = this.modalEl.win.getSelection();
		if (sel && !sel.isCollapsed && sel.anchorNode && this.modalEl.contains(sel.anchorNode)) sel.removeAllRanges();
	}

	/** The words to put in: words selected with the mouse, else the picked sentences, else "" (all of it). */
	private part(): string {
		const sel = this.selectedText();
		if (sel) return sel;
		if (!this.ticked.size || this.ticked.size === this.rows.length) return "";
		const picked = [...this.ticked].sort((a, b) => a - b);
		// Sentences that are not next to each other are joined with "…", as a quote leaves words out.
		const gap = /\s/.test(this.clip.text) ? " " : "";
		return picked.map((i, n) => (n && i !== picked[n - 1] + 1 ? "…" + gap : "") + this.parts[i]).join(gap);
	}

	private put(way?: string) {
		const part = this.part();
		this.close();
		void this.plugin.putClip(this.clip, way, this.place, part);
	}

	private copy() {
		const part = this.part();
		this.close();
		void this.plugin.copyClip(this.clip, "", part, this.place);
	}
}
