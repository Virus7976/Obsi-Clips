// The ⋮ on a picker row, for the phone.
import { Menu, setIcon } from "obsidian";
import { showMenu } from "./ui";

/**
 * A small ⋮ at the end of a picker row, for the phone, where only Enter (a tap) works: it lists the row's other
 * actions. A tap on it never picks the row.
 */
export function rowMenu(el: HTMLElement, actions: [string, () => void][]): void {
	if (!actions.length) return;
	const btn = el.createSpan({ cls: "clickable-icon oc-row-more", attr: { "aria-label": "More", role: "button" } });
	setIcon(btn, "more-vertical");
	const stop = (e: Event) => {
		e.preventDefault();
		e.stopPropagation();
	};
	btn.addEventListener("mousedown", stop);
	btn.addEventListener("pointerdown", (e) => e.stopPropagation());
	btn.addEventListener("click", (e) => {
		stop(e);
		const m = new Menu();
		for (const [title, run] of actions) m.addItem((i) => i.setTitle(title).onClick(run));
		showMenu(m, e, { from: btn });
	});
}
