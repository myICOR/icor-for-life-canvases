/* How the minimap paints (1.2.0, INKLINER): a card is a faint light of its
 * colour (its type's colour on a typed card, its canvas colour, else a
 * neutral grey) with a thin line of the same, never a filled block; a
 * group is the line alone; the view is a neutral line, never the marker,
 * which the active tool already wears. Pure: the minimap hands in the
 * colours it read from the theme. */

export interface Paint {
  fill: string;
  fillAlpha: number;
  stroke: string;
  strokeAlpha: number;
}

/* 1.2.3 (INKLINER round 2): a 1 px outline in the type's colour over an
   8 percent fill; 18 percent still read as a filled block. */
export const CARD_FILL_ALPHA = 0.08;
export const CARD_STROKE_ALPHA = 1;
export const NEUTRAL_FILL_ALPHA = 0.06;
export const NEUTRAL_STROKE_ALPHA = 0.45;
export const VIEW_ALPHA = 0.7;

/* A card or group: `color` is the colour it shows ('' when it has none),
   `neutral` the theme's grey. */
export function minimapPaint(color: string, neutral: string, group: boolean): Paint {
  const own = color.trim() !== '';
  const c = own ? color : neutral;
  const fillAlpha = group ? 0 : own ? CARD_FILL_ALPHA : NEUTRAL_FILL_ALPHA;
  return { fill: c, fillAlpha, stroke: c, strokeAlpha: own ? CARD_STROKE_ALPHA : NEUTRAL_STROKE_ALPHA };
}

/* The view's rectangle: a neutral line. */
export function viewPaint(neutral: string): { stroke: string; alpha: number; width: number } {
  return { stroke: neutral || 'currentColor', alpha: VIEW_ALPHA, width: 1 };
}

/* 1.8.0: how the view shows. Its rectangle is a line only while it sits
   clear inside the panel (VIEW_EDGE px from every side): a side running
   along the panel's border doubled the panel's frame (INKLINERL rule 16)
   and a side cut by it left a stray edge. A view that reaches a border is
   a quiet wash instead, and a view that takes in everything shows
   nothing: the panel's border says it. */
export const VIEW_EDGE = 12;
export const VIEW_WASH_ALPHA = 0.08;

export function viewLook(view: { x: number; y: number; width: number; height: number }, box: { width: number; height: number }): 'line' | 'wash' | 'none' {
  const clear = view.y > VIEW_EDGE && view.x > VIEW_EDGE && view.x + view.width < box.width - VIEW_EDGE && view.y + view.height < box.height - VIEW_EDGE;
  if (clear) return 'line';
  const all = view.x <= VIEW_EDGE && view.y <= VIEW_EDGE && view.x + view.width >= box.width - VIEW_EDGE && view.y + view.height >= box.height - VIEW_EDGE;
  return all ? 'none' : 'wash';
}

/* ---------- 1.2.4: the node layer's size ---------- */

/* The backing size a layer needs for a panel box at a device pixel ratio. */
export function backingSize(box: { width: number; height: number }, ratio: number): { width: number; height: number } {
  const r = ratio > 0 ? ratio : 1;
  return { width: Math.max(0, Math.round(box.width * r)), height: Math.max(0, Math.round(box.height * r)) };
}

/* True when the cards must be drawn again before the view: the panel has
   a size now and the node layer does not match it (it was sized while the
   panel had no box yet, 0 x 0, and nothing redrew it: the empty minimap of
   the 1.2.3 app check), or there are cards and no fit was made. */
export function nodesStale(layer: { width: number; height: number }, box: { width: number; height: number }, ratio: number, hasNodes: boolean, hasFit: boolean): boolean {
  const want = backingSize(box, ratio);
  if (want.width === 0 || want.height === 0) return false;
  if (layer.width !== want.width || layer.height !== want.height) return true;
  return hasNodes && !hasFit;
}

/* ---------- 1.2.6: the minimap on a narrow pane ---------- */

/* Below this canvas width the minimap is hidden unless asked for (M, the
   command or the zoom menu); it took a quarter of a narrow pane
   (INKLINER round 3, R7). */
export const MINIMAP_MIN_PANE = 800;

/* Shown when the member said so for this view, else when the pane is wide
   enough. */
export function minimapVisible(paneWidth: number, override: boolean | null): boolean {
  return override ?? paneWidth >= MINIMAP_MIN_PANE;
}

/* What M (or the command) does: on a wide pane it turns the minimap
   setting on or off as before; on a narrow pane, where the minimap hides
   by itself, it shows or hides it in this view only. */
export function minimapToggle(s: { setting: boolean; narrow: boolean; override: boolean | null }): { setting: boolean; override: boolean | null } {
  if (!s.setting) return { setting: true, override: s.narrow ? true : null };
  if (!s.narrow) return { setting: false, override: null };
  return { setting: true, override: !minimapVisible(0, s.override) };
}
