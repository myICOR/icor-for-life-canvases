/* A small popover anchored to a button: every option visible at once,
 * the way the canvas's own colour submenu opens under its palette button
 * (1.13.7, `canvas-submenu`). One flyout is open at a time; a press
 * outside it, Escape, a scroll, a wheel turn, a resize, or choosing an
 * option closes it. The panel lives in the body of the anchor's window
 * (a pop-out has its own), fixed at the anchor's rectangle, above the
 * canvas's controls and menu: the canvas wrapper is `contain: strict`
 * and the control group clips, so a child of either is cut off. It
 * carries the canvas's submenu class so the theme styles it like core's,
 * and a placement class of its own: below the anchor for the floating
 * selection menu, to the left of it for the controls column on the right
 * edge. Options are buttons for the keyboard: the first one takes focus
 * on open, Enter and Space activate. */
import { setTooltip } from 'obsidian';
import { placeFlyout, sideOf } from './flyoutPlacement';
import type { FlyoutPlacement } from './flyoutPlacement';

export type { FlyoutPlacement } from './flyoutPlacement';

export interface FlyoutOptions {
  /* The button the flyout hangs on; gets `is-active` while open. */
  anchor: HTMLElement;
  placement: FlyoutPlacement;
  /* Wider panels lay their options out on a grid of this many columns. */
  columns?: number;
  build(panel: HTMLElement, close: () => void): void;
}

let current: Flyout | null = null;

export class Flyout {
  readonly el: HTMLElement;
  private readonly abort = new AbortController();

  static open(options: FlyoutOptions): Flyout {
    /* A second press on the same anchor closes. */
    if (current?.anchor === options.anchor) {
      current.close();
      return current;
    }
    current?.close();
    const flyout = new Flyout(options);
    current = flyout;
    return flyout;
  }

  static closeAll(): void {
    current?.close();
  }

  static get isOpen(): boolean {
    return current !== null;
  }

  private constructor(private readonly options: FlyoutOptions) {
    const { anchor, placement, columns } = options;
    const doc = anchor.doc;
    /* Read from the live button at open time, in its own window. */
    const rect = anchor.getBoundingClientRect();
    const win = anchor.win;
    const viewport = { width: win.innerWidth, height: win.innerHeight };
    /* The column's edge, read from where the anchor is, not from a setting. */
    const side = placement === 'below' || placement === 'above' ? placement : sideOf(rect, viewport);
    const el = doc.body.createDiv({ cls: ['canvas-submenu', 'icor-canvases-flyout', `icor-canvases-flyout-${side}`], attr: { role: 'group' } });
    if (columns) {
      el.addClass('icor-canvases-flyout-grid');
      el.setCssProps({ '--icor-canvases-flyout-columns': String(columns) });
    }
    this.el = el;
    anchor.addClass('is-active');
    options.build(el, () => this.close());
    /* Placed once the panel has its size, clamped inside the window;
       anything that moves the anchor closes it. */
    const point = placeFlyout(rect, { width: el.offsetWidth, height: el.offsetHeight }, placement, viewport);
    el.setCssProps({ '--icor-canvases-flyout-top': `${point.top}px`, '--icor-canvases-flyout-left': `${point.left}px` });
    const signal = this.abort.signal;
    /* Presses stay inside: the canvas must not see one as a press on the
       wrapper (a rubber band, a pan) or the controls (another button). */
    for (const type of ['pointerdown', 'click', 'dblclick', 'contextmenu'] as const) {
      el.addEventListener(type, (evt) => evt.stopPropagation(), { signal });
    }
    doc.addEventListener(
      'pointerdown',
      (evt) => {
        const target = evt.target;
        if (target instanceof Node && (el.contains(target) || anchor.contains(target))) return;
        this.close();
      },
      { capture: true, signal },
    );
    doc.addEventListener(
      'keydown',
      (evt) => {
        if (evt.key !== 'Escape') return;
        evt.preventDefault();
        evt.stopPropagation();
        this.close();
        anchor.focus();
      },
      { capture: true, signal },
    );
    const close = (): void => this.close();
    doc.addEventListener('scroll', close, { capture: true, signal });
    doc.addEventListener('wheel', close, { capture: true, passive: true, signal });
    win.addEventListener('resize', close, { signal });
    el.querySelector<HTMLElement>('[tabindex="0"], button')?.focus();
  }

  get anchor(): HTMLElement {
    return this.options.anchor;
  }

  close(): void {
    if (current === this) current = null;
    this.abort.abort();
    this.options.anchor.removeClass('is-active');
    /* Focus goes back to the anchor, so the canvas keeps the keyboard
       (copy, paste and Delete test the active element). */
    if (this.el.contains(this.el.doc.activeElement)) this.options.anchor.focus();
    this.el.detach();
  }
}

/* A text row in a list flyout, with an optional shortcut. The key is the
   kit's quiet cap (ICOR kit 1.3.0, ICOR-33), shown only on the row under the
   pointer or the keyboard (never one per row: canvases.css); the tooltip and
   aria-keyshortcuts carry it always. */
export function flyoutRow(panel: HTMLElement, label: string, hint: string, active: boolean, onChoose: () => void): HTMLElement {
  const el = flyoutOption(panel, ['icor-canvases-flyout-row'], label, active, onChoose);
  el.createSpan({ cls: 'icor-canvases-flyout-row-label', text: label });
  if (hint) {
    el.createEl('kbd', { cls: ['ik-key', 'ik-key--quiet', 'icor-canvases-flyout-row-hint'], text: hint, attr: { 'aria-hidden': 'true' } });
    el.setAttr('aria-keyshortcuts', ariaKeys(hint));
    setTooltip(el, `${label} (${hint})`, { placement: 'top' });
  }
  return el;
}

/* "⇧1" → "Shift+1", the form aria-keyshortcuts takes. Pure. */
export function ariaKeys(cap: string): string {
  return cap.replace(/⇧/g, 'Shift+').replace(/⌥/g, 'Alt+').replace(/⌃/g, 'Control+').replace(/⌘/g, 'Meta+');
}

export function flyoutDivider(panel: HTMLElement): void {
  panel.createDiv({ cls: 'icor-canvases-flyout-divider' });
}

/* One option in a flyout: a keyboard-reachable button with a tooltip. */
export function flyoutOption(panel: HTMLElement, cls: string[], label: string, active: boolean, onChoose: () => void): HTMLElement {
  const el = panel.createDiv({ cls, attr: { role: 'button', tabindex: '0', 'aria-label': label, 'aria-pressed': String(active) } });
  if (active) el.addClass('is-active');
  setTooltip(el, label, { placement: 'top' });
  el.addEventListener('click', (evt) => {
    evt.preventDefault();
    onChoose();
  });
  el.addEventListener('keydown', (evt) => {
    if (evt.key === 'Enter' || evt.key === ' ') {
      evt.preventDefault();
      onChoose();
    }
  });
  return el;
}
