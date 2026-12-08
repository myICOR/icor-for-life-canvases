/* Zoom to fit that takes the ink in. Core's `zoomToFit` measures the cards
 * only, and the strokes live in `metadata.icorCanvases`, where it never
 * looks. Pure, so the tests drive it: no DOM, no Obsidian, types only from
 * the internals. With no stroke, or a build with no `zoomToBbox`, core fits
 * as it always did. */
import { readInk } from './format';
import type { InkStroke } from './format';
import { padBox, unionBox } from './geometry';
import type { Box } from './geometry';
import type { Canvas } from './internals';

/* Room around the content, in canvas units; the margin navigate.ts leaves. */
export const FIT_MARGIN = 40;

/* The stroke's points, plus half the pen width on every side. */
export function strokeBox(stroke: Pick<InkStroke, 'points' | 'width'>): Box | null {
  const { points, width } = stroke;
  if (points.length < 2) return null;
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (let i = 0; i + 1 < points.length; i += 2) {
    const x = points[i] ?? 0;
    const y = points[i + 1] ?? 0;
    box.minX = Math.min(box.minX, x);
    box.minY = Math.min(box.minY, y);
    box.maxX = Math.max(box.maxX, x);
    box.maxY = Math.max(box.maxY, y);
  }
  return padBox(box, width / 2);
}

export function contentBox(nodes: readonly Box[], strokes: readonly Pick<InkStroke, 'points' | 'width'>[]): Box | null {
  const inked = strokes.map(strokeBox).filter((b): b is Box => b !== null);
  return unionBox([...nodes, ...inked]);
}

/* The box to fit, or null when core's own fit is the right one. */
export function inkFitBox(nodes: readonly Box[], strokes: readonly Pick<InkStroke, 'points' | 'width'>[]): Box | null {
  if (strokes.length === 0) return null;
  const box = contentBox(nodes, strokes);
  return box && padBox(box, FIT_MARGIN);
}

export function fitWithInk(canvas: Pick<Canvas, 'nodes' | 'data' | 'zoomToBbox'>, native: () => void): void {
  const box = typeof canvas.zoomToBbox === 'function'
    ? inkFitBox([...canvas.nodes.values()].map((n) => n.getBBox()), readInk(canvas.data))
    : null;
  if (box) canvas.zoomToBbox(box);
  else native();
}

/* ---------- 1.2.0: a fit that leaves the overlays clear ---------- */

/* A rectangle in screen pixels, relative to the canvas view's top left.
   `strip: 'left'` marks the tool column: the fit keeps its whole width
   clear, top to bottom (1.2.1). Any other overlay is kept clear only where
   it is, a corner the cards may pass beside or above. */
export interface ScreenRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  strip?: 'left';
}

/* Where the view looks after a fit: the canvas point at the view's centre
   (core's tx, ty) and the zoom as log2 (core's tZoom). */
export interface ViewFit {
  x: number;
  y: number;
  zoom: number;
}

/* Room left between the content and an overlay, in screen pixels. */
export const OVERLAY_GAP = 16;
/* Room left between the content and the view's own edges (1.2.1: a fixed
   margin instead of core's 10 percent of air, which on a narrow pane
   cost a fifth of the zoom on top of the gaps). */
export const FIT_EDGE = 20;
/* Core's own limits: from 1/16 up to 100 percent, never more. */
export const FIT_MIN_SCALE = 1 / 16;
export const FIT_MAX_SCALE = 1;

const meets = (a: ScreenRect, b: ScreenRect): boolean => !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);

/* The area a fit may use: the view less its edge margin and less the
   tool column's whole width (with the gap); and the corners to keep
   clear, each grown by the gap. Overlays outside the view or with no size
   count for nothing. */
export function fitArea(view: { width: number; height: number }, overlays: readonly ScreenRect[], gap = OVERLAY_GAP): { area: ScreenRect; corners: ScreenRect[] } {
  const inView = overlays
    .map((o) => ({ left: Math.max(0, o.left), top: Math.max(0, o.top), right: Math.min(view.width, o.right), bottom: Math.min(view.height, o.bottom), strip: o.strip }))
    .filter((o) => o.right > o.left && o.bottom > o.top);
  let left = FIT_EDGE;
  for (const o of inView) if (o.strip === 'left') left = Math.max(left, o.right + gap);
  const area = { left, top: FIT_EDGE, right: view.width - FIT_EDGE, bottom: view.height - FIT_EDGE };
  const corners = inView
    .filter((o) => o.strip !== 'left')
    .map((o) => ({ left: o.left - gap, top: o.top - gap, right: o.right + gap, bottom: o.bottom + gap }));
  return { area, corners };
}

/* Where a w × h rectangle sits in `area`, clear of every corner, as near
   the area's centre as it can; null when there is no such place. The
   candidates are the centre and every edge of the area and the corners,
   on each axis. */
export function placeClear(w: number, h: number, area: ScreenRect, corners: readonly ScreenRect[]): ScreenRect | null {
  const aw = area.right - area.left;
  const ah = area.bottom - area.top;
  if (w > aw + 1e-9 || h > ah + 1e-9) return null;
  const clampX = (x: number): number => Math.min(Math.max(x, area.left), area.right - w);
  const clampY = (y: number): number => Math.min(Math.max(y, area.top), area.bottom - h);
  const cx = clampX(area.left + (aw - w) / 2);
  const cy = clampY(area.top + (ah - h) / 2);
  const xs = new Set<number>([cx, area.left, area.right - w].map(clampX));
  const ys = new Set<number>([cy, area.top, area.bottom - h].map(clampY));
  for (const c of corners) {
    xs.add(clampX(c.left - w));
    xs.add(clampX(c.right));
    ys.add(clampY(c.top - h));
    ys.add(clampY(c.bottom));
  }
  let best: { r: ScreenRect; d: number } | null = null;
  for (const x of xs) {
    for (const y of ys) {
      const r = { left: x, top: y, right: x + w, bottom: y + h };
      if (corners.some((c) => meets(r, c))) continue;
      const d = (x - cx) ** 2 + (y - cy) ** 2;
      if (!best || d < best.d - 1e-9) best = { r, d };
    }
  }
  return best?.r ?? null;
}

/* Zoom to fit `box` into the free part of the view (1.2.1): the pane
   less the tool column's width and an edge margin, with the minimap, the
   zoom bar and the chip kept clear only where they are. The largest zoom
   up to 100 percent at which the content has a place there; centred in
   the area when nothing is in the way, else moved the least it must be.
   Null for an empty view or no box. */
export function fitInView(box: Box | null, view: { width: number; height: number }, overlays: readonly ScreenRect[], gap = OVERLAY_GAP): ViewFit | null {
  if (!box || view.width <= 0 || view.height <= 0) return null;
  const w = Math.max(1, box.maxX - box.minX);
  const h = Math.max(1, box.maxY - box.minY);
  let { area, corners } = fitArea(view, overlays, gap);
  if (area.right - area.left <= 0 || area.bottom - area.top <= 0) {
    area = { left: 0, top: 0, right: view.width, bottom: view.height };
    corners = [];
  }
  const at = (scale: number): ScreenRect | null => placeClear(w * scale, h * scale, area, corners);
  let lo = FIT_MIN_SCALE;
  let hi = Math.min(FIT_MAX_SCALE, (area.right - area.left) / w, (area.bottom - area.top) / h);
  let scale: number;
  let spot: ScreenRect | null;
  if (hi <= lo) {
    scale = lo;
    spot = at(lo);
  } else if ((spot = at(hi))) {
    scale = hi;
  } else {
    spot = at(lo);
    for (let i = 0; i < 40 && spot; i++) {
      const mid = (lo + hi) / 2;
      const s = at(mid);
      if (s) {
        lo = mid;
        spot = s;
      } else hi = mid;
    }
    scale = lo;
  }
  /* Nothing clear even at the smallest zoom: centred, as core would. */
  const rect = spot ?? { left: area.left + (area.right - area.left - w * scale) / 2, top: area.top + (area.bottom - area.top - h * scale) / 2, right: 0, bottom: 0 };
  /* The view's centre in canvas units, from where the box's top left lands. */
  return { x: box.minX + (view.width / 2 - rect.left) / scale, y: box.minY + (view.height / 2 - rect.top) / scale, zoom: Math.log2(scale) };
}

/* The canvas members a fit writes: the target centre and zoom, as core's
   own zoomToBbox does. */
export interface FitTarget {
  tx: number;
  ty: number;
  tZoom: number;
  markViewportChanged(): void;
}

/* Fits the canvas around its cards and ink with the overlays kept clear.
   `measure` gives the view's size and the overlays, or null when the view
   cannot be measured; then the fit is the ink fit as before. True when it
   fitted on its own. */
export function fitAroundOverlays(
  canvas: Pick<Canvas, 'nodes' | 'data' | 'zoomToBbox'> & Partial<FitTarget>,
  measure: () => { view: { width: number; height: number }; overlays: ScreenRect[] } | null,
  native: () => void,
): boolean {
  const m = typeof canvas.markViewportChanged === 'function' && typeof canvas.tZoom === 'number' ? measure() : null;
  const box = contentBox([...canvas.nodes.values()].map((n) => n.getBBox()), readInk(canvas.data));
  const fit = m ? fitInView(box, m.view, m.overlays) : null;
  if (!fit) {
    fitWithInk(canvas, native);
    return false;
  }
  const target = canvas as FitTarget & { zoomCenter?: unknown };
  target.tx = fit.x;
  target.ty = fit.y;
  target.zoomCenter = null;
  target.tZoom = fit.zoom;
  target.markViewportChanged();
  return true;
}
