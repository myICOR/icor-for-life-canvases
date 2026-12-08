/* Shapes and colours for text cards. When one text card is selected, the
 * canvas's floating toolbar gets more buttons: switch shape, fill colour,
 * text colour, each opening a flyout with every option visible. The
 * outline is the card's own colour, which the canvas's palette button
 * sets and core renders as the border.
 * The choice is written on the node's own data (`icorShape`, `icorStyle`;
 * see shapeModel.ts) through the node's unknown keys and saved by the
 * canvas, so undo, redo, copy and paste carry it. Rendering is an
 * attribute on the card's element plus CSS variables; the stylesheet
 * does the rest: the rectangle and the rounded rectangle as a CSS box
 * behind the content, every other shape as an SVG layer that is the
 * card's first child. Every card is applied
 * once when it is added and again after every `setData` (a load, an
 * undo, a paste), through an instance wrap on the node. */
import { Menu, Notice, debounce, setIcon, setTooltip } from 'obsidian';
import { densify } from './denseMenu';
import { BAR_COLLAPSED_CLASS } from './barFit';
import type { App } from 'obsidian';
import { Flyout, flyoutOption } from './flyout';
import { EdgeLabels } from './edgeLabels';
import { around, hasUnknownData, isEdge, isTextNode, nodeColor, onNodeMenu, selectionMenu } from './internals';
import type { Canvas, CanvasNode } from './internals';
import type { NodeAddHook } from './nodeHook';
import type { SelectionMenuHook } from './selectionMenu';
import { PALETTE, SHAPES, SHAPE_LABELS, colorLabel, colorValue, isHexColor, STROKE_STYLES, STROKE_WIDTHS, SVG_SHAPES, GEOMETRY, connectedTo, dashArray, dashPair, evenRows, fitSize, fitSizeByArea, fitToContent, labelFit, legacyStroke, prefersDarkText, readShape, shapeLabel, relativeLuminance, withShape, withoutLegacyStroke } from './shapeModel';
import type { RowCard } from './shapeModel';
import type { StrokeStyle } from './shapeModel';
import type { Shape, ShapeColor, ShapeStyle } from './shapeModel';

export const SHAPE_ATTR = 'data-icor-canvases-shape';
const FILL_VAR = '--icor-canvases-fill';
const TEXT_VAR = '--icor-canvases-text';
const STROKE_WIDTH_VAR = '--icor-canvases-stroke-width';
const STROKE_STYLE_VAR = '--icor-canvases-stroke-style';
const DASH_A_VAR = '--icor-canvases-dash-a';
const DASH_B_VAR = '--icor-canvases-dash-b';
const PALETTE_VAR = (n: string): string => `--canvas-color-${n}`;
const LAYER_CLASS = 'icor-canvases-shape-layer';
/* The bounding frame and its four corner handles on a shaped card: the
   rectangle core resizes from, made visible. Core's resize and connector
   hit zones are elements on its interaction layer, sized to the card's
   full rectangle and stacked above every card, so the frame only shows
   where they are and never takes a pointer itself. */
const FRAME_CLASS = 'icor-canvases-frame';
/* The "..." pill inside the inset box when the text does not fit. */
const OVERFLOW_CLASS = 'icor-canvases-overflow';
const OVERFLOWING_CLASS = 'icor-canvases-overflowing';
const MEASURE_MS = 100;
/* The fit pass that only tightens a card whose words fit (1.8.0). */
const SNUG_PASS = 2;
const CORNERS = ['topleft', 'topright', 'bottomright', 'bottomleft'] as const;
const BUTTON_CLASS = 'icor-canvases-shape-button';
/* A shaped card's own label, shown only when zoomed far out (1.2.8). */
const LABEL_CLASS = 'icor-canvases-shape-label';
const LABEL_TWO_CLASS = 'icor-canvases-shape-label-two';
const LABEL_NONE_CLASS = 'icor-canvases-shape-label-none';
const LABEL_SIDE_VAR = '--icor-canvases-label-side';

/* A card's words: its text, else the text in its data. */
function nodeText(node: CanvasNode): string {
  const own = (node as CanvasNode & { text?: unknown }).text;
  if (typeof own === 'string') return own;
  try {
    const data: unknown = node.getData();
    const text = typeof data === 'object' && data !== null ? (data as { text?: unknown }).text : undefined;
    return typeof text === 'string' ? text : '';
  } catch {
    return '';
  }
}
/* On the editor iframe's root element: the editor paints no background
   of its own over the shape's fill, and its text takes the card's colour.
   The root, not the body: core's style relay rebuilds the iframe body's
   class list from the main body on every mutation and drops a class it
   did not seed (1.13.7, onIframeLoad runs twice); it never touches the
   html element. */
const EDITOR_BODY_CLASS = 'icor-canvases-in-shape';
/* 1.8.0: on the editor's root too when the card has a shape, so the words
   keep the shape's type (size, weight, line height) while they are written. */
const EDITOR_SHAPED_CLASS = 'icor-canvases-in-shaped';
const EDITOR_TEXT_VAR = '--icor-canvases-editor-text';
const READONLY = 'This canvas is read-only.';

export interface ShapesHost {
  app: App;
  log(message: string): void;
  /* The "Turn this step into…" button for a step shape (1.2.0), from the
     canvas objects; null when the card is no step or nothing can be made. */
  stepButton?(node: CanvasNode): { label: string; open: (anchor: HTMLElement) => void } | null;
}

export class NodeShapes {
  private readonly restores = new Map<CanvasNode, () => void>();
  private restoreViewport: (() => void) | null = null;
  /* A line's label off a line too short for it (1.8.0). */
  private readonly labels: EdgeLabels;
  private zoomWatch: MutationObserver | null = null;
  /* Per shaped card: the observers that ask for a measure, and the
     debounced measure itself. Sizes change on a resize (ResizeObserver
     on the content box), content on a render or an edit
     (MutationObserver on the box, and on the editor document while
     editing); a shape change and the first render call it directly.
     Never per frame. */
  /* Cards whose first fit pass is waiting for its re-measure. */
  /* Cards whose fit waits for a re-measure, with the pass that ran. */
  private readonly pendingFit = new Map<CanvasNode, number>();
  private readonly watchers = new Map<CanvasNode, { resize: ResizeObserver; mutation: MutationObserver; editor: MutationObserver | null; measure: () => void }>();
  /* One 1 by 1 canvas that turns any CSS colour into its channels, for
     the contrast fallback; made on first use. */
  private probe: CanvasRenderingContext2D | null = null;
  private unhook: (() => void) | null = null;
  private unlisten: (() => void) | null = null;
  private unplace: (() => void) | null = null;
  private disposed = false;

  constructor(
    private readonly canvas: Canvas,
    private readonly nodes: NodeAddHook,
    private readonly selection: SelectionMenuHook | null,
    private readonly host: ShapesHost,
  ) {
    this.labels = new EdgeLabels(canvas);
  }

  attach(): void {
    /* Zoomed far out core draws no card's words; a shaped card keeps its
       label, read again when the view moves while zoomed out (1.2.8). */
    this.labels.attach();
    /* Core marks the view changed before it sets mod-zoomed-out on the
       wrapper, so the step into the zoomed-out view is caught here: the
       labels are sized for it the moment the class lands (1.8.0). */
    const wrapper = this.canvas.wrapperEl;
    let zoomedOut = wrapper.hasClass('mod-zoomed-out');
    this.zoomWatch = new (wrapper.win as typeof window).MutationObserver(() => {
      const now = wrapper.hasClass('mod-zoomed-out');
      if (now === zoomedOut) return;
      zoomedOut = now;
      this.refreshLabels();
    });
    this.zoomWatch.observe(wrapper, { attributes: true, attributeFilter: ['class'] });
    if (typeof this.canvas.markViewportChanged === 'function') {
      let zoom = this.canvas.zoom;
      const refresh = (): void => {
        this.refreshLabels();
        /* A line's label is screen-sized: its room changes with the zoom only. */
        if (this.canvas.zoom !== zoom) {
          zoom = this.canvas.zoom;
          this.labels.refresh();
        }
      };
      this.restoreViewport = around(this.canvas, 'markViewportChanged', (original) => {
        return function (this: Canvas) {
          original.call(this);
          refresh();
        };
      });
    }
    this.unhook = this.nodes.on((node) => this.watch(node));
    for (const node of this.canvas.nodes.values()) this.watch(node);
    this.unlisten = this.selection?.on((menuEl) => this.decorateMenu(menuEl)) ?? null;
    /* After every render too: a bar core filled without a rebuild we saw
       (zoomed far out, R3-24) still gets the card's actions; decorateMenu
       leaves a bar that has them alone (1.2.7). */
    this.unplace =
      this.selection?.onPlace(() => {
        const menuEl = selectionMenu(this.canvas)?.menuEl;
        if (menuEl && menuEl.childElementCount > 0 && !menuEl.querySelector(`.${BUTTON_CLASS}`)) this.decorateMenu(menuEl);
      }) ?? null;
  }

  /* The card's context menu, for the keyboard: a Shape item that opens a
     menu of the shapes with the current one ticked. Registered by the
     plugin once; routed here for the canvas that owns the node. */
  static addMenuItems(menu: Menu, node: CanvasNode, shapes: NodeShapes): void {
    if (!isTextNode(node) || !hasUnknownData(node)) return;
    if (readShape(node.unknownData).shape !== 'card') {
      menu.addItem((item) =>
        item
          .setSection('canvas')
          .setTitle('Fit shape to text')
          .setIcon('scaling')
          .onClick(() => shapes.fitToText(node)),
      );
    }
    menu.addItem((item) =>
      item
        .setSection('canvas')
        .setTitle('Shape')
        .setIcon('shapes')
        .onClick((evt) => {
          const current = readShape(node.unknownData).shape;
          const sub = new Menu();
          densify(sub);
          for (const shape of SHAPES) {
            sub.addItem((i) =>
              i
                .setTitle(SHAPE_LABELS[shape])
                .setChecked(shape === current)
                .onClick(() => shapes.set(node, { shape })),
            );
          }
          if (evt instanceof MouseEvent) sub.showAtMouseEvent(evt);
          else sub.showAtPosition({ x: node.nodeEl.getBoundingClientRect().left, y: node.nodeEl.getBoundingClientRect().top });
        }),
    );
  }

  owns(node: CanvasNode): boolean {
    return this.canvas.nodes.get(node.id) === node;
  }

  /* The one write path: a new unknown-data object, the card re-applied,
     the canvas saved (which also puts the change into its history). */
  set(node: CanvasNode, patch: Partial<ShapeStyle>): void {
    if (this.canvas.readonly) {
      new Notice(READONLY);
      return;
    }
    if (!hasUnknownData(node)) return;
    node.unknownData = withShape(node.unknownData, patch);
    this.apply(node);
    this.canvas.requestSave();
    this.host.log(`shape set on ${node.id}: ${JSON.stringify(patch)}`);
  }

  dispose(): void {
    this.disposed = true;
    this.labels.dispose();
    this.zoomWatch?.disconnect();
    this.zoomWatch = null;
    this.restoreViewport?.();
    this.restoreViewport = null;
    this.unhook?.();
    this.unlisten?.();
    this.unplace?.();
    this.unplace = null;
    this.pendingFit.clear();
    for (const node of [...this.watchers.keys()]) this.unwatchOverflow(node);
    for (const [node, restore] of this.restores) {
      restore();
      this.clear(node);
    }
    this.restores.clear();
  }

  private watch(node: CanvasNode): void {
    if (this.disposed || this.restores.has(node) || !isTextNode(node) || !hasUnknownData(node)) return;
    /* Cards that left the canvas release their wrap. */
    for (const [watched, restore] of this.restores) {
      if (!this.canvas.nodes.has(watched.id)) {
        restore();
        this.restores.delete(watched);
      }
    }
    this.migrate(node);
    const apply = (): void => this.apply(node);
    /* An undo on a 0.2.0 file replays the parsed entry, which still
       carries the old outline key; the migration runs after every
       setData so the outline stays. */
    const migrate = (): void => this.migrate(node);
    const restoreSetData = around(node, 'setData', (original) => {
      return function (this: CanvasNode, data) {
        original.call(this, data);
        migrate();
        apply();
      };
    });
    /* The editor is an iframe with its own document (1.13.7): it is
       marked when editing starts, on the frame after the mount. */
    const markEditor = (): void => this.markEditor(node);
    const restoreEditing =
      typeof node.startEditing === 'function'
        ? around(node, 'startEditing', (original) => {
            return function (this: CanvasNode) {
              original?.call(this);
              markEditor();
            };
          })
        : null;
    /* A new text: the low-zoom label follows (1.2.8). */
    const label = (): void => this.updateLabel(node);
    const restoreSetText =
      typeof (node as CanvasNode & { setText?: unknown }).setText === 'function'
        ? around(node as CanvasNode & { setText: (t: string) => void }, 'setText', (original) => {
            return function (this: CanvasNode, text: string) {
              original.call(this, text);
              label();
            };
          })
        : null;
    this.restores.set(node, () => {
      restoreSetText?.();
      restoreEditing?.();
      restoreSetData();
    });
    this.apply(node);
  }

  /* The editor's document: a class on its body and the card's text
     colour as a variable, read from the card's container. Retried over a
     few frames while the iframe mounts; nothing per frame after that. */
  private markEditor(node: CanvasNode, attempt = 0): void {
    if (this.disposed) return;
    const iframe = node.nodeEl.querySelector<HTMLIFrameElement>('iframe.embed-iframe');
    const root = iframe?.contentDocument?.documentElement;
    if (!root) {
      if (attempt < 30) node.nodeEl.win.requestAnimationFrame(() => this.markEditor(node, attempt + 1));
      return;
    }
    const style = readShape(node.unknownData);
    const styled = style.shape !== 'card' || style.fill !== '' || style.text !== '';
    root.toggleClass(EDITOR_BODY_CLASS, styled);
    root.toggleClass(EDITOR_SHAPED_CLASS, style.shape !== 'card');
    const watcher = this.watchers.get(node);
    if (watcher && root.ownerDocument.body) {
      watcher.editor?.disconnect();
      const editor = new (root.win as typeof window).MutationObserver(() => watcher.measure());
      editor.observe(root.ownerDocument.body, { childList: true, subtree: true, characterData: true });
      watcher.editor = editor;
      watcher.measure();
    }
    if (!styled) return;
    const container = node.nodeEl.querySelector<HTMLElement>('.canvas-node-container');
    const color = container ? node.nodeEl.win.getComputedStyle(container).color : '';
    if (color) root.setCssProps({ [EDITOR_TEXT_VAR]: color });
  }

  /* A 0.2.0 outline colour becomes the card's own colour (when the card
     has none) and leaves the data; the next save writes the result. */
  private migrate(node: CanvasNode): void {
    const stroke = legacyStroke(node.unknownData);
    if (stroke === null) return;
    if (stroke && nodeColor(node) === '' && typeof node.setColor === 'function') node.setColor(stroke);
    node.unknownData = withoutLegacyStroke(node.unknownData);
    this.host.log(`shape: outline colour migrated on ${node.id}`);
  }

  /* DOM writes only where the value differs from what is on the element. */
  private apply(node: CanvasNode): void {
    if (this.disposed) return;
    const el = node.nodeEl;
    const style = readShape(node.unknownData);
    const shape = style.shape === 'card' ? null : style.shape;
    if (el.getAttribute(SHAPE_ATTR) !== shape) {
      if (shape) el.setAttribute(SHAPE_ATTR, shape);
      else el.removeAttribute(SHAPE_ATTR);
    }
    this.setVar(el, FILL_VAR, colorValue(style.fill));
    this.setVar(el, TEXT_VAR, colorValue(style.text));
    /* Outline thickness and dash as numbers; the stylesheet applies the
       zoom multiplier to both families (the box shapes' border, the
       drawn shapes' stroke) the way core scales its labels. */
    this.setVar(el, STROKE_WIDTH_VAR, shape ? String(style.strokeWidth) : '');
    this.setVar(el, STROKE_STYLE_VAR, shape && style.strokeStyle !== 'solid' ? style.strokeStyle : '');
    const [dashA, dashB] = dashPair(style.strokeWidth, style.strokeStyle);
    this.setVar(el, DASH_A_VAR, shape ? String(dashA) : '');
    this.setVar(el, DASH_B_VAR, shape ? String(dashB) : '');
    /* The colour rules apply only to cards that carry a colour, so every
       other card keeps the canvas's own look. */
    el.toggleClass('icor-canvases-filled', style.fill !== '');
    el.toggleClass('icor-canvases-texted', style.text !== '');
    /* No text colour on a filled card: light or dark text from the
       fill's luminance, decided here once per apply, never per frame. */
    const contrast = style.text === '' && style.fill !== '' && style.fill !== 'transparent' ? this.contrastFor(style.fill) : null;
    el.toggleClass('icor-canvases-contrast-dark', contrast === 'dark');
    el.toggleClass('icor-canvases-contrast-light', contrast === 'light');
    /* A card being edited while its style changes: the editor follows. */
    if (el.hasClass('is-editing')) this.markEditor(node);
    if (shape) this.watchOverflow(node);
    else this.unwatchOverflow(node);
    this.updateLabel(node);
    let frame = el.querySelector<HTMLElement>(`:scope > .${FRAME_CLASS}`);
    if (shape && !frame) {
      frame = el.createDiv({ cls: FRAME_CLASS, attr: { 'aria-hidden': 'true' } });
      for (const corner of CORNERS) frame.createDiv({ cls: 'icor-canvases-frame-handle', attr: { 'data-corner': corner } });
    } else if (!shape && frame) {
      frame.detach();
    }
    /* The geometry layer, first child of the card so it paints behind
       the container; rebuilt only when the shape changes. */
    const drawn = shape !== null && (SVG_SHAPES as readonly string[]).includes(shape);
    let layer = el.querySelector<SVGSVGElement>(`:scope > .${LAYER_CLASS}`);
    if (drawn) {
      if (layer && layer.getAttribute('data-shape') !== shape) {
        layer.detach();
        layer = null;
      }
      if (!layer) {
        layer = shapeSvg(shape, LAYER_CLASS);
        el.prepend(layer);
      }
    } else {
      layer?.detach();
    }
  }

  /* The content box of a card: the inset area core's content element
     fills. */
  private contentBox(node: CanvasNode): HTMLElement | null {
    return node.nodeEl.querySelector<HTMLElement>(':scope > .canvas-node-container > .canvas-node-content');
  }

  private watchOverflow(node: CanvasNode): void {
    if (this.watchers.has(node)) {
      this.watchers.get(node)?.measure();
      return;
    }
    const box = this.contentBox(node);
    if (!box) return;
    const measure = debounce(() => this.measureOverflow(node), MEASURE_MS, true);
    /* From the box's own window, so a pop-out delivers to its own frame. */
    const realm = box.win as typeof window;
    const resize = new realm.ResizeObserver(() => measure());
    resize.observe(box);
    const mutation = new realm.MutationObserver(() => measure());
    mutation.observe(box, { childList: true, subtree: true, characterData: true });
    this.watchers.set(node, { resize, mutation, editor: null, measure });
    measure();
  }

  private unwatchOverflow(node: CanvasNode): void {
    const w = this.watchers.get(node);
    if (!w) return;
    w.resize.disconnect();
    w.mutation.disconnect();
    w.editor?.disconnect();
    this.watchers.delete(node);
    node.nodeEl.removeClass(OVERFLOWING_CLASS);
    node.nodeEl.querySelector(`.${OVERFLOW_CLASS}`)?.detach();
  }

  /* The content's scroll size in canvas units, from the editor document
     while editing and from the content box otherwise. */
  private contentSize(node: CanvasNode): { width: number; height: number; textWidth: number; clientWidth: number; clientHeight: number } | null {
    const box = this.contentBox(node);
    if (!box) return null;
    const iframe = box.querySelector<HTMLIFrameElement>('iframe.embed-iframe');
    const doc = node.nodeEl.hasClass('is-editing') ? iframe?.contentDocument : null;
    if (doc?.documentElement && iframe) {
      /* The editor scrolls inside its own scroller, so the document never
         overflows; the content's own height is the measure. */
      const content = doc.querySelector<HTMLElement>('.cm-content') ?? doc.documentElement;
      return { width: content.scrollWidth, height: content.scrollHeight, textWidth: iframe.clientWidth, clientWidth: iframe.clientWidth, clientHeight: iframe.clientHeight };
    }
    /* Reading view: the preview scrolls inside the box too; its sizer is
       the rendered height. 1.8.0: the words are centred in the box, so a
       block taller than the box spills over its top as well as its bottom
       and neither scroll size sees it (a third line of "Numbers
       complete?" was cut and no "..." showed); the drawn extent of the
       sizer's blocks, in canvas units, is measured too. */
    const sizer = box.querySelector<HTMLElement>('.markdown-preview-sizer');
    let drawn = 0;
    let lineWidth = 0;
    const boxRect = box.getBoundingClientRect();
    const scale = box.clientHeight > 0 ? boxRect.height / box.clientHeight : 1;
    if (sizer && scale > 0) {
      let top = Infinity;
      let bottom = -Infinity;
      let left = Infinity;
      let right = -Infinity;
      const range = box.doc.createRange();
      for (const child of Array.from(sizer.children)) {
        if (child.classList.contains('markdown-preview-pusher')) continue;
        const r = child.getBoundingClientRect();
        if (r.height === 0) continue;
        top = Math.min(top, r.top);
        bottom = Math.max(bottom, r.bottom);
        /* The drawn lines' own width, for the snug fit (1.8.0): the text
           itself, never a block's full-width box. */
        const walker = box.doc.createTreeWalker(child, NodeFilter.SHOW_TEXT);
        for (let text = walker.nextNode(); text; text = walker.nextNode()) {
          range.selectNodeContents(text);
          for (const line of Array.from(range.getClientRects())) {
            if (line.width === 0) continue;
            left = Math.min(left, line.left);
            right = Math.max(right, line.right);
          }
        }
      }
      if (bottom > top) drawn = (bottom - top) / scale;
      if (right > left) lineWidth = (right - left) / scale;
    }
    /* The sizer carries core's own min-height, measured once when it
       rendered and stale after the type changes, so the drawn extent wins
       when there is one. */
    const height = drawn > 0 ? Math.ceil(drawn) : Math.max(box.scrollHeight, sizer?.scrollHeight ?? 0);
    const width = Math.max(box.scrollWidth, sizer?.scrollWidth ?? 0);
    const textWidth = lineWidth > 0 ? Math.min(Math.ceil(lineWidth) + 1, width) : width;
    return { width, height, textWidth, clientWidth: box.clientWidth, clientHeight: box.clientHeight };
  }

  private measureOverflow(node: CanvasNode): void {
    if (this.disposed) return;
    const watcher = this.watchers.get(node);
    if (!watcher) return;
    /* Core destroys the editor iframe on the return to preview; the
       observer on its document goes with it. */
    if (watcher.editor && !node.nodeEl.hasClass('is-editing')) {
      watcher.editor.disconnect();
      watcher.editor = null;
    }
    const size = this.contentSize(node);
    const box = this.contentBox(node);
    if (!size || !box) return;
    const overflowing = size.height > size.clientHeight + 1 || size.width > size.clientWidth + 1;
    /* A fit that grew the card looks again once it has re-rendered: still
       too small, it grows once more; fitting now, it tightens (1.8.0). */
    const pass = this.pendingFit.get(node);
    if (pass !== undefined) {
      this.pendingFit.delete(node);
      if (overflowing && pass === 0) {
        this.fitAll([node], 1);
        return;
      }
      if (!overflowing) {
        this.fitAll([node], SNUG_PASS);
        return;
      }
    }
    const el = node.nodeEl;
    if (el.hasClass(OVERFLOWING_CLASS) === overflowing) return;
    el.toggleClass(OVERFLOWING_CLASS, overflowing);
    let pill = box.querySelector<HTMLElement>(`:scope > .${OVERFLOW_CLASS}`);
    if (overflowing && !pill) {
      pill = box.createDiv({ cls: OVERFLOW_CLASS, text: '…', attr: { 'aria-hidden': 'true' } });
      setTooltip(pill, 'The text does not fit; use Fit shape to text');
    } else if (!overflowing) {
      pill?.detach();
    }
  }

  /* Resizes the card around its centre until the text fits, through
     core's own resize path so undo restores the size. 1.8.0: the other
     shapes of the same kind on its row (the steps of a process, its start
     and its end) take the same size, so a row reads as one rhythm; sizes
     land on the canvas grid, or on 8 px without one. */
  fitToText(node: CanvasNode): void {
    this.fitAll([node]);
  }

  /* Several shaped cards at once (the command on a selection). */
  fitAll(nodes: readonly CanvasNode[], pass = 0): void {
    if (this.canvas.readonly) {
      new Notice(READONLY);
      return;
    }
    const grid = this.canvas.options?.snapToGrid && typeof this.canvas.gridSpacing === 'number' ? this.canvas.gridSpacing : 0;
    const fitted = new Map<string, { width: number; height: number }>();
    const growing = new Set<string>();
    for (const node of nodes) {
      const style = readShape(node.unknownData);
      if (style.shape === 'card' || typeof node.moveAndResize !== 'function') continue;
      const size = this.contentSize(node);
      if (!size) continue;
      const overflowing = size.height > size.clientHeight + 1 || size.width > size.clientWidth + 1;
      const input = { shape: style.shape, width: node.width, height: node.height, contentWidth: size.width, contentHeight: size.height, grid };
      if (overflowing && pass < SNUG_PASS) {
        /* Too small: grow first (by the area, then by the line), tighten after the re-measure. */
        fitted.set(node.id, pass === 0 ? fitSizeByArea(input) : fitSize(input));
        growing.add(node.id);
      } else {
        /* The words fit: exactly as big as they need, the line breaks kept. */
        fitted.set(node.id, fitToContent({ shape: style.shape, contentWidth: size.textWidth, contentHeight: size.height, grid }));
      }
    }
    if (fitted.size === 0) return;
    const cards: RowCard[] = [];
    const byId = new Map<string, CanvasNode>();
    for (const node of this.canvas.nodes.values()) {
      if (!isTextNode(node) || !hasUnknownData(node)) continue;
      const shape = readShape(node.unknownData).shape;
      if (shape === 'card') continue;
      cards.push({ id: node.id, shape, x: node.x, y: node.y, width: node.width, height: node.height });
      byId.set(node.id, node);
    }
    /* Every other card blocks a growth too, shaped or not. */
    const others: RowCard[] = [];
    for (const node of this.canvas.nodes.values()) {
      if (!byId.has(node.id)) others.push({ id: node.id, shape: 'card', x: node.x, y: node.y, width: node.width, height: node.height });
    }
    const lines: { from: string; to: string }[] = [];
    for (const edge of this.canvas.edges.values()) {
      const from = edge.from?.node?.id;
      const to = edge.to?.node?.id;
      if (from && to) lines.push({ from, to });
    }
    const changes = evenRows([...cards, ...others], fitted, connectedTo(fitted.keys(), lines));
    if (changes.size === 0) {
      if (pass === 0) new Notice('The shape already fits its text.');
      return;
    }
    for (const [id, fit] of changes) {
      const node = byId.get(id);
      if (!node || typeof node.moveAndResize !== 'function') continue;
      if (growing.has(id)) this.pendingFit.set(node, pass);
      node.moveAndResize({ x: Math.round(node.x - (fit.width - node.width) / 2), y: Math.round(node.y - (fit.height - node.height) / 2), width: fit.width, height: fit.height });
      this.host.log(`fit to text: ${node.id} to ${fit.width}x${fit.height}`);
      this.watchers.get(node)?.measure();
    }
    this.canvas.requestSave();
  }

  /* Every shaped card in the selection, for the command. */
  selectedShapedAll(): CanvasNode[] {
    const out: CanvasNode[] = [];
    for (const item of this.canvas.selection) {
      if (!isEdge(item) && isTextNode(item) && hasUnknownData(item) && readShape(item.unknownData).shape !== 'card') out.push(item);
    }
    return out;
  }

  /* 'dark' or 'light' text for a fill, or null when the colour cannot be
     read. A palette value resolves through the canvas's own variable on
     the wrapper. */
  private contrastFor(fill: string): 'dark' | 'light' | null {
    const wrapper = this.canvas.wrapperEl;
    const value = PALETTE.includes(fill) ? wrapper.win.getComputedStyle(wrapper).getPropertyValue(PALETTE_VAR(fill)).trim() : fill;
    if (!value) return null;
    const ctx = this.probeContext();
    if (!ctx) return null;
    ctx.fillStyle = '#000000';
    ctx.fillStyle = value;
    if (ctx.fillStyle === '#000000' && !/^#0{6}$|^black$|^rgba?\(0,\s*0,\s*0/i.test(value)) return null;
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
    return prefersDarkText(relativeLuminance(r ?? 0, g ?? 0, b ?? 0)) ? 'dark' : 'light';
  }

  private probeContext(): CanvasRenderingContext2D | null {
    if (this.probe) return this.probe;
    const probe = createEl('canvas');
    probe.width = 1;
    probe.height = 1;
    this.probe = probe.getContext('2d', { willReadFrequently: true });
    return this.probe;
  }

  private setVar(el: HTMLElement, name: string, value: string): void {
    if (el.style.getPropertyValue(name) === value) return;
    if (value) el.setCssProps({ [name]: value });
    else el.style.removeProperty(name);
  }

  private clear(node: CanvasNode): void {
    const el = node.nodeEl;
    el.removeAttribute(SHAPE_ATTR);
    el.removeClass('icor-canvases-filled', 'icor-canvases-texted', 'icor-canvases-contrast-dark', 'icor-canvases-contrast-light');
    el.style.removeProperty(FILL_VAR);
    el.style.removeProperty(TEXT_VAR);
    /* A live editor loses its mark with the plugin. */
    const root = el.querySelector<HTMLIFrameElement>('iframe.embed-iframe')?.contentDocument?.documentElement;
    root?.removeClass(EDITOR_BODY_CLASS, EDITOR_SHAPED_CLASS);
    root?.style.removeProperty(EDITOR_TEXT_VAR);
    el.querySelector(`:scope > .${LAYER_CLASS}`)?.detach();
    el.querySelector(`:scope > .${LABEL_CLASS}`)?.detach();
  }

  /* The label a shaped card shows when core draws no words (zoomed far
     out): its first line, one line, cut with an ellipsis by the
     stylesheet. A plain card has none. Written only when it changed. */
  private updateLabel(node: CanvasNode): void {
    if (this.disposed) return;
    const el = node.nodeEl;
    const shaped = hasUnknownData(node) && readShape(node.unknownData).shape !== 'card';
    let label = el.querySelector<HTMLElement>(`:scope > .${LABEL_CLASS}`);
    if (!shaped) {
      label?.detach();
      return;
    }
    const text = shapeLabel(nodeText(node));
    if (!label) label = el.createDiv({ cls: LABEL_CLASS, attr: { 'aria-hidden': 'true' } });
    if (label.textContent !== text) label.setText(text);
    /* 1.8.0: two lines where the card is tall enough on screen for them,
       one with an ellipsis where it is not, none where not even three
       characters or one line would fit, so the words never run over the
       outline (shapeModel's labelFit). */
    const scale = Math.pow(2, this.canvas.zoom);
    const fit = labelFit(readShape(node.unknownData).shape, text, { width: node.width * scale, height: node.height * scale });
    label.toggleClass(LABEL_TWO_CLASS, fit.lines === 2);
    label.toggleClass(LABEL_NONE_CLASS, fit.lines === 0);
    /* The room at each side, in the card's own units (the label lives in
       the zoomed canvas). */
    const side = `${Math.round((fit.side / scale) * 10) / 10}px`;
    if (label.style.getPropertyValue(LABEL_SIDE_VAR) !== side) label.setCssProps({ [LABEL_SIDE_VAR]: side });
  }

  private refreshLabels(): void {
    if (this.disposed || !this.canvas.wrapperEl.hasClass('mod-zoomed-out')) return;
    for (const node of this.restores.keys()) this.updateLabel(node);
  }

  /* The selection toolbar was rebuilt: with exactly one text card
     selected, three buttons join it. Idempotent: a rebuild empties the
     toolbar first, and a button already there is left alone. */
  private decorateMenu(menuEl: HTMLElement): void {
    if (this.disposed || this.canvas.readonly) return;
    const selected = [...this.canvas.selection];
    if (selected.length !== 1) return;
    const node = selected[0];
    if (!node || isEdge(node) || !isTextNode(node) || !hasUnknownData(node)) return;
    if (menuEl.querySelector(`.${BUTTON_CLASS}`)) return;
    /* A fresh bar starts unfolded; src/canvas/barFit.ts folds it when it
       does not fit (1.2.6). */
    menuEl.removeClass(BAR_COLLAPSED_CLASS);
    const extras: { icon: string; label: string; run: (anchor: HTMLElement) => void }[] = [];
    /* A less-used action: in the bar, and in its "⋯" menu when the bar folds. */
    const extra = (icon: string, label: string, run: (anchor: HTMLElement) => void): void => {
      this.menuButton(menuEl, icon, label, run).addClass('icor-canvases-bar-extra');
      extras.push({ icon, label, run });
    };
    const style = readShape(node.unknownData);
    extra('shapes', 'Switch shape', (anchor) => this.openShapes(anchor, node));
    if (style.shape !== 'card') {
      /* A shaped card: core's palette button (found by its icon) gives
         way to an Outline flyout that writes the same key, node.color,
         beside a Fill flyout; both show their state as a swatch. */
      /* Found by the icon setIcon puts first in the button; no :has(),
         which an older Android WebView throws on. */
      Array.from(menuEl.querySelectorAll<HTMLElement>('button.clickable-icon'))
        .find((b) => b.firstElementChild?.classList.contains('lucide-palette'))
        ?.addClass('icor-canvases-hidden');
      const outline = this.menuButton(menuEl, null, 'Outline colour', (anchor) => this.openOutline(anchor, node));
      this.swatch(outline, 'icor-canvases-state-ring', nodeColor(node));
      const fill = this.menuButton(menuEl, null, 'Fill colour', (anchor) => this.openColor(anchor, node, 'fill'));
      this.swatch(fill, 'icor-canvases-state-disc', style.fill);
      extra('pen-line', 'Outline style', (anchor) => this.openOutlineStyle(anchor, node));
      extra('scaling', 'Fit shape to text', () => this.fitToText(node));
    } else {
      this.menuButton(menuEl, 'paint-bucket', 'Fill colour', (anchor) => this.openColor(anchor, node, 'fill'));
    }
    extra('type', 'Text colour', (anchor) => this.openColor(anchor, node, 'text'));
    /* A step: what it can become, for the mouse (1.2.0). */
    const step = this.host.stepButton?.(node) ?? null;
    if (step) this.menuButton(menuEl, 'replace', step.label, (anchor) => step.open(anchor));
    /* The "⋯" at the end, shown only while the bar is folded. */
    const more = this.menuButton(menuEl, 'more-horizontal', 'More', (anchor) => {
      const menu = new Menu();
      densify(menu);
      for (const e of extras) menu.addItem((item) => item.setTitle(e.label).setIcon(e.icon).onClick(() => e.run(anchor)));
      const r = anchor.getBoundingClientRect();
      menu.showAtPosition({ x: r.left, y: r.bottom + 4 }, anchor.doc);
    });
    more.addClass('icor-canvases-bar-more');
  }

  /* The state swatch on a toolbar button: the colour through the canvas's
     own --canvas-color, a palette class for a palette value, the value
     itself for a hex, and a "none" mark for the card's own. */
  private swatch(button: HTMLElement, cls: string, color: string): void {
    const span = button.createSpan({ cls: ['icor-canvases-state-swatch', cls] });
    if (PALETTE.includes(color)) span.addClass(`mod-canvas-color-${color}`);
    else if (isHexColor(color)) span.setCssProps({ '--canvas-color': color });
    else span.addClass(color === 'transparent' ? 'icor-canvases-state-none' : 'icor-canvases-state-default');
  }

  private menuButton(menuEl: HTMLElement, icon: string | null, label: string, onClick: (anchor: HTMLElement) => void): HTMLElement {
    /* The canvas's own toolbar buttons are `button.clickable-icon`. */
    const button = menuEl.createEl('button', { cls: ['clickable-icon', BUTTON_CLASS], attr: { 'aria-label': label } });
    if (icon) setIcon(button, icon);
    setTooltip(button, label, { placement: 'top' });
    button.addEventListener('click', (evt) => {
      evt.preventDefault();
      evt.stopPropagation();
      /* One popover at a time: the canvas's own colour submenu, if open,
         closes when ours opens, through its own button so core's state
         follows (ours closes on any outside press already). */
      for (const active of menuEl.querySelectorAll<HTMLElement>(`.clickable-icon.is-active:not(.${BUTTON_CLASS})`)) active.click();
      onClick(button);
    });
    return button;
  }

  /* The outline is the card's own colour, core's key; the same write core's
     palette makes (setColor takes a palette value or a hex), so the
     outline stays theme-driven and core-compatible. */
  private openOutline(anchor: HTMLElement, node: CanvasNode): void {
    const current = nodeColor(node);
    const pick = (color: string): void => {
      if (this.canvas.readonly || typeof node.setColor !== 'function') return;
      node.setColor(color);
      this.canvas.requestSave();
      this.apply(node);
      this.selection?.refresh();
    };
    Flyout.open({
      anchor,
      placement: 'below',
      build: (panel, close) => {
        for (const color of ['', ...PALETTE]) {
          const cls = ['canvas-color-picker-item', 'icor-canvases-swatch'];
          if (color === '') cls.push('icor-canvases-swatch-card');
          else cls.push(`mod-canvas-color-${color}`);
          flyoutOption(panel, cls, `Outline: ${colorLabel(color)}`, color === current, () => {
            pick(color);
            close();
          });
        }
        const custom = panel.createDiv({ cls: ['canvas-color-picker-item', 'canvas-color-picker-custom', 'icor-canvases-swatch', 'icor-canvases-swatch-custom'] });
        const input = custom.createEl('input', { type: 'color', attr: { 'aria-label': 'Custom colour' } });
        if (isHexColor(current)) {
          input.value = current;
          custom.addClass('is-active');
          custom.setCssProps({ '--canvas-color': current });
        }
        setTooltip(custom, 'Custom colour', { placement: 'top' });
        input.addEventListener('input', () => {
          custom.setCssProps({ '--canvas-color': input.value });
          pick(input.value);
        });
        input.addEventListener('change', () => {
          pick(input.value);
          close();
        });
      },
    });
  }

  /* Thickness and dash, one flyout of two rows of line previews. */
  private openOutlineStyle(anchor: HTMLElement, node: CanvasNode): void {
    const current = readShape(node.unknownData);
    Flyout.open({
      anchor,
      placement: 'below',
      build: (panel, close) => {
        panel.addClass('icor-canvases-flyout-rows');
        const widths = panel.createDiv({ cls: 'icor-canvases-flyout-line' });
        for (const width of STROKE_WIDTHS) {
          const option = flyoutOption(widths, ['icor-canvases-line-option'], `Thickness: ${width}`, width === current.strokeWidth, () => {
            this.set(node, { strokeWidth: width });
            close();
          });
          option.createSvg('svg', { cls: 'icor-canvases-line-preview', attr: { viewBox: '0 0 32 16' } }, (svg) => {
            svg.createSvg('line', { attr: { x1: '3', y1: '8', x2: '29', y2: '8', 'stroke-width': String(width) } });
          });
        }
        const styles = panel.createDiv({ cls: 'icor-canvases-flyout-line' });
        const labels: Record<StrokeStyle, string> = { solid: 'Solid', dashed: 'Dashed', dotted: 'Dotted' };
        for (const strokeStyle of STROKE_STYLES) {
          const option = flyoutOption(styles, ['icor-canvases-line-option'], labels[strokeStyle], strokeStyle === current.strokeStyle, () => {
            this.set(node, { strokeStyle });
            close();
          });
          option.createSvg('svg', { cls: 'icor-canvases-line-preview', attr: { viewBox: '0 0 32 16' } }, (svg) => {
            svg.createSvg('line', { attr: { x1: '3', y1: '8', x2: '29', y2: '8', 'stroke-width': '2', 'stroke-dasharray': dashArray(2, strokeStyle) } });
          });
        }
      },
    });
  }

  private openShapes(anchor: HTMLElement, node: CanvasNode): void {
    const current = readShape(node.unknownData).shape;
    Flyout.open({
      anchor,
      placement: 'below',
      columns: 5,
      build: (panel, close) => {
        for (const shape of SHAPES) {
          const option = flyoutOption(panel, ['icor-canvases-shape-option'], SHAPE_LABELS[shape], shape === current, () => {
            this.set(node, { shape });
            close();
          });
          this.preview(option, shape);
        }
      },
    });
  }

  /* A small card in the shape itself: the same geometry as the real one,
     or a box for the card, the rectangle and the rounded rectangle. */
  private preview(option: HTMLElement, shape: Shape): void {
    const preview = option.createDiv({ cls: 'icor-canvases-shape-preview' });
    if (shape !== 'card') preview.setAttribute(SHAPE_ATTR, shape);
    if ((SVG_SHAPES as readonly string[]).includes(shape)) preview.appendChild(shapeSvg(shape, 'icor-canvases-shape-preview-svg'));
    else preview.createDiv({ cls: 'icor-canvases-shape-preview-box' });
  }

  private openColor(anchor: HTMLElement, node: CanvasNode, which: 'fill' | 'text'): void {
    const current = readShape(node.unknownData)[which];
    const pick = (color: ShapeColor): void => {
      this.set(node, { [which]: color });
      /* The state swatch on the button follows. */
      if (which === 'fill') this.selection?.refresh();
    };
    const label = which === 'fill' ? 'Fill' : 'Text';
    Flyout.open({
      anchor,
      placement: 'below',
      build: (panel, close) => {
        const choices: ShapeColor[] = which === 'fill' ? ['', ...PALETTE, 'transparent'] : ['', ...PALETTE];
        for (const color of choices) {
          const cls = ['canvas-color-picker-item', 'icor-canvases-swatch'];
          if (color === '') cls.push('icor-canvases-swatch-card');
          else if (color === 'transparent') cls.push('icor-canvases-swatch-none');
          else cls.push(`mod-canvas-color-${color}`);
          flyoutOption(panel, cls, `${label}: ${colorLabel(color)}`, color === current, () => {
            pick(color);
            close();
          });
        }
        /* A custom colour, the way the canvas's own picker offers one. */
        const custom = panel.createDiv({ cls: ['canvas-color-picker-item', 'canvas-color-picker-custom', 'icor-canvases-swatch', 'icor-canvases-swatch-custom'] });
        const input = custom.createEl('input', { type: 'color', attr: { 'aria-label': 'Custom colour' } });
        if (isHexColor(current)) {
          input.value = current;
          custom.addClass('is-active');
          custom.setCssProps({ '--canvas-color': current });
        }
        setTooltip(custom, 'Custom colour', { placement: 'top' });
        input.addEventListener('input', () => {
          custom.setCssProps({ '--canvas-color': input.value });
          pick(input.value);
        });
        input.addEventListener('change', () => {
          pick(input.value);
          close();
        });
      },
    });
  }
}

/* One SVG for a shape: a 0 to 100 box stretched to its host, the geometry
   carrying fill and a non-scaling stroke through the stylesheet. */
function shapeSvg(shape: Shape, cls: string): SVGSVGElement {
  const svg = createSvg('svg', { cls, attr: { viewBox: '0 0 100 100', preserveAspectRatio: 'none', 'aria-hidden': 'true', 'data-shape': shape } });
  const geometry = GEOMETRY[shape];
  if (!geometry || geometry.kind === 'ellipse') svg.createSvg('ellipse', { attr: { cx: '50', cy: '50', rx: '50', ry: '50' } });
  else if (geometry.kind === 'polygon') svg.createSvg('polygon', { attr: { points: geometry.points } });
  else svg.createSvg('path', { attr: { d: geometry.d } });
  return svg;
}

/* The plugin registers the private node-menu event once and routes it to
   the shapes of the canvas that owns the node. */
export function registerNodeMenu(app: App, shapesFor: (node: CanvasNode) => NodeShapes | null, more?: (menu: Menu, node: CanvasNode) => void): ReturnType<typeof onNodeMenu> {
  return onNodeMenu(app, (menu, node) => {
    const shapes = shapesFor(node);
    if (shapes) NodeShapes.addMenuItems(menu, node, shapes);
    /* A step of a process map: turn it into a task, a routine, a habit. */
    more?.(menu, node);
  });
}
