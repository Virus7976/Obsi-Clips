// Marks for Sidebar Jump, the Vim-keys plugin: plain attributes on what Clips draws, read by Sidebar Jump.
// Nothing here listens or runs: without Sidebar Jump they do nothing.

/** One picker key and what it does, as Obsidian's setInstructions takes it. */
export interface KeyHint {
	command: string;
	purpose: string;
}

/** "Put in" → "to put in". Every purpose reads as the quick switcher's do: lowercase, starting with "to ". */
export function toPurpose(purpose: string): string {
	const p = purpose.trim().replace(/\s+/g, " ");
	if (!p) return "";
	const low = p.charAt(0).toLowerCase() + p.slice(1);
	return /^to /.test(low) ? low : "to " + low;
}

/**
 * A picker's footer, as Obsidian's quick switcher shows it: ↑↓ to navigate, ↵ and the other keys, esc to dismiss.
 * [enter] is what Enter really does ("insert", "pick"); [extra] are the other keys, like shift ↵.
 */
export function pickerKeys(enter: string, extra: KeyHint[] = []): KeyHint[] {
	return [
		{ command: "↑↓", purpose: "to navigate" },
		...(enter ? [{ command: "↵", purpose: toPurpose(enter) }] : []),
		...extra.filter((k) => k.purpose.trim()).map((k) => ({ command: k.command, purpose: toPurpose(k.purpose) })),
		{ command: "esc", purpose: "to dismiss" },
	];
}

/** A row's name for Sidebar Jump's f and t: its first words, on one line, at most [max] letters. */
export function jumpLabel(text: string, max = 80): string {
	const t = text.replace(/\s+/g, " ").trim().replace(/^…\s*/, "");
	if (t.length <= max) return t;
	const cut = t.slice(0, max);
	const space = cut.lastIndexOf(" ");
	return (space > max / 2 ? cut.slice(0, space) : cut).trim();
}

/**
 * Marks [el] as one row Sidebar Jump stops on. [label] names it for f and t; [opens] says a click on the row
 * opens it, so Enter clicks the row (mark a control inside with jumpOpen instead when that is what opens it).
 */
export function jumpRow(el: HTMLElement, label?: string, opens = false): void {
	el.setAttr("data-sidebar-jump-row", "");
	if (label) {
		const name = jumpLabel(label);
		if (name) el.setAttr("data-sidebar-jump-label", name);
	}
	if (opens) el.setAttr("data-sidebar-jump-open", "");
}

/** The one control in a row that Enter clicks. */
export function jumpOpen(el: HTMLElement): void {
	el.setAttr("data-sidebar-jump-open", "");
}

/** A heading { and } stop on; [stop] makes it a j/k stop too (a heading that folds, say). */
export function jumpGroup(el: HTMLElement, stop = false): void {
	el.setAttr("data-sidebar-jump-group", "");
	if (stop) el.setAttr("data-sidebar-jump-row", "");
}

/**
 * Moves the "current" mark in [box] to the clip card with [id], so Sidebar Jump starts there.
 * An empty or unknown id only clears it.
 */
export function markCurrentCard(box: HTMLElement, id: string): void {
	box.querySelectorAll("[data-sidebar-jump-current]").forEach((el) => el.removeAttribute("data-sidebar-jump-current"));
	if (!id) return;
	for (const el of Array.from(box.querySelectorAll<HTMLElement>(".oc-card"))) {
		if (el.dataset.id === id) {
			el.setAttr("data-sidebar-jump-current", "");
			return;
		}
	}
}
