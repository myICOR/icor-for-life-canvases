/* The minimap: a small panel at the bottom right of the canvas, above the
 * zoom bar, drawn on two stacked <canvas> elements. The node layer draws
 * every card as a rounded rectangle, a faint light of its type or canvas
 * colour with a thin line, grey without one (groups as outlines, edges
 * left out; src/canvas/minimapStyle.ts) with the whole content fitted; it redraws only when
 * cards change (add, remove, move, colour, a load, an undo), with a
 * trailing debounce so a drag costs one redraw. The viewport layer draws
 * the current view as a neutral line and redraws only when the canvas
 * itself schedules a frame (an instance wrap of `requestFrame`, which
 * core calls once per animated frame and never while idle), one
 * requestAnimationFrame at a time. A press or drag on the map moves the
 * view so that point is the centre; a wheel turn zooms the canvas. The
 * panel does not exist in the DOM while the map is off. */
import { debounce } from 'obsidian';
import { around, isGroupNode, isInkCard, nodeColor } from './internals';
import type { BBox, Canvas, CanvasNode } from './internals';
import type { NodeAddHook } from './nodeHook';
import { padBox, unionBox } from './geometry';
import { MINIMAP_MIN_PANE, backingSize, minimapPaint, minimapVisible, nodesStale, VIEW_WASH_ALPHA, viewLook, viewPaint } from './minimapStyle';

export interface MinimapHost {
  log(message: string): void;
}

/* Around the content, as a fraction of the larger side. */
const CONTENT_PADDING = 0.06;
/* One wheel notch, in log2 zoom. */
const WHEEL_STEP = 0.2;
const NODE_DEBOUNCE_MS = 100;
const TYPE_COLOR_VAR = '--icor-canvases-type-color';
const PALETTE_VARS = ['--canvas-color-1', '--canvas-color-2', '--canvas-color-3', '--canvas-color-4', '--canvas-color-5', '--canvas-color-6'];

interface Fit {
  scale: number;
  offsetX: number;
  offsetY: number;
}

export class Minimap {
  private readonly panel: HTMLElement;
  private readonly nodeLayer: HTMLCanvasElement;
  private readonly viewLayer: HTMLCanvasElement;
  private readonly abort = new AbortController();
  private readonly restores: (() => void)[] = [];
  private unhook: (() => void) | null = null;
  private fit: Fit | null = null;
  /* The view's neutral line colour, read with the node colours in
     drawNodes (a style read per node redraw, never per animated frame); a
     theme change redraws through css-change. Never the accent: the
     marker belongs to the active tool (INKLINER, 1.2.0). */
  private line = '';
  private frame = 0;
  private resizeObserver: ResizeObserver | null = null;
  /* Shown or hidden in this view by the member on a narrow pane (M), or
     null to follow the pane's width (1.2.6). */
  private override: boolean | null = null;
  private narrow: boolean | null = null;
  private readonly redrawNodes = debounce(() => this.drawNodes(), NODE_DEBOUNCE_MS, true);

  constructor(
    private readonly canvas: Canvas,
    private readonly nodes: NodeAddHook,
    private readonly host: MinimapHost,
  ) {
    /* Its tooltip goes above it, never onto the zoom bar below (1.2.5). */
    this.panel = createDiv({ cls: 'icor-canvases-minimap', attr: { 'aria-label': 'Minimap', 'data-tooltip-position': 'top' } });
    this.nodeLayer = this.panel.createEl('canvas', { cls: 'icor-canvases-minimap-nodes' });
    this.viewLayer = this.panel.createEl('canvas', { cls: 'icor-canvases-minimap-view' });
  }

  attach(): void {
    const canvas = this.canvas;
    canvas.wrapperEl.appendChild(this.panel);
    const nodesChanged = (): void => {
      this.redrawNodes();
    };
    const viewportChanged = (): void => this.scheduleView();
    this.unhook = this.nodes.on(nodesChanged);
    for (const name of ['removeNode', 'markMoved', 'markDirty', 'setData', 'applyHistory'] as const) {
      if (typeof canvas[name] !== 'function') continue;
      this.restores.push(
        around(canvas, name, (original) => {
          return function (this: Canvas, ...args: unknown[]) {
            (original as (...a: unknown[]) => unknown).apply(this, args);
            nodesChanged();
          };
        }),
      );
    }
    this.restores.push(
      around(canvas, 'requestFrame', (original) => {
        return function (this: Canvas) {
          original.call(this);
          viewportChanged();
        };
      }),
    );
    const signal = this.abort.signal;
    this.panel.addEventListener('pointerdown', (evt) => this.onPress(evt), { signal });
    this.panel.addEventListener('wheel', (evt) => this.onWheel(evt), { signal, passive: false });
    for (const type of ['click', 'dblclick', 'contextmenu'] as const) {
      this.panel.addEventListener(type, (evt) => evt.stopPropagation(), { signal });
    }
    /* The panel has no box until the view is laid out; the cards are drawn
       again whenever its box changes, the first real size included (1.2.4). */
    if (typeof ResizeObserver === 'function') {
      this.resizeObserver = new ResizeObserver(() => {
        this.applyVisibility();
        this.redrawNodes();
      });
      this.resizeObserver.observe(this.panel);
      this.resizeObserver.observe(canvas.wrapperEl);
    }
    this.applyVisibility();
    this.drawNodes();
    this.host.log('minimap on');
  }

  /* True when the pane is narrower than the minimap wants (1.2.6). */
  isNarrow(): boolean {
    const width = this.canvas.wrapperEl.clientWidth;
    return width > 0 && width < MINIMAP_MIN_PANE;
  }

  /* Shows (true) or hides (false) the minimap in this view, or lets it
     follow the pane's width again (null). */
  setOverride(value: boolean | null): void {
    this.override = value;
    this.applyVisibility();
  }

  /* What the member sees: on, and not hidden for a narrow pane. */
  isVisible(): boolean {
    return !this.panel.hasClass('icor-canvases-minimap-off');
  }

  get shownByOverride(): boolean | null {
    return this.override;
  }

  /* Hidden on a narrow pane unless the member asked for it; a pane that
     crosses the width forgets the member's choice. */
  private applyVisibility(): void {
    const width = this.canvas.wrapperEl.clientWidth;
    if (width <= 0) return;
    const narrow = width < MINIMAP_MIN_PANE;
    if (this.narrow !== null && narrow !== this.narrow) this.override = null;
    this.narrow = narrow;
    this.panel.toggleClass('icor-canvases-minimap-off', !minimapVisible(width, this.override));
  }

  /* A full redraw, for a theme change. */
  redraw(): void {
    this.redrawNodes();
  }

  dispose(): void {
    this.abort.abort();
    this.redrawNodes.cancel();
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    if (this.frame) this.panel.win.cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.unhook?.();
    for (const restore of this.restores.splice(0).reverse()) restore();
    this.panel.detach();
    this.host.log('minimap off');
  }

  /* The content box of every card, or null on an empty canvas. */
  private contentBox(): BBox | null {
    const boxes: BBox[] = [];
    for (const node of this.canvas.nodes.values()) boxes.push(node.getBBox());
    const box = unionBox(boxes);
    return box ? padBox(box, Math.max(box.maxX - box.minX, box.maxY - box.minY) * CONTENT_PADDING) : null;
  }

  /* Sizes both layers to the panel at the device pixel ratio; cheap, and
     only done from the two draw paths. */
  private size(layer: HTMLCanvasElement): { w: number; h: number; ratio: number } {
    const ratio = this.panel.win.devicePixelRatio || 1;
    const { w, h } = this.box();
    const want = backingSize({ width: w, height: h }, ratio);
    /* No box yet: leave the layer as it is; the next draw sizes it. */
    if (want.width > 0 && want.height > 0 && (layer.width !== want.width || layer.height !== want.height)) {
      layer.width = want.width;
      layer.height = want.height;
    }
    return { w, h, ratio };
  }

  /* The panel's box in CSS pixels, read when a draw runs. */
  private box(): { w: number; h: number } {
    return { w: this.panel.clientWidth, h: this.panel.clientHeight };
  }

  private drawNodes(): void {
    if (this.abort.signal.aborted) return;
    const { w, h, ratio } = this.size(this.nodeLayer);
    const ctx = this.nodeLayer.getContext('2d');
    if (!ctx || w === 0 || h === 0) return;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const box = this.contentBox();
    if (!box) {
      this.fit = null;
      this.drawView();
      return;
    }
    const scale = Math.min(w / (box.maxX - box.minX), h / (box.maxY - box.minY));
    const fit: Fit = {
      scale,
      offsetX: (w - (box.maxX - box.minX) * scale) / 2 - box.minX * scale,
      offsetY: (h - (box.maxY - box.minY) * scale) / 2 - box.minY * scale,
    };
    this.fit = fit;
    const styles = this.panel.win.getComputedStyle(this.canvas.wrapperEl);
    const palette = PALETTE_VARS.map((v) => styles.getPropertyValue(v).trim());
    const muted = styles.getPropertyValue('--text-faint').trim() || 'gray';
    this.line = styles.getPropertyValue('--text-muted').trim() || muted;
    const radius = Math.max(1, 3 * Math.min(1, scale * 40));
    const groups: CanvasNode[] = [];
    for (const node of this.canvas.nodes.values()) {
      /* The ink's picture card: the ink is drawn as ink, not as a card. */
      if (isInkCard(node)) continue;
      if (isGroupNode(node)) {
        groups.push(node);
        continue;
      }
      this.paint(ctx, node, fit, radius, minimapPaint(this.colorOf(this.typeColorOf(node) || nodeColor(node), palette, ''), muted, false));
    }
    for (const node of groups) {
      this.paint(ctx, node, fit, radius, minimapPaint(this.colorOf(nodeColor(node), palette, ''), muted, true));
    }
    ctx.globalAlpha = 1;
    this.drawView();
  }

  /* A typed card's colour (set on the card by src/canvas/objects.ts), or
     ''. A theme variable is resolved through the card's computed style,
     only for typed cards and only on a node redraw. */
  private typeColorOf(node: CanvasNode): string {
    const own = node.nodeEl.style.getPropertyValue(TYPE_COLOR_VAR).trim();
    if (!own.includes('var(')) return own;
    return this.panel.win.getComputedStyle(node.nodeEl).getPropertyValue(TYPE_COLOR_VAR).trim();
  }

  private paint(ctx: CanvasRenderingContext2D, node: CanvasNode, fit: Fit, radius: number, p: ReturnType<typeof minimapPaint>): void {
    this.roundRect(ctx, node, fit, radius);
    if (p.fillAlpha > 0) {
      ctx.globalAlpha = p.fillAlpha;
      ctx.fillStyle = p.fill;
      ctx.fill();
    }
    ctx.globalAlpha = p.strokeAlpha;
    ctx.strokeStyle = p.stroke;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  private colorOf(color: string, palette: string[], muted: string): string {
    if (color === '') return muted;
    const index = Number(color);
    if (Number.isInteger(index) && index >= 1 && index <= 6) return palette[index - 1] || muted;
    return color;
  }

  private roundRect(ctx: CanvasRenderingContext2D, node: CanvasNode, fit: Fit, radius: number): void {
    const x = node.x * fit.scale + fit.offsetX;
    const y = node.y * fit.scale + fit.offsetY;
    const w = Math.max(1, node.width * fit.scale);
    const h = Math.max(1, node.height * fit.scale);
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, Math.min(radius, w / 2, h / 2));
  }

  private scheduleView(): void {
    if (this.frame || this.abort.signal.aborted) return;
    this.frame = this.panel.win.requestAnimationFrame(() => {
      this.frame = 0;
      /* A layer sized before layout (or a fit never made) is drawn again
         here, on the next pan or zoom at the latest (1.2.4). */
      const { w, h } = this.box();
      if (nodesStale(this.nodeLayer, { width: w, height: h }, this.panel.win.devicePixelRatio || 1, this.canvas.nodes.size > 0, this.fit !== null)) this.drawNodes();
      else this.drawView();
    });
  }

  private drawView(): void {
    if (this.abort.signal.aborted) return;
    const { w, h, ratio } = this.size(this.viewLayer);
    const ctx = this.viewLayer.getContext('2d');
    if (!ctx || w === 0 || h === 0) return;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const fit = this.fit;
    if (!fit) return;
    const view = this.canvas.getViewportBBox();
    const rect = { x: view.minX * fit.scale + fit.offsetX, y: view.minY * fit.scale + fit.offsetY, width: (view.maxX - view.minX) * fit.scale, height: (view.maxY - view.minY) * fit.scale };
    const look = viewLook(rect, { width: w, height: h });
    if (look === 'none') return;
    const paint = viewPaint(this.line);
    if (look === 'wash') {
      ctx.globalAlpha = VIEW_WASH_ALPHA;
      ctx.fillStyle = paint.stroke;
      ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
      return;
    }
    ctx.globalAlpha = paint.alpha;
    ctx.strokeStyle = paint.stroke;
    ctx.lineWidth = paint.width;
    ctx.strokeRect(rect.x, rect.y, rect.width, rect.height);
  }

  /* Map coordinates back to canvas units. */
  private toCanvas(evt: PointerEvent): { x: number; y: number } | null {
    const fit = this.fit;
    if (!fit) return null;
    const rect = this.panel.getBoundingClientRect();
    return { x: (evt.clientX - rect.left - fit.offsetX) / fit.scale, y: (evt.clientY - rect.top - fit.offsetY) / fit.scale };
  }

  private onPress(evt: PointerEvent): void {
    if (evt.button !== 0 && evt.pointerType === 'mouse') return;
    evt.preventDefault();
    evt.stopPropagation();
    const pan = (e: PointerEvent): void => {
      const pos = this.toCanvas(e);
      if (pos) this.canvas.panTo(pos.x, pos.y);
    };
    pan(evt);
    const id = evt.pointerId;
    try {
      this.panel.setPointerCapture(id);
    } catch {
      /* no active pointer */
    }
    const controller = new AbortController();
    const opts = { signal: controller.signal };
    this.panel.addEventListener('pointermove', (e) => e.pointerId === id && pan(e), opts);
    const end = (): void => controller.abort();
    this.panel.addEventListener('pointerup', end, opts);
    this.panel.addEventListener('pointercancel', end, opts);
    this.abort.signal.addEventListener('abort', end, { once: true });
  }

  private onWheel(evt: WheelEvent): void {
    evt.preventDefault();
    evt.stopPropagation();
    if (evt.deltaY === 0) return;
    this.canvas.zoomBy(evt.deltaY < 0 ? WHEEL_STEP : -WHEEL_STEP);
  }
}
