/* The ink's picture for plain Obsidian (1.1.0). After every change to the
 * strokes, the drawing is written as an SVG file (the vault's pictures
 * folder, `Canvas ink/`, or beside the canvas) and shown by one plain file
 * card behind the other cards, marked `icorInk: true`. With the plugin on
 * that card is hidden and the live ink is drawn as before; with it off,
 * core Canvas shows the picture. The file's path is kept in the blob as
 * `inkPicture` so a canvas keeps its one picture. A canvas is never
 * written just by opening it: the picture starts with the next stroke. */
import { Notice, TFile, debounce, normalizePath } from 'obsidian';
import type { App } from 'obsidian';
import { readBlobString, readInk, withBlobString } from './format';
import type { CanvasNodeData, InkColor, InkStroke } from './format';
import { EMPTY_PICTURE, FIXED_INK_COLORS, INK_CARD_KEY, colorFromVariable, inkPicture } from './inkSvg';
import { isFileNode, isInkCard } from './internals';
import type { Canvas, CanvasNode } from './internals';
import type { NodeAddHook } from './nodeHook';
import { inkPicturePath } from './inkPath';
import type { KitSchema as Schema } from '../icor-kit';

export const PICTURE_KEY = 'inkPicture';
const CARD_CLASS = 'icor-canvases-ink-card';

export interface InkMirrorHost {
  app: App;
  schema(): Schema | null;
  log(message: string): void;
}

function newId(): string {
  let id = '';
  for (let i = 0; i < 16; i++) id += Math.floor(Math.random() * 16).toString(16);
  return id;
}

export class InkMirror {
  private unhook: (() => void) | null = null;
  private disposed = false;
  /* The file write waits for a pause in the drawing; the card and the
     blob change with the stroke itself, in the same save, so one undo
     takes back the stroke and its picture together. */
  private pending: { path: string; svg: string } | null = null;
  private readonly flush = debounce(() => void this.writeFile(), 400, true);

  constructor(
    private readonly canvas: Canvas,
    private readonly nodes: NodeAddHook,
    private readonly host: InkMirrorHost,
  ) {}

  attach(): void {
    this.unhook = this.nodes.on((node) => this.mark(node));
    for (const node of this.canvas.nodes.values()) this.mark(node);
  }

  dispose(): void {
    this.disposed = true;
    this.flush.run();
    this.unhook?.();
    for (const node of this.canvas.nodes.values()) node.nodeEl.removeClass(CARD_CLASS);
  }

  private mark(node: CanvasNode): void {
    if (!this.disposed) node.nodeEl.toggleClass(CARD_CLASS, isInkCard(node));
  }

  private inkCard(): CanvasNode | null {
    for (const node of this.canvas.nodes.values()) if (isInkCard(node)) return node;
    return null;
  }

  private colorOf(color: InkColor): string {
    const fallback = FIXED_INK_COLORS[color];
    if (color === '') return fallback;
    const value = this.canvas.wrapperEl.win.getComputedStyle(this.canvas.wrapperEl).getPropertyValue(`--canvas-color-${color}`);
    return colorFromVariable(value, fallback);
  }

  /* Called by the ink layer with the new strokes already in `canvas.data`
     and before it saves: the card follows the strokes, the blob names the
     picture, and the file is written a moment later. Never a save of its
     own. */
  onCommit(strokes: InkStroke[]): void {
    const { canvas, host } = this;
    const canvasFile = canvas.view.file;
    if (this.disposed || !canvasFile || canvas.readonly) return;
    const card = this.inkCard();
    const known = readBlobString(canvas.data, PICTURE_KEY) ?? (isFileNode(card) ? card.filePath : null);
    const picture = inkPicture(strokes, (c) => this.colorOf(c));
    if (!picture) {
      if (card) canvas.removeNode(card);
      if (known) this.schedule(known, EMPTY_PICTURE);
      return;
    }
    const vault = host.app.vault;
    const path = known ?? normalizePath(inkPicturePath(host.schema(), canvasFile.path, (p) => vault.getAbstractFileByPath(p) !== null));
    const rect = { x: picture.x, y: picture.y, width: picture.width, height: picture.height };
    if (card) {
      if (card.x !== rect.x || card.y !== rect.y || card.width !== rect.width || card.height !== rect.height) card.moveAndResize?.(rect);
    } else {
      const data: CanvasNodeData & Record<string, unknown> = { id: newId(), type: 'file', file: path, ...rect, [INK_CARD_KEY]: true };
      canvas.importData({ nodes: [data], edges: [] }, false);
      const added = this.inkCard();
      /* Behind every card: the save writes cards in z order. */
      if (added) (added as CanvasNode & { zIndex?: number }).zIndex = -1;
    }
    if (readBlobString(canvas.data, PICTURE_KEY) !== path) canvas.data = withBlobString(canvas.data, PICTURE_KEY, path);
    this.schedule(path, picture.svg);
  }

  /* A load, an undo or a redo: the data came back with its card; only the
     file is brought in line, and the canvas's history is left alone. */
  onReload(): void {
    for (const node of this.canvas.nodes.values()) this.mark(node);
    const card = this.inkCard();
    if (!isFileNode(card)) return;
    const svg = inkPicture(readInk(this.canvas.data), (c) => this.colorOf(c))?.svg ?? EMPTY_PICTURE;
    this.schedule(card.filePath, svg);
  }

  private schedule(path: string, svg: string): void {
    this.pending = { path, svg };
    this.flush();
  }

  private async writeFile(): Promise<void> {
    const job = this.pending;
    this.pending = null;
    if (!job) return;
    const vault = this.host.app.vault;
    try {
      const existing = vault.getAbstractFileByPath(job.path);
      if (existing instanceof TFile) {
        if ((await vault.read(existing)) !== job.svg) await vault.modify(existing, job.svg);
        return;
      }
      if (job.svg === EMPTY_PICTURE) return;
      const folder = job.path.slice(0, job.path.lastIndexOf('/'));
      if (folder && !vault.getAbstractFileByPath(folder)) await vault.createFolder(folder);
      await vault.create(job.path, job.svg);
      this.host.log(`ink picture saved: ${job.path}`);
    } catch (error) {
      new Notice(`Could not save the ink as a picture: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
