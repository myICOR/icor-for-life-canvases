/* The ink as a picture (1.1.0). The strokes stay editable under
 * `metadata.icorCanvases`; a copy goes into an SVG file that a plain file
 * card shows behind the other cards, so the drawing is still there in
 * plain Obsidian with this plugin off. The card is marked `icorInk: true`
 * on its own data, and the plugin hides it while it runs (it draws the
 * live ink itself). Pure: strokes in, the file text and the card's
 * rectangle out. */
import type { CanvasFileData, CanvasNodeData, InkColor, InkStroke } from './format';
import { pathData } from './inkModel';

export const INK_CARD_KEY = 'icorInk';

export interface InkPicture {
  svg: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/* The box of every stroke, padded by the widest stroke so nothing is cut. */
export function inkBox(strokes: readonly InkStroke[]): { x: number; y: number; width: number; height: number } | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let pad = 0;
  for (const s of strokes) {
    pad = Math.max(pad, s.width);
    for (let i = 0; i + 1 < s.points.length; i += 2) {
      const x = s.points[i] ?? 0;
      const y = s.points[i + 1] ?? 0;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  if (!Number.isFinite(minX)) return null;
  pad = Math.ceil(pad + 2);
  const x = Math.floor(minX - pad);
  const y = Math.floor(minY - pad);
  return { x, y, width: Math.max(1, Math.ceil(maxX + pad) - x), height: Math.max(1, Math.ceil(maxY + pad) - y) };
}

function escapeAttr(v: string): string {
  return v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

/* The picture: one path per stroke in canvas coordinates, shifted to the
   box. `colorOf` turns a palette value into a colour a file can carry. */
export function inkPicture(strokes: readonly InkStroke[], colorOf: (color: InkColor) => string): InkPicture | null {
  const box = inkBox(strokes);
  if (!box) return null;
  const paths = strokes
    .map((s) => {
      const shifted = s.points.map((v, i) => Math.round((v - (i % 2 === 0 ? box.x : box.y)) * 10) / 10);
      return `  <path d="${pathData(shifted)}" stroke="${escapeAttr(colorOf(s.color))}" stroke-width="${s.width}"/>`;
    })
    .join('\n');
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${box.width}" height="${box.height}" viewBox="0 0 ${box.width} ${box.height}">`,
    '  <!-- The ink of a canvas, drawn with ICOR Canvases. The editable strokes live in the canvas file; this picture follows them. -->',
    '  <g fill="none" stroke-linecap="round" stroke-linejoin="round">',
    paths,
    '  </g>',
    '</svg>',
    '',
  ].join('\n');
  return { svg, ...box };
}

/* The picture of no ink: what the file holds after an undo took the
   last stroke away, so plain Obsidian shows nothing there either. */
export const EMPTY_PICTURE = '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1" viewBox="0 0 1 1"></svg>\n';

/* The ink card in a canvas's data, when there is one. */
export function inkCardOf(data: CanvasFileData): CanvasNodeData | null {
  for (const node of data.nodes ?? []) {
    if ((node as unknown as Record<string, unknown>)[INK_CARD_KEY] === true && node.type === 'file') return node;
  }
  return null;
}

/* The canvas palette as fixed colours, for a picture that has no theme:
   Obsidian's default canvas colours, and a grey for the default ink that
   reads on paper and on ink alike. Used when the theme's own values
   cannot be read. */
export const FIXED_INK_COLORS: Readonly<Record<InkColor, string>> = {
  '': '#808080',
  '1': '#fb464c',
  '2': '#e9973f',
  '3': '#e0de71',
  '4': '#44cf6e',
  '5': '#53dfdd',
  '6': '#a882ff',
};

/* A theme's `--canvas-color-N` is an "r, g, b" triplet; anything else is
   used as it is when it looks like a colour. */
export function colorFromVariable(value: string, fallback: string): string {
  const v = value.trim();
  if (/^\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}$/.test(v)) return `rgb(${v})`;
  if (/^(#[0-9a-f]{3,8}|rgba?\([^)]*\)|hsla?\([^)]*\))$/i.test(v)) return v;
  return fallback;
}
