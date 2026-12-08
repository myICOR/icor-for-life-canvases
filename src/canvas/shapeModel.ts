/* A text card's shape and colours as data. They live on the node's own
 * data as `icorShape: string` and `icorStyle: { fill?, text? }`, which
 * the canvas keeps in the node's unknown keys across a load and a save
 * (1.13.7: node.setData keeps every key it does not know in
 * `unknownData`, node.getData spreads them back). Pure: no DOM, no
 * Obsidian. */

export type Shape = 'card' | 'rectangle' | 'rounded' | 'ellipse' | 'circle' | 'diamond' | 'triangle' | 'parallelogram' | 'bubble' | 'star';

export const SHAPES: readonly Shape[] = ['card', 'rectangle', 'rounded', 'ellipse', 'circle', 'diamond', 'triangle', 'parallelogram', 'bubble', 'star'];

export const SHAPE_LABELS: Readonly<Record<Shape, string>> = {
  card: 'Card (default)',
  rectangle: 'Rectangle',
  rounded: 'Rounded rectangle',
  ellipse: 'Ellipse',
  circle: 'Circle',
  diamond: 'Diamond',
  triangle: 'Triangle',
  parallelogram: 'Parallelogram',
  bubble: 'Speech bubble',
  star: 'Star',
};

/* Every shape but the plain card, the rectangle and the rounded
   rectangle is drawn as SVG geometry in a 0 to 100 box that stretches to
   the card (preserveAspectRatio none), with fill and a non-scaling
   stroke; no clip-path anywhere (Obsidian's scanner flags it). The two
   box shapes are a CSS box. */
export const SVG_SHAPES: readonly Shape[] = ['ellipse', 'circle', 'diamond', 'triangle', 'parallelogram', 'bubble', 'star'];

export type ShapeGeometry = { kind: 'ellipse' } | { kind: 'polygon'; points: string } | { kind: 'path'; d: string };

export const GEOMETRY: Readonly<Record<string, ShapeGeometry>> = {
  ellipse: { kind: 'ellipse' },
  circle: { kind: 'ellipse' },
  diamond: { kind: 'polygon', points: '50,0 100,50 50,100 0,50' },
  triangle: { kind: 'polygon', points: '50,0 100,100 0,100' },
  parallelogram: { kind: 'polygon', points: '20,0 100,0 80,100 0,100' },
  bubble: { kind: 'path', d: 'M0 0H100V75H35L20 100L22 75H0Z' },
  star: { kind: 'polygon', points: '50,0 61,35 98,35 68,57 79,91 50,70 21,91 32,57 2,35 39,35' },
};

export const SHAPE_KEY = 'icorShape';
export const STYLE_KEY = 'icorStyle';
/* Written into icorStyle; a card whose style carries a higher version
   was styled by a newer build and is read as default and never
   rewritten, the way the ink is versioned. */
export const SHAPE_VERSION = 1;

/* A colour for the fill or the text: '' (the card's own), '1' to '6'
   (the canvas palette), 'transparent' (fill only), or a hex colour. The
   outline is the card's own colour, set with the canvas's palette
   button; 0.2.0 wrote an `icorStyle.stroke`, which 0.3.0 migrates into
   the card's colour and drops. */
export type ShapeColor = string;

export type StrokeStyle = 'solid' | 'dashed' | 'dotted';

export const STROKE_STYLES: readonly StrokeStyle[] = ['solid', 'dashed', 'dotted'];

/* Screen pixels; the layer scales by the zoom multiplier. */
export const STROKE_WIDTHS: readonly number[] = [1, 1.5, 2, 3, 4, 6];

/* 1.8.0 (INKLINERL shapes, 7 Dec 2026: "the shapes with text look
   awful"): a shape's outline is 1.5 px by default, the weight of the
   lines between shapes, so a process reads as one calm drawing and not
   as a wireframe (1.2.3 made it a 1 px hairline; 0.x drew 2). Default
   widths are never written, so every shape saved with the old default
   draws at 1.5 now; a chosen width (2, 3, 4, 6, and now 1 for the
   hairline) is kept in the file. */
export const DEFAULT_STROKE_WIDTH = 1.5;

export interface ShapeStyle {
  shape: Shape;
  fill: ShapeColor;
  text: ShapeColor;
  strokeWidth: number;
  strokeStyle: StrokeStyle;
}

export const DEFAULT_STYLE: ShapeStyle = { shape: 'card', fill: '', text: '', strokeWidth: DEFAULT_STROKE_WIDTH, strokeStyle: 'solid' };

export function isStrokeStyle(v: unknown): v is StrokeStyle {
  return typeof v === 'string' && (STROKE_STYLES as readonly string[]).includes(v);
}

export function isStrokeWidth(v: unknown): v is number {
  return typeof v === 'number' && STROKE_WIDTHS.includes(v);
}

/* The SVG dash for a width and a pattern as two numbers, in the outline's
   own pixels before the zoom factor the stylesheet applies: dashes three
   widths long with a gap of two, dots as zero-length dashes under a round
   cap, and 0 0 for solid (an all-zero dash array renders solid). */
export function dashPair(width: number, style: StrokeStyle): [number, number] {
  if (style === 'dashed') return [width * 3, width * 2];
  if (style === 'dotted') return [0, width * 2];
  return [0, 0];
}

/* The same pair as one dash-array string, for a preview line. */
export function dashArray(width: number, style: StrokeStyle): string {
  const [a, b] = dashPair(width, style);
  return a === 0 && b === 0 ? 'none' : `${a} ${b}`;
}

export const PALETTE: readonly string[] = ['1', '2', '3', '4', '5', '6'];

export function isShape(v: unknown): v is Shape {
  return typeof v === 'string' && (SHAPES as readonly string[]).includes(v);
}

export function isHexColor(v: unknown): v is string {
  return typeof v === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(v);
}

export function isShapeColor(v: unknown): v is ShapeColor {
  return v === '' || v === 'transparent' || (typeof v === 'string' && PALETTE.includes(v)) || isHexColor(v);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/* True when the card's style was written by a newer build. */
export function isNewerShape(data: unknown): boolean {
  if (!isRecord(data)) return false;
  const style = data[STYLE_KEY];
  return isRecord(style) && typeof style.version === 'number' && style.version > SHAPE_VERSION;
}

/* The style on a node's data; anything unknown reads as the default. */
export function readShape(data: unknown): ShapeStyle {
  if (!isRecord(data) || isNewerShape(data)) return { ...DEFAULT_STYLE };
  const shape = isShape(data[SHAPE_KEY]) ? data[SHAPE_KEY] : 'card';
  const style = data[STYLE_KEY];
  const fill = isRecord(style) && isShapeColor(style.fill) ? style.fill : '';
  const text = isRecord(style) && isShapeColor(style.text) && style.text !== 'transparent' ? style.text : '';
  const strokeWidth = isRecord(style) && isStrokeWidth(style.strokeWidth) ? style.strokeWidth : DEFAULT_STROKE_WIDTH;
  const strokeStyle = isRecord(style) && isStrokeStyle(style.strokeStyle) ? style.strokeStyle : 'solid';
  return { shape, fill, text, strokeWidth, strokeStyle };
}

/* The 0.2.0 outline colour, if the data still carries one: a palette
   value or a hex colour that can become the card's own colour. */
export function legacyStroke(data: unknown): string | null {
  if (!isRecord(data)) return null;
  const style = data[STYLE_KEY];
  if (!isRecord(style) || !('stroke' in style)) return null;
  const stroke = style.stroke;
  return typeof stroke === 'string' && (PALETTE.includes(stroke) || isHexColor(stroke)) ? stroke : '';
}

/* A new data object with the patch applied and nothing else touched: a
   key the patch does not name keeps whatever value it has, including a
   shape or a style member this build does not know, so an older build
   changing a colour never wipes a newer build's shape. Default values
   remove their keys so an untouched card carries nothing. A card styled
   by a newer build comes back unchanged. Never mutates `data`. */
export function withShape(data: Record<string, unknown>, patch: Partial<ShapeStyle>): Record<string, unknown> {
  if (isNewerShape(data)) return data;
  const out: Record<string, unknown> = { ...data };
  if ('shape' in patch) {
    if (!patch.shape || patch.shape === 'card') delete out[SHAPE_KEY];
    else out[SHAPE_KEY] = patch.shape;
  }
  const touchesStyle = 'fill' in patch || 'text' in patch || 'strokeWidth' in patch || 'strokeStyle' in patch;
  if (touchesStyle) {
    const style: Record<string, unknown> = isRecord(data[STYLE_KEY]) ? { ...data[STYLE_KEY] } : {};
    if ('fill' in patch) {
      if (patch.fill) style.fill = patch.fill;
      else delete style.fill;
    }
    if ('text' in patch) {
      if (patch.text) style.text = patch.text;
      else delete style.text;
    }
    if ('strokeWidth' in patch) {
      if (patch.strokeWidth && patch.strokeWidth !== DEFAULT_STROKE_WIDTH) style.strokeWidth = patch.strokeWidth;
      else delete style.strokeWidth;
    }
    if ('strokeStyle' in patch) {
      if (patch.strokeStyle && patch.strokeStyle !== 'solid') style.strokeStyle = patch.strokeStyle;
      else delete style.strokeStyle;
    }
    delete style.version;
    if (Object.keys(style).length === 0) delete out[STYLE_KEY];
    else out[STYLE_KEY] = { version: SHAPE_VERSION, ...style };
  }
  return out;
}

/* The 0.2.0 outline key, removed; the rest of the style is kept. */
export function withoutLegacyStroke(data: Record<string, unknown>): Record<string, unknown> {
  if (!isRecord(data[STYLE_KEY]) || !('stroke' in data[STYLE_KEY])) return data;
  const style: Record<string, unknown> = { ...data[STYLE_KEY] };
  delete style.stroke;
  const out: Record<string, unknown> = { ...data };
  if (Object.keys(style).length === 0) delete out[STYLE_KEY];
  else out[STYLE_KEY] = style;
  return out;
}

/* The CSS value for a colour: a palette entry maps to the canvas's own
   variable so a theme that recolours the palette recolours the card. */
export function colorValue(color: ShapeColor): string {
  if (color === '') return '';
  if (color === 'transparent') return 'transparent';
  if (PALETTE.includes(color)) return `var(--canvas-color-${color})`;
  return color;
}

export function colorLabel(color: ShapeColor): string {
  const names: Record<string, string> = { '': 'Default', '1': 'Red', '2': 'Orange', '3': 'Yellow', '4': 'Green', '5': 'Cyan', '6': 'Purple', transparent: 'None' };
  return names[color] ?? color;
}

/* WCAG relative luminance of an sRGB colour, 0 to 1. */
export function relativeLuminance(r: number, g: number, b: number): number {
  const channel = (c: number): number => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/* Dark text on a light fill, light text on a dark one. */
export const CONTRAST_THRESHOLD = 0.5;

export function prefersDarkText(luminance: number): boolean {
  return luminance > CONTRAST_THRESHOLD;
}

/* The inset of the content box inside each shape (1.8.0): a fraction of
   the card's height (top, bottom) and width (left, right) that puts the
   box's corners on the shape's outline (its inscribed rectangle), plus a
   fixed room in canvas pixels on every side (`padX`, `padY`) so the
   words never come closer than 12 px to the outline. Moving a corner
   that sits on a straight edge in by 12 px on both axes leaves at least
   12 px to that edge whatever the edge's slope (a + b is at least the
   root of a squared plus b squared); the ellipse's corner sits on its
   45 degree point and moves in by 14, which keeps 12 to the curve up to
   a 3:1 card (test/shapes.test.mjs measures both). The stylesheet's
   padding table is this table point for point (the test reads it). A
   circle is drawn on the largest square that fits the card and its
   content box is that square's inscribed square, so it is handled
   apart. */
export interface Inset {
  top: number;
  right: number;
  bottom: number;
  left: number;
  /* Canvas pixels on the left and right, and on the top and bottom. */
  padX: number;
  padY: number;
}

/* The inner room every shape keeps between its words and its outline. */
export const SHAPE_ROOM = 12;

const ELLIPSE_EDGE = (1 - Math.SQRT1_2) / 2;

export const INSETS: Readonly<Record<Shape, Inset>> = {
  card: { top: 0, right: 0, bottom: 0, left: 0, padX: 0, padY: 0 },
  rectangle: { top: 0, right: 0, bottom: 0, left: 0, padX: 12, padY: 12 },
  rounded: { top: 0, right: 0, bottom: 0, left: 0, padX: 12, padY: 12 },
  ellipse: { top: ELLIPSE_EDGE, right: ELLIPSE_EDGE, bottom: ELLIPSE_EDGE, left: ELLIPSE_EDGE, padX: 14, padY: 14 },
  circle: { top: 0, right: 0, bottom: 0, left: 0, padX: 0, padY: 0 },
  diamond: { top: 0.25, right: 0.25, bottom: 0.25, left: 0.25, padX: 12, padY: 12 },
  triangle: { top: 0.5, right: 0.25, bottom: 0, left: 0.25, padX: 12, padY: 12 },
  parallelogram: { top: 0, right: 0.2, bottom: 0, left: 0.2, padX: 12, padY: 12 },
  bubble: { top: 0, right: 0, bottom: 0.25, left: 0, padX: 12, padY: 12 },
  star: { top: 0.35, right: 0.39, bottom: 0.38, left: 0.39, padX: 12, padY: 12 },
};

/* The circle's content square, as a fraction of the drawn square (its
   inscribed square), and the room inside it on every side. */
export const CIRCLE_INNER = Math.SQRT1_2;
export const CIRCLE_PAD = 12;

/* Fitted sizes land on this grid when the canvas has none of its own,
   so steps that fit the same words come out the same size. */
export const FIT_GRID = 8;

export interface FitInput {
  shape: Shape;
  width: number;
  height: number;
  /* The content's scroll size, in canvas units. */
  contentWidth: number;
  contentHeight: number;
  /* The canvas grid, when snapping is on; 0 otherwise. */
  grid: number;
}

function snapTo(grid: number): (v: number) => number {
  const step = grid > 0 ? grid : FIT_GRID;
  return (v: number): number => Math.ceil(v / step - 1e-9) * step;
}

/* The outer size that fits the content: the inner box the content needs
   plus the fixed room, divided by the shape's inner fractions, then both
   sides scaled by the same factor so the card keeps its aspect ratio and
   never shrinks; rounded up to the canvas grid, or to 8 px without one. */
export function fitSize(input: FitInput): { width: number; height: number } {
  const { shape, width, height, contentWidth, contentHeight, grid } = input;
  const snap = snapTo(grid);
  if (shape === 'circle') {
    /* A circle is drawn on a square: the card becomes one, no smaller
       than either side it had. */
    const side = (Math.max(contentWidth, contentHeight) + 2 * CIRCLE_PAD) / CIRCLE_INNER;
    const w = Math.max(side, width, height);
    return { width: snap(w), height: snap(w) };
  }
  const inset = INSETS[shape];
  const needW = (contentWidth + 2 * inset.padX) / (1 - inset.left - inset.right);
  const needH = (contentHeight + 2 * inset.padY) / (1 - inset.top - inset.bottom);
  const scale = Math.max(1, needW / width, needH / height);
  return { width: snap(width * scale), height: snap(height * scale) };
}

/* Wrapped text reflows as the card widens, so scaling the wrapped height
   overshoots. The first fit pass keeps the text's area (its wrapped
   width times height, plus a margin for line breaks) and solves for the
   card at its current aspect ratio; a second, linear pass runs only if
   the re-measure still overflows. */
export const AREA_MARGIN = 1.2;

export function fitSizeByArea(input: FitInput): { width: number; height: number } {
  const { shape, width, height, contentWidth, contentHeight, grid } = input;
  const area = contentWidth * contentHeight * AREA_MARGIN;
  const snap = snapTo(grid);
  if (shape === 'circle') {
    const side = (Math.sqrt(area) + 2 * CIRCLE_PAD) / CIRCLE_INNER;
    const w = Math.max(side, width, height);
    return { width: snap(w), height: snap(w) };
  }
  const inset = INSETS[shape];
  const fx = 1 - inset.left - inset.right;
  const fy = 1 - inset.top - inset.bottom;
  const px = 2 * inset.padX;
  const py = 2 * inset.padY;
  const aspect = width / height;
  /* (aspect h fx - px)(h fy - py) = area, solved for h. */
  const a = aspect * fx * fy;
  const b = -(aspect * fx * py + px * fy);
  const c = px * py - area;
  const needH = (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);
  const needW = aspect * needH;
  const scale = Math.max(1, needW / width, needH / height);
  return { width: snap(width * scale), height: snap(height * scale) };
}

/* ---------- 1.8.0: a snug fit ----------
   When the words already fit, Fit shape to text makes the shape exactly
   as big as its words need: the longest drawn line and the drawn height,
   plus the shape's room, through its inner fractions; never smaller than
   a step a pointer can hold. The line breaks stay as they are (the width
   is the longest line). Overflowing words still grow the shape first
   (fitSizeByArea, then fitSize), and the snug fit tightens it after. */
export const FIT_MIN_WIDTH = 96;
export const FIT_MIN_HEIGHT = 48;

export function fitToContent(input: { shape: Shape; contentWidth: number; contentHeight: number; grid: number }): { width: number; height: number } {
  const { shape, contentWidth, contentHeight, grid } = input;
  const snap = snapTo(grid);
  if (shape === 'circle') {
    const side = Math.max((Math.max(contentWidth, contentHeight) + 2 * CIRCLE_PAD) / CIRCLE_INNER, FIT_MIN_HEIGHT);
    return { width: snap(side), height: snap(side) };
  }
  const inset = INSETS[shape];
  const w = (contentWidth + 2 * inset.padX) / (1 - inset.left - inset.right);
  const h = (contentHeight + 2 * inset.padY) / (1 - inset.top - inset.bottom);
  return { width: snap(Math.max(w, FIT_MIN_WIDTH)), height: snap(Math.max(h, FIT_MIN_HEIGHT)) };
}

/* ---------- 1.8.0: shapes of one role on one row share a size ---------- */

export interface RowCard {
  id: string;
  shape: Shape;
  x: number;
  y: number;
  width: number;
  height: number;
}

/* Two cards are on one row when their middles are less than half the
   smaller card's height apart. */
export function onOneRow(a: { y: number; height: number }, b: { y: number; height: number }): boolean {
  const ca = a.y + a.height / 2;
  const cb = b.y + b.height / 2;
  return Math.abs(ca - cb) < Math.min(a.height, b.height) / 2;
}

/* The room kept between two cards when a size is evened out: a line and
   its arrowhead still fit between them. */
export const ROW_GAP = 24;

/* The cards a fit may touch besides the fitted ones: those joined to a
   fitted card by lines, at any distance (the same process). */
export function connectedTo(ids: Iterable<string>, edges: readonly { from: string; to: string }[]): Set<string> {
  const out = new Set(ids);
  let grew = true;
  while (grew) {
    grew = false;
    for (const e of edges) {
      if (out.has(e.from) && !out.has(e.to)) {
        out.add(e.to);
        grew = true;
      } else if (out.has(e.to) && !out.has(e.from)) {
        out.add(e.from);
        grew = true;
      }
    }
  }
  return out;
}

/* The sizes after a fit: every fitted card takes its fitted size, then
   the shaped cards of the same shape on its row that are fitted too or
   joined to it by lines (the steps of one process, its start and its end;
   never a stranger that happens to sit at the same height) take the
   largest width and height among them, each around its own middle, so a
   row reads as one rhythm. A card only grows to the row's size where that
   keeps ROW_GAP to every other card; otherwise it keeps its own. Returns
   only the cards whose size changes. */
export function evenRows(cards: readonly RowCard[], fitted: ReadonlyMap<string, { width: number; height: number }>, eligible?: ReadonlySet<string>): Map<string, { width: number; height: number }> {
  const own = new Map<string, { width: number; height: number }>();
  for (const card of cards) own.set(card.id, fitted.get(card.id) ?? { width: card.width, height: card.height });
  const may = (id: string): boolean => fitted.has(id) || !eligible || eligible.has(id);
  const size = new Map(own);
  const done = new Set<string>();
  for (const card of cards) {
    if (!fitted.has(card.id) || card.shape === 'card' || done.has(card.id)) continue;
    const row = cards.filter((other) => other.shape === card.shape && may(other.id) && (other.id === card.id || onOneRow(card, other)));
    for (const r of row) done.add(r.id);
    const width = Math.max(...row.map((r) => own.get(r.id)?.width ?? r.width));
    const height = Math.max(...row.map((r) => own.get(r.id)?.height ?? r.height));
    for (const r of row) {
      const mine = own.get(r.id) ?? { width: r.width, height: r.height };
      if (mine.width === width && mine.height === height) continue;
      const cx = r.x + r.width / 2;
      const cy = r.y + r.height / 2;
      const box = { x: cx - width / 2, y: cy - height / 2, width, height };
      const clear = cards.every((o) => {
        if (o.id === r.id) return true;
        const os = size.get(o.id) ?? { width: o.width, height: o.height };
        const ox = o.x + o.width / 2 - os.width / 2;
        const oy = o.y + o.height / 2 - os.height / 2;
        return box.x + box.width + ROW_GAP <= ox || ox + os.width + ROW_GAP <= box.x || box.y + box.height + ROW_GAP <= oy || oy + os.height + ROW_GAP <= box.y;
      });
      if (clear) size.set(r.id, { width, height });
    }
  }
  const out = new Map<string, { width: number; height: number }>();
  for (const card of cards) {
    const next = size.get(card.id);
    if (next && (next.width !== card.width || next.height !== card.height)) out.set(card.id, next);
  }
  return out;
}

/* A new process shape takes the size of the nearest shape of its kind on
   the row it lands on, so a step added beside steps matches them from the
   start; the preset otherwise. */
export function sizeOnRow(cards: readonly RowCard[], shape: Shape, at: { x: number; y: number }, preset: { width: number; height: number }): { width: number; height: number } {
  const probe = { y: at.y - preset.height / 2, height: preset.height };
  let best: RowCard | null = null;
  let bestDist = Infinity;
  for (const c of cards) {
    if (c.shape !== shape || !onOneRow(probe, c)) continue;
    const dist = Math.abs(c.x + c.width / 2 - at.x);
    if (dist < bestDist) {
      best = c;
      bestDist = dist;
    }
  }
  return best ? { width: best.width, height: best.height } : { ...preset };
}

/* ---------- 1.8.0: a line's label where it has room ----------
   The pill rides the middle of its line. On a line too short for it (the
   pill plus an arrowhead and a little air at each end, all in canvas
   units) it moves off the line: above a line that runs across, beside one
   that runs up or down, so it never covers the arrowhead. Where even the
   gap between the two cards is narrower than the pill, it would sit on a
   card either way, so it is hidden (its words stay in the line's data and
   show again when the cards move apart or the view zooms in). */
export function labelPlace(from: { x: number; y: number }, to: { x: number; y: number }, label: { width: number; height: number }, arrow: number): 'on' | 'above' | 'beside' | 'hidden' {
  const dx = Math.abs(to.x - from.x);
  const dy = Math.abs(to.y - from.y);
  const across = dx >= dy;
  const length = Math.hypot(dx, dy);
  const size = across ? label.width : label.height;
  if (length >= size + 2 * arrow) return 'on';
  if (length < size) return 'hidden';
  return across ? 'above' : 'beside';
}

/* ---------- 1.2.7: a card is what its data says, at any zoom ---------- */

/* What the checks read off a card: its own fields and its data. */
export interface CardLike {
  text?: unknown;
  filePath?: unknown;
  url?: unknown;
  unknownData?: unknown;
  getData?: () => unknown;
}

/* The `type` a card is saved with, from its data, never from what is
   drawn; '' when it cannot be read. */
export function cardDataType(n: CardLike): string {
  try {
    const data = typeof n.getData === 'function' ? n.getData() : null;
    const type = isRecord(data) ? data.type : undefined;
    if (typeof type === 'string') return type;
  } catch {
    /* the unknown keys below */
  }
  return isRecord(n.unknownData) && typeof n.unknownData.type === 'string' ? n.unknownData.type : '';
}

/* A text card: it carries `text`, or its data says "text", and nothing a
   file or link card carries. Zoomed far out the card's words are not
   drawn (R3-24); the card is still a text card. */
export function isTextCardLike(n: CardLike | null | undefined): boolean {
  if (!n) return false;
  if (typeof n.filePath === 'string' || typeof n.url === 'string') return false;
  return typeof n.text === 'string' || cardDataType(n) === 'text';
}

/* A text card with one of the plugin's shapes, read from its data
   (`icorShape`). */
export function isShapedTextCard(n: CardLike | null | undefined): boolean {
  return !!n && isTextCardLike(n) && readShape(n.unknownData).shape !== 'card';
}

/* ---------- 1.2.8: a shaped card's own label at low zoom ---------- */

/* 1.8.0: how a shaped card's zoomed-out label fits the card on screen:
   hidden where fewer than three characters (and the ellipsis) would show
   or less than one line's height is there, two lines where the card is
   tall enough for them, one otherwise; and the room it keeps at each
   side, so it stays inside the outline. Screen pixels: the label's line
   (13 px at a 1.3 line), a character of it on average, its ellipsis, its
   own padding and the air above and below two lines. The width is the
   shape's own width across the band the lines take in its middle: all of
   it in a box, most of it in an ellipse, less in a diamond. */
export const LABEL_LINE = 17;
export const LABEL_CHAR = 6.5;
export const LABEL_ELLIPSIS = 8;
export const LABEL_PAD = 6;
export const LABEL_AIR = 8;
/* The ink of a line (its letters without the line's leading): what must
   stay inside a curve or a slant. */
export const LABEL_INK = 10;

/* The shape's width at its middle across a band `band` high, as a share
   of the card's width. */
function bandWidth(shape: Shape, band: number, height: number): number {
  const t = Math.min(1, band / height);
  if (shape === 'ellipse' || shape === 'circle') return Math.sqrt(Math.max(0, 1 - t * t));
  if (shape === 'diamond') return Math.max(0, 1 - t);
  if (shape === 'triangle') return Math.max(0, 0.5 - t / 2);
  if (shape === 'parallelogram') return 0.8;
  if (shape === 'star') return 0.22;
  return 1;
}

export function labelFit(shape: Shape, text: string, screen: { width: number; height: number }): { lines: 0 | 1 | 2; side: number } {
  const shown = Math.min(text.length, 3);
  const need = shown * LABEL_CHAR + (text.length > 3 ? LABEL_ELLIPSIS : 0);
  const fits = (lines: number): number => {
    const across = (shape === 'circle' ? Math.min(screen.width, screen.height) : screen.width) * bandWidth(shape, (lines - 1) * LABEL_LINE + LABEL_INK, screen.height);
    return across - 2 * LABEL_PAD;
  };
  const side = (lines: number): number => Math.max(LABEL_PAD, (screen.width - fits(lines)) / 2);
  if (shown === 0 || screen.height < LABEL_LINE || fits(1) < need) return { lines: 0, side: LABEL_PAD };
  if (screen.height >= 2 * LABEL_LINE + LABEL_AIR && fits(2) >= need * 2) return { lines: 2, side: side(2) };
  return { lines: 1, side: side(1) };
}

/* The words a shaped card shows when core draws none (zoomed far out):
   its first line without list, heading or emphasis marks; '' for none.
   One line; the stylesheet cuts it with an ellipsis. */
export function shapeLabel(text: string): string {
  const line = text
    .split('\n')
    .map((l) => l.replace(/^\s*(#{1,6}\s+|[-*+]\s+(\[[ xX]\]\s+)?|\d+[.)]\s+|>\s+)/, '').replace(/[*_`~]/g, '').trim())
    .find((l) => l.length > 0);
  return line ?? '';
}
