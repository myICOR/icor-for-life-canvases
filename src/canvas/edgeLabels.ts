/* 1.8.0: a line's label where it has room. Core puts a line's label in
 * the middle of its curve; on a line shorter than the label plus its
 * arrowhead the pill covered the arrowhead and touched the shapes at
 * both ends ("yes" between a decision and the next step). Each time core
 * lays a line out (`updatePath`, after a move, a resize, a new label) the
 * label is checked against the line's length (shapeModel's labelPlace)
 * and a class moves it off the line, above or beside it, or hides it
 * where the gap between the cards is narrower than the pill; nothing is
 * written. One instance wrap per line, released when the line leaves the
 * canvas or the plugin unloads. */
import { around } from './internals';
import type { Canvas, CanvasEdge } from './internals';
import { labelPlace } from './shapeModel';

export const LABEL_ABOVE_CLASS = 'icor-canvases-label-above';
export const LABEL_BESIDE_CLASS = 'icor-canvases-label-beside';
export const LABEL_HIDDEN_CLASS = 'icor-canvases-label-hidden';

/* The parts of a core line this reads; any of them may be missing. */
interface LaidOutEdge extends CanvasEdge {
  bezier?: { from: { x: number; y: number }; to: { x: number; y: number } };
  labelElement?: { wrapperEl?: HTMLElement };
  updatePath?: () => void;
}

/* Core's arrowhead, 10.4 screen pixels long, plus a little air. */
const ARROW_ROOM = 14;

export class EdgeLabels {
  private readonly restores = new Map<CanvasEdge, () => void>();
  private restoreAdd: (() => void) | null = null;
  private disposed = false;

  constructor(private readonly canvas: Canvas) {}

  attach(): void {
    const target = this.canvas as Canvas & { addEdge?: (edge: CanvasEdge) => void };
    if (typeof target.addEdge === 'function') {
      const watch = (edge: CanvasEdge): void => this.watch(edge);
      this.restoreAdd = around(target, 'addEdge', (original) => {
        return function (this: Canvas, edge: CanvasEdge) {
          original?.call(this, edge);
          queueMicrotask(() => watch(edge));
        };
      });
    }
    for (const edge of this.canvas.edges.values()) this.watch(edge);
  }

  private watch(edge: CanvasEdge): void {
    if (this.disposed || this.restores.has(edge)) return;
    for (const [known, restore] of this.restores) {
      if (!this.canvas.edges.has(known.id)) {
        restore();
        this.restores.delete(known);
      }
    }
    const laid = edge as LaidOutEdge;
    if (typeof laid.updatePath !== 'function') return;
    const place = (): void => this.place(laid);
    this.restores.set(
      edge,
      around(laid as LaidOutEdge & { updatePath: () => void }, 'updatePath', (original) => {
        return function (this: LaidOutEdge) {
          original.call(this);
          place();
        };
      }),
    );
    this.place(laid);
  }

  private place(edge: LaidOutEdge): void {
    if (this.disposed) return;
    const wrapper = edge.labelElement?.wrapperEl;
    if (!wrapper) return;
    const label = wrapper.firstElementChild as HTMLElement | null;
    let where: 'on' | 'above' | 'beside' | 'hidden' = 'on';
    if (edge.label && edge.bezier && label) {
      /* The pill is screen-sized: its drawn box divided by the view's
         scale is its size in canvas units, the line's own units, at this
         zoom (a zoom changes it, so refresh runs then too). */
      const scale = Math.pow(2, this.canvas.zoom);
      const box = label.getBoundingClientRect();
      if (box.width > 0 && scale > 0) where = labelPlace(edge.bezier.from, edge.bezier.to, { width: box.width / scale, height: box.height / scale }, ARROW_ROOM / scale);
    }
    wrapper.toggleClass(LABEL_ABOVE_CLASS, where === 'above');
    wrapper.toggleClass(LABEL_BESIDE_CLASS, where === 'beside');
    wrapper.toggleClass(LABEL_HIDDEN_CLASS, where === 'hidden');
  }

  /* After a zoom the pill's size in canvas units changes; core lays no
     line out then. */
  refresh(): void {
    for (const edge of this.restores.keys()) this.place(edge);
  }

  dispose(): void {
    this.disposed = true;
    this.restoreAdd?.();
    this.restoreAdd = null;
    for (const [edge, restore] of this.restores) {
      restore();
      const wrapper = (edge as LaidOutEdge).labelElement?.wrapperEl;
      wrapper?.removeClass(LABEL_ABOVE_CLASS, LABEL_BESIDE_CLASS, LABEL_HIDDEN_CLASS);
    }
    this.restores.clear();
  }
}
