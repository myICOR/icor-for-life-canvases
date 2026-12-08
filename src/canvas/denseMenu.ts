/* INKLINERL (1.4.0, ICOR-59): marks a menu as one of the dense card menus
 * (DENSE_MENU_CLASS, drawn in canvases.css) and names the canvas's own
 * delete key on its Remove item. `dom` is not in the typings: read and
 * checked, nothing happens when its shape differs. */
import { Platform } from 'obsidian';
import type { Menu } from 'obsidian';
import { keepInside, removeKeyLabel, sectionOrder, wantsRemoveKey } from './menuModel';

export const DENSE_MENU_CLASS = 'icor-canvases-menu--dense';
const MENU_KEY_CLASS = 'icor-canvases-menu-key';

function menuDom(menu: Menu): HTMLElement | null {
  const dom = (menu as unknown as { dom?: unknown }).dom;
  return dom instanceof HTMLElement ? dom : null;
}

/* A menu both the node event and the file event reach is watched once. */
const watched = new WeakSet<Menu>();
const keyed = new WeakSet<Menu>();
const ordered = new WeakSet<Menu>();

/* Whether the canvas a menu event came from is read-only: the event's
   second argument is the node, the line (each with its canvas) or the
   canvas itself. Unknown counts as editable. */
export function readonlyOf(target: unknown): boolean {
  const t = target as { readonly?: unknown; canvas?: { readonly?: unknown } } | null | undefined;
  return t?.canvas?.readonly === true || t?.readonly === true;
}

/* Puts Open first and Danger last whenever Obsidian sorts the menu's
   items (`sections` and `sort` are not in the typings: checked, left alone
   when their shape differs). */
function resort(menu: Menu, dom: HTMLElement): void {
  const rows = Array.from(dom.querySelectorAll<HTMLElement>('.menu-item'));
  const last = rows[rows.length - 1];
  if (!last || last.dataset.section === 'danger' || !rows.some((r) => r.dataset.section === 'danger')) return;
  const m = menu as unknown as { sort?: unknown };
  if (typeof m.sort === 'function') (m.sort as (this: unknown) => unknown).call(menu);
}

function orderSections(menu: Menu): void {
  const m = menu as unknown as { sections?: unknown; sort?: unknown };
  if (!Array.isArray(m.sections) || typeof m.sort !== 'function') return;
  const sort = m.sort as (this: unknown) => unknown;
  m.sort = function (this: { sections: string[] }) {
    if (Array.isArray(this.sections)) this.sections.splice(0, this.sections.length, ...sectionOrder(this.sections));
    return sort.call(this);
  };
}

export function densify(menu: Menu, o: { removeKey?: boolean; readonly?: boolean } = {}): void {
  const dom = menuDom(menu);
  if (!dom) return;
  dom.addClass(DENSE_MENU_CLASS);
  if (o.removeKey && !o.readonly) keyed.add(menu);
  if (watched.has(menu)) return;
  watched.add(menu);
  if (o.removeKey) { orderSections(menu); ordered.add(menu); }
  /* Obsidian fills a card menu's element after the event, in steps (the
     file items come later than the canvas's), and places it before it is
     full: as items appear, Remove gets its key and the menu is kept inside
     the window (INKLINERL: a popover never runs off the pane). The watch
     ends when the menu closes. */
  const mark = (): void => {
    if (keyed.has(menu)) {
      const items = Array.from(dom.querySelectorAll<HTMLElement>('.menu-item'));
      const dangerCount = items.filter((i) => i.dataset.section === 'danger' || i.hasClass('is-warning')).length;
      for (const item of items) {
        const hasKey = !!item.querySelector(`.menu-item-hotkey, .icor-menu-key, .${MENU_KEY_CLASS}`) || item.hasAttribute('aria-keyshortcuts');
        if (!wantsRemoveKey({ section: item.dataset.section ?? '', warning: item.hasClass('is-warning'), hasKey, dangerCount, readonly: false })) continue;
        item.createSpan({ cls: MENU_KEY_CLASS, text: removeKeyLabel(Platform.isMacOS), attr: { 'aria-hidden': 'true' } });
        item.setAttribute('aria-keyshortcuts', Platform.isMacOS ? 'Backspace' : 'Delete');
      }
    }
    /* Danger stays last: an item Obsidian adds after sorting (Copy path's
       submenu) is sorted in again, once it is there. */
    if (keyed.has(menu) || ordered.has(menu)) resort(menu, dom);
    /* A phone's menu is a sheet Obsidian docks to the bottom: left where it is. */
    if (dom.hasClass('mod-sheet')) return;
    const box = dom.getBoundingClientRect();
    const place = keepInside({ left: box.left, top: box.top, width: box.width, height: box.height }, { width: dom.win.innerWidth, height: dom.win.innerHeight });
    if (place.left !== box.left || place.top !== box.top) dom.setCssStyles({ left: `${place.left}px`, top: `${place.top}px` });
  };
  const Observer = (dom.win as unknown as { MutationObserver: typeof MutationObserver }).MutationObserver;
  const watch = new Observer(() => dom.win.requestAnimationFrame(mark));
  watch.observe(dom, { childList: true, subtree: true });
  menu.onHide(() => watch.disconnect());
  dom.win.requestAnimationFrame(mark);
}
