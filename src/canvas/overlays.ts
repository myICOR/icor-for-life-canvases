/* What floats over a canvas view (1.2.0): the tool column, the zoom bar,
 * the minimap and the project chip. Zoom to fit keeps the cards clear of
 * them (1.2.1: the column over its whole width, the others only where
 * they are) (src/canvas/fit.ts does the maths), and a view that was fitted is
 * fitted again when its pane changes size, until the member pans, zooms
 * or presses on it. Measured only when a fit runs, never per frame. */
import { debounce } from 'obsidian';
import { around, controlsColumn } from './internals';
import type { Canvas } from './internals';
import type { ScreenRect } from './fit';

/* The plugin's own overlays, children of the canvas wrapper. */
const OVERLAY_SELECTOR = ':scope > .icor-canvases-minimap, :scope > .icor-canvases-zoom-bar, :scope > .icor-canvases-project-chip';

export function measureOverlays(canvas: Canvas): { view: { width: number; height: number }; overlays: ScreenRect[] } | null {
  const wrapper = canvas.wrapperEl;
  const frame = wrapper.getBoundingClientRect();
  if (frame.width <= 0 || frame.height <= 0) return null;
  const elements: HTMLElement[] = Array.from(wrapper.querySelectorAll<HTMLElement>(OVERLAY_SELECTOR));
  const column = controlsColumn(canvas);
  if (column) elements.push(column);
  const overlays: ScreenRect[] = [];
  for (const el of elements) {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    const rect: ScreenRect = { left: r.left - frame.left, top: r.top - frame.top, right: r.right - frame.left, bottom: r.bottom - frame.top };
    /* The tool column on the left is kept clear over its whole width
       (1.2.1); the rest only where they are. */
    if (el === column && (rect.left + rect.right) / 2 < frame.width / 2) rect.strip = 'left';
    overlays.push(rect);
  }
  return { view: { width: frame.width, height: frame.height }, overlays };
}

/* Fits again after a resize while the view is still the fitted one. */
export class FitKeeper {
  /* True from a fit until the member moves the view. */
  fitted = false;
  private readonly abort = new AbortController();
  private restore: (() => void) | null = null;
  private readonly refit = debounce(() => {
    if (this.fitted) this.canvas.zoomToFit();
  }, 120, true);

  constructor(private readonly canvas: Canvas) {}

  attach(): void {
    const canvas = this.canvas;
    const opts = { capture: true, signal: this.abort.signal };
    for (const type of ['wheel', 'pointerdown', 'keydown'] as const) {
      canvas.wrapperEl.addEventListener(type, () => (this.fitted = false), opts);
    }
    if (typeof canvas.onResize === 'function') {
      const refit = this.refit;
      this.restore = around(canvas, 'onResize', (original) => {
        return function (this: Canvas) {
          original?.call(this);
          refit();
        };
      });
    }
  }

  dispose(): void {
    this.abort.abort();
    this.refit.cancel();
    this.restore?.();
    this.restore = null;
  }
}
