/* One wrap of the selection toolbar's `render` per canvas, shared by every
 * feature that reacts to the selection: the tools' group button and the
 * shape buttons on a text card. The frame loop calls `render` with
 * `rebuild` true on a selection change and false when only the viewport
 * moved, so listeners run on the former only; a viewport pan costs one
 * boolean test. */
import { around, selectionMenu } from './internals';
import type { Canvas, CanvasMenu } from './internals';

export type SelectionListener = (menuEl: HTMLElement) => void;

export class SelectionMenuHook {
  private restore: (() => void) | null = null;
  private readonly listeners = new Set<SelectionListener>();
  /* Run after every render, a viewport move included (1.2.6: the bar
     kept inside the view). */
  private readonly placers = new Set<() => void>();

  constructor(private readonly canvas: Canvas) {}

  /* False when the toolbar does not have the shape expected; the caller
     then leaves the selection-driven features off. */
  attach(): boolean {
    const menu = selectionMenu(this.canvas);
    if (!menu) return false;
    /* One listener that throws never keeps the others from the bar
       (1.2.7: a shape's actions went missing with it). */
    const fire = (): void => {
      for (const listener of this.listeners) {
        try {
          listener(menu.menuEl);
        } catch {
          /* the next listener still runs */
        }
      }
    };
    const place = (): void => {
      for (const placer of this.placers) {
        try {
          placer();
        } catch {
          /* the next placer still runs */
        }
      }
    };
    this.restore = around(menu, 'render', (original) => {
      return function (this: CanvasMenu, rebuild?: boolean) {
        original.call(this, rebuild);
        if (rebuild === true) fire();
        place();
      };
    });
    return true;
  }

  on(listener: SelectionListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  onPlace(placer: () => void): () => void {
    this.placers.add(placer);
    return () => {
      this.placers.delete(placer);
    };
  }

  /* Asks the toolbar for a rebuild now, so a listener added after the
     selection was made sees it. */
  refresh(): void {
    selectionMenu(this.canvas)?.render(true);
  }

  dispose(): void {
    this.listeners.clear();
    this.placers.clear();
    this.restore?.();
    this.restore = null;
    /* Core rebuilds its toolbar clean, so the plugin's buttons leave with
       the plugin. */
    selectionMenu(this.canvas)?.render(true);
  }
}
