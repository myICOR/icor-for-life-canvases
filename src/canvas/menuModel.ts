/* What the plugin's menus hold (1.2.0), as data the tests read: the
 * right-click menu of a shape, and whether a note card's menu still needs
 * "Open in new tab". Pure: no Obsidian, no DOM. */
import type { StepTarget } from '../suite/model';

export type ShapeAction = { kind: 'turn'; target: StepTarget } | { kind: 'edit' } | { kind: 'zoom' } | { kind: 'convert' } | { kind: 'remove' };

export interface MenuEntry {
  section: string;
  title: string;
  icon: string;
  action: ShapeAction;
  warning?: boolean;
}

export const TURN_INTO_LABEL = 'Turn this step into…';

/* The key footer every picker of the plugin shows (1.2.1, INKLINER review
   #11), the words of ICOR Objects' @ menu: ↑↓ choose, ↵ what Enter does
   here, esc close. */
export function pickerKeys(enter: string): { command: string; purpose: string }[] {
  return [
    { command: '↑↓', purpose: 'choose' },
    { command: '↵', purpose: enter },
    { command: 'esc', purpose: 'close' },
  ];
}

export function stepIcon(target: StepTarget): string {
  return target === 'task' ? 'square-check' : target === 'habit' ? 'repeat' : target === 'ai-routine' ? 'calendar-clock' : 'list-checks';
}

/* A shape's right-click menu: what the step can become first (the reason
   to right-click a step), then Edit, Zoom to selection, Convert to file
   and Remove, the card menu's own. The Shape and Fit items join it from
   src/canvas/shapes.ts. A read-only canvas offers only the zoom. */
export function shapeMenuEntries(o: { steps: readonly { target: StepTarget; label: string }[]; readonly: boolean; canConvert: boolean }): MenuEntry[] {
  if (o.readonly) return [{ section: 'canvas', title: 'Zoom to selection', icon: 'zoom-to-selection', action: { kind: 'zoom' } }];
  const out: MenuEntry[] = o.steps.map((s) => ({ section: 'title', title: s.label, icon: stepIcon(s.target), action: { kind: 'turn', target: s.target } }));
  out.push({ section: 'canvas', title: 'Edit', icon: 'pencil', action: { kind: 'edit' } });
  out.push({ section: 'canvas', title: 'Zoom to selection', icon: 'zoom-to-selection', action: { kind: 'zoom' } });
  if (o.canConvert) out.push({ section: 'action', title: 'Convert to file…', icon: 'file-input', action: { kind: 'convert' } });
  out.push({ section: 'danger', title: 'Remove', icon: 'trash-2', action: { kind: 'remove' }, warning: true });
  return out;
}

export const OPEN_IN_NEW_TAB = 'Open in new tab';

/* A note card's menu gets the plugin's "Open in new tab" only when no item
   of that name is there yet. Obsidian adds its own to a Markdown note's
   card, in its "open" section, before the plugins add theirs; in another
   language it has another name, so for a Markdown note an item already in
   that section counts too. */
export function needsOpenInNewTab(existing: readonly { title: string; section: string }[], extension: string): boolean {
  if (existing.some((i) => i.title.trim().toLowerCase() === OPEN_IN_NEW_TAB.toLowerCase())) return false;
  return !(extension === 'md' && existing.some((i) => i.section === 'open'));
}

/* ---------- 1.2.11: the pickers search like Obsidian's own ---------- */

/* A text for matching: no accents, lower case ("Café" → "cafe"). */
export function foldText(text: string): string {
  return text.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase();
}

/* Obsidian's prepareFuzzySearch, or a stand-in with the same shape. */
export type FuzzyPrepare = (query: string) => (text: string) => { score: number } | null;

/* The items that match the query, best first (ties keep their order), as
   Obsidian ranks its own suggestions; accents never matter. An empty
   query keeps every item in its order. */
export function rankByQuery<T>(items: readonly T[], query: string, textOf: (item: T) => string, prepare: FuzzyPrepare): T[] {
  const q = foldText(query.trim());
  if (!q) return [...items];
  const match = prepare(q);
  const hits: { item: T; index: number; score: number }[] = [];
  items.forEach((item, index) => {
    const r = match(foldText(textOf(item)));
    if (r) hits.push({ item, index, score: r.score });
  });
  return hits.sort((a, b) => b.score - a.score || a.index - b.index).map((h) => h.item);
}

/* INKLINERL (1.4.0, ICOR-59): the card menus are dense, the way every
   ICOR menu is: 32 px rows under a mouse (44 px on touch), 16 px icons in
   the second text colour, keys bare on the right, Remove last in the text
   colour with its icon. The class goes on the menus the canvas opens for
   a card, a selection or a line, and on the plugin's own menus; the look
   is in canvases.css, so it holds with or without the INKLINE theme
   (the classes are in denseMenu.ts). */

/* The key the canvas already removes a selection with, shown on Remove.
   It is Obsidian's own key: the plugin only names it, it never binds it. */
export function removeKeyLabel(mac: boolean): string {
  return mac ? '⌫' : 'Del';
}

/* Whether a card menu's item is the canvas's Remove and still has no key
   beside it: the one danger item of a card, selection or line menu on a
   canvas that can be edited, with no key from Obsidian, ICOR Interface or
   this plugin yet. With two danger items (another plugin's "Delete file"
   beside Remove) the plugin cannot tell which one the canvas's key does,
   so it names none. */
export function wantsRemoveKey(o: { section: string; warning: boolean; hasKey: boolean; dangerCount: number; readonly: boolean }): boolean {
  return !o.hasKey && !o.readonly && o.dangerCount === 1 && (o.section === 'danger' || o.warning);
}

/* The order of a card menu's groups (INKLINERL: groups by verb, open
   first, the dangerous one last): the title, then Open, then the rest in
   Obsidian's order, and Danger at the very end, after any group another
   plugin added late (Copy path's submenu). */
export function sectionOrder(sections: readonly string[]): string[] {
  const rest = sections.filter((s) => s !== 'title' && s !== 'open' && s !== 'danger');
  return [...(sections.includes('title') ? ['title'] : []), ...(sections.includes('open') ? ['open'] : []), ...rest, ...(sections.includes('danger') ? ['danger'] : [])];
}

/* Where a menu goes so it stays inside the window, with an 8 px margin:
   moved left or up only as far as it must, never past the margin. */
export function keepInside(box: { left: number; top: number; width: number; height: number }, win: { width: number; height: number }, margin = 8): { left: number; top: number } {
  const left = Math.max(margin, Math.min(box.left, win.width - box.width - margin));
  const top = Math.max(margin, Math.min(box.top, win.height - box.height - margin));
  return { left: Math.round(left) === Math.round(box.left) ? box.left : left, top: Math.round(top) === Math.round(box.top) ? box.top : top };
}
