/* The selection bar inside the view (1.2.6, INKLINER round 3, R3). Core
 * centres its selection bar over the selection and clamps it to the
 * whole canvas view, so on a narrow pane a shape's bar (ten buttons) ran
 * off the right edge or over the tool rail. After every render the bar
 * is kept 8 px clear of the pane's edges and the rail; when its full
 * width does not fit, the less-used actions (marked by src/canvas/shapes.ts)
 * go into the "⋯" button at its end. The maths is in flyoutPlacement.ts. */
import { controlsColumn, selectionMenu } from './internals';
import type { Canvas } from './internals';
import type { SelectionMenuHook } from './selectionMenu';
import { barCollapses, barLeft, barRoom } from './flyoutPlacement';

export const BAR_COLLAPSED_CLASS = 'icor-canvases-bar-collapsed';
export const BAR_EXTRA_CLASS = 'icor-canvases-bar-extra';
export const BAR_MORE_CLASS = 'icor-canvases-bar-more';

export class BarFit {
  private unlisten: (() => void) | null = null;
  /* The bar's width with every action shown, measured before it folded. */
  private fullWidth = 0;

  constructor(
    private readonly canvas: Canvas,
    private readonly hook: SelectionMenuHook,
  ) {}

  attach(): void {
    this.unlisten = this.hook.onPlace(() => this.place());
  }

  dispose(): void {
    this.unlisten?.();
    this.unlisten = null;
    selectionMenu(this.canvas)?.menuEl.removeClass(BAR_COLLAPSED_CLASS);
  }

  private place(): void {
    const menu = selectionMenu(this.canvas);
    const container = menu?.menuEl.parentElement;
    if (!menu || !container || !container.isConnected) return;
    const wrapper = this.canvas.wrapperEl;
    const frame = wrapper.getBoundingClientRect();
    if (frame.width <= 0) return;
    const column = controlsColumn(this.canvas);
    const r = column?.getBoundingClientRect();
    const rail = r && r.width > 0 ? { left: r.left - frame.left, right: r.right - frame.left } : null;
    const room = barRoom(frame.width, rail);
    const bar = menu.menuEl;
    const hasExtras = bar.querySelector(`.${BAR_EXTRA_CLASS}`) !== null;
    let width = bar.getBoundingClientRect().width;
    if (!bar.hasClass(BAR_COLLAPSED_CLASS)) {
      this.fullWidth = width;
      if (hasExtras && barCollapses(width, room)) {
        bar.addClass(BAR_COLLAPSED_CLASS);
        width = bar.getBoundingClientRect().width;
      }
    } else if (!hasExtras || !barCollapses(this.fullWidth, room)) {
      bar.removeClass(BAR_COLLAPSED_CLASS);
      width = bar.getBoundingClientRect().width;
    }
    const left = parseFloat(container.style.left);
    if (!Number.isFinite(left)) return;
    const next = barLeft(left, width, room);
    if (Math.abs(next - left) > 0.5) container.setCssStyles({ left: `${next}px` });
  }
}
