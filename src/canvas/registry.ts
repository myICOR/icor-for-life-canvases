/* Every open canvas, wired once. A sweep runs at layout-ready and on every
 * layout or active-leaf change and binds the canvas views it has not seen;
 * a binding lives as long as its view (the view's own `register` tears it
 * down) or until the plugin unloads. Each feature is bound only when the
 * private members it needs are present (src/canvas/internals.ts), so a
 * missing one costs that feature and nothing else. */
import { Platform } from 'obsidian';
import type { App } from 'obsidian';
import { InkLayer, INK_MEMBERS } from './ink';
import { ColumnLayout } from './layout';
import { Minimap } from './minimap';
import { asCanvasView, requireCanvas } from './internals';
import type { Canvas, CanvasNode, CanvasView } from './internals';
import { InkMirror } from './inkMirror';
import { NestedCanvases } from './nested';
import { CanvasObjects } from './objects';
import { NodeAddHook } from './nodeHook';
import { NodeToolbars } from './nodeToolbar';
import { wireModifierOpen } from './openInSidebar';
import { SelectionMenuHook } from './selectionMenu';
import { BarFit } from './barFit';
import { NodeShapes } from './shapes';
import { ToolControls } from './tools';
import type { CanvasIndex } from '../index/CanvasIndex';
import type { Kit, KitSchema as Schema } from '../icor-kit';
import type { Suite } from '../suite/apis';
import type { CanvasesSettings } from '../settings/model';
import { penColorOf } from '../settings/model';

export interface RegistryHost {
  app: App;
  index: CanvasIndex;
  settings(): CanvasesSettings;
  /* Flips the minimap setting and applies it everywhere. */
  toggleMinimap(): void;
  /* The other ICOR for Life plugins; the ICOR kit; the vault's own schema
     (null without one) and daily folders, both read through the kit. */
  suite: Suite;
  kit: Kit;
  schema(): Schema | null;
  dailyFolders(): readonly string[];
  log(message: string): void;
}

export interface CanvasBinding {
  view: CanvasView;
  canvas: Canvas;
  ink: InkLayer | null;
  tools: ToolControls | null;
  toolbars: NodeToolbars | null;
  nested: NestedCanvases | null;
  shapes: NodeShapes | null;
  layout: ColumnLayout | null;
  minimap: Minimap | null;
  selection: SelectionMenuHook | null;
  nodeHook: NodeAddHook | null;
  mirror: InkMirror | null;
  objects: CanvasObjects | null;
  disposers: (() => void)[];
}

export class CanvasRegistry {
  private readonly bindings = new Map<Canvas, CanvasBinding>();

  constructor(private readonly host: RegistryHost) {}

  sweep(): void {
    for (const leaf of this.host.app.workspace.getLeavesOfType('canvas')) {
      const view = asCanvasView(leaf.view);
      if (view && !this.bindings.has(view.canvas)) this.bind(view);
    }
  }

  /* The binding of the canvas in the most recently focused leaf. */
  active(): CanvasBinding | null {
    const view = asCanvasView(this.host.app.workspace.getMostRecentLeaf()?.view);
    return view ? (this.bindings.get(view.canvas) ?? null) : null;
  }

  /* The canvas objects of the canvas that owns this card, for the node menu. */
  objectsFor(node: CanvasNode): CanvasObjects | null {
    for (const binding of this.bindings.values()) {
      if (binding.objects?.owns(node)) return binding.objects;
    }
    return null;
  }

  /* The shapes of the canvas that owns this card, for the node menu. */
  shapesFor(node: CanvasNode): NodeShapes | null {
    for (const binding of this.bindings.values()) {
      if (binding.shapes?.owns(node)) return binding.shapes;
    }
    return null;
  }

  /* Obsidian's status bar sits over the bottom right corner; its height
     goes on the wrapper so the zoom bar and the minimap clear it, zero
     when it is hidden. Measured at bind, on resize, layout and theme
     changes; never per frame. */
  private measureStatusBar(wrapper: HTMLElement): void {
    const bar = wrapper.doc.querySelector<HTMLElement>('.status-bar');
    let height = 0;
    if (bar && wrapper.win.getComputedStyle(bar).display !== 'none') {
      /* The bar is fixed at the window's corner; only a canvas whose
         rectangle it overlaps needs the room. */
      const b = bar.getBoundingClientRect();
      const w = wrapper.getBoundingClientRect();
      const overlaps = b.left < w.right && b.right > w.left && b.top < w.bottom && b.bottom > w.top;
      if (overlaps) height = bar.offsetHeight;
    }
    wrapper.setCssProps({ '--icor-canvases-status-bar-height': `${height}px` });
  }

  refreshStatusBar(): void {
    for (const binding of this.bindings.values()) this.measureStatusBar(binding.canvas.wrapperEl);
  }

  /* The theme changed: the minimaps read their colours again. */
  refreshTheme(): void {
    for (const binding of this.bindings.values()) binding.minimap?.redraw();
  }

  /* A canvas view loaded another file: the breadcrumb follows. */
  refreshFiles(): void {
    for (const binding of this.bindings.values()) {
      binding.nested?.render();
      binding.objects?.renderChip();
    }
  }

  /* The other plugins came or went: every card says again what it is. */
  refreshObjects(): void {
    for (const binding of this.bindings.values()) binding.objects?.refreshAll();
  }

  private showMinimap(binding: CanvasBinding): void {
    if (binding.minimap || !binding.nodeHook) return;
    if (!requireCanvas(binding.canvas, ['getViewportBBox', 'panTo', 'zoomBy', 'requestFrame', 'markMoved', 'markDirty', 'removeNode'], 'Minimap')) return;
    binding.minimap = new Minimap(binding.canvas, binding.nodeHook, { log: (m) => this.host.log(m) });
    binding.minimap.attach();
  }

  private hideMinimap(binding: CanvasBinding): void {
    binding.minimap?.dispose();
    binding.minimap = null;
  }

  applySettings(): void {
    const s = this.host.settings();
    for (const binding of this.bindings.values()) {
      if (s.minimap) this.showMinimap(binding);
      else this.hideMinimap(binding);
      binding.canvas.wrapperEl.toggleClass('icor-canvases-controls-left', s.controlsSide === 'left');
      binding.ink?.applyDefaults(penColorOf(s.penColor), s.penWidth);
      binding.tools?.reflect();
      binding.layout?.reflectTooltips();
      binding.toolbars?.refreshAll();
    }
  }

  disposeAll(): void {
    for (const canvas of [...this.bindings.keys()]) this.unbind(canvas);
  }

  private bind(view: CanvasView): void {
    const host = this.host;
    const { app, index } = host;
    const canvas = view.canvas;
    const binding: CanvasBinding = { view, canvas, ink: null, tools: null, toolbars: null, nested: null, shapes: null, layout: null, minimap: null, selection: null, nodeHook: null, mirror: null, objects: null, disposers: [] };
    const s = host.settings();
    /* The plugin's own class on the wrapper scopes its stylesheet rules
       that reach a core element under it (the group label). */
    canvas.wrapperEl.addClass('icor-canvases-wrapper');
    /* and on the view's content, for the rule that hides a note's fresh-note hints on a canvas (no :has()) */
    view.contentEl.addClass('icor-canvases-view');
    binding.disposers.push(() => view.contentEl.removeClass('icor-canvases-view'));
    this.measureStatusBar(canvas.wrapperEl);
    canvas.wrapperEl.toggleClass('icor-canvases-controls-left', s.controlsSide === 'left');
    binding.disposers.push(() => canvas.wrapperEl.removeClass('icor-canvases-wrapper', 'icor-canvases-controls-left'));
    /* One wrap of the selection toolbar's render, shared. */
    const selection = new SelectionMenuHook(canvas);
    if (requireCanvas(canvas, ['menu'], 'Selection toolbar') && selection.attach()) binding.selection = selection;
    if (requireCanvas(canvas, INK_MEMBERS, 'Ink')) {
      binding.ink = new InkLayer(canvas, {
        color: penColorOf(s.penColor),
        width: s.penWidth,
        penDraws: () => host.settings().penDraws,
        log: (m) => host.log(m),
      });
      binding.ink.attach();
      if (requireCanvas(canvas, ['wrapperEl', 'posFromEvt', 'panBy', 'selection', 'readonly', 'createGroupNode'], 'Tools')) {
        const tools = new ToolControls(canvas, binding.ink, { controls: !Platform.isPhone, side: () => host.settings().controlsSide, toggleMinimap: () => host.toggleMinimap(), log: (m) => host.log(m) });
        tools.attach();
        binding.tools = tools;
        binding.selection?.on(() => tools.onSelectionChange());
      }
    }
    /* One wrap of addNode, shared by the toolbar and the shapes. */
    if (requireCanvas(canvas, ['nodes', 'addNode'], 'Cards')) {
      binding.nodeHook = new NodeAddHook(canvas);
      binding.nodeHook.attach();
    }
    if (binding.nodeHook && requireCanvas(canvas, ['view', 'selectOnly', 'zoomToSelection'], 'Card toolbar')) {
      binding.toolbars = new NodeToolbars(canvas, binding.nodeHook, { app, index, enabled: () => host.settings().toolbar, log: (m) => host.log(m) });
      binding.toolbars.attach();
    }
    if (binding.nodeHook && requireCanvas(canvas, ['selection', 'readonly', 'requestSave'], 'Card shapes')) {
      binding.shapes = new NodeShapes(canvas, binding.nodeHook, binding.selection, { app, log: (m) => host.log(m), stepButton: (node) => binding.objects?.stepButton(node) ?? null });
      binding.shapes.attach();
    }
    /* The selection bar kept inside the view, 8 px from the pane's edges
       and the tool rail; folded into "⋯" when it does not fit (1.2.6). */
    if (binding.selection && requireCanvas(canvas, ['wrapperEl'], 'Selection bar fit')) {
      const fit = new BarFit(canvas, binding.selection);
      fit.attach();
      binding.disposers.push(() => fit.dispose());
    }
    /* The column layout and the zoom bar, desktop and tablet only, like
       the tool group. */
    if (!Platform.isPhone && requireCanvas(canvas, ['wrapperEl', 'canvasControlsEl', 'cardMenuEl', 'zoomBy', 'zoomToFit', 'markViewportChanged'], 'Column layout')) {
      binding.layout = new ColumnLayout(canvas, {
        /* What is on screen: a narrow pane hides the minimap by itself (1.2.6). */
        minimapShown: () => binding.minimap?.isVisible() ?? false,
        side: () => host.settings().controlsSide,
        toggleMinimap: () => host.toggleMinimap(),
        log: (m) => host.log(m),
      });
      binding.layout.attach();
    }
    if (s.minimap) this.showMinimap(binding);
    if (requireCanvas(canvas, ['view', 'readonly', 'wrapperEl', 'showCreationMenu', 'createFileNode'], 'Nested canvases')) {
      binding.nested = new NestedCanvases(canvas, { app, index, dailyFolders: () => host.dailyFolders(), log: (m) => host.log(m) });
      binding.nested.attach();
    }
    /* The ink's picture for plain Obsidian. */
    if (binding.ink && binding.nodeHook && requireCanvas(canvas, ['view', 'readonly', 'wrapperEl', 'removeNode', 'importData', 'requestSave'], 'Ink picture')) {
      const mirror = new InkMirror(canvas, binding.nodeHook, { app, schema: () => host.schema(), log: (m) => host.log(m) });
      mirror.attach();
      binding.ink.onCommit = (strokes) => mirror.onCommit(strokes);
      binding.ink.onReload = () => mirror.onReload();
      binding.mirror = mirror;
    }
    /* Real notes, tasks and projects on the canvas. */
    if (binding.nodeHook && requireCanvas(canvas, ['view', 'readonly', 'wrapperEl', 'edges', 'selection', 'showCreationMenu', 'createFileNode', 'createTextNode', 'importData', 'posFromEvt', 'requestSave', 'getViewportBBox'], 'Canvas objects')) {
      binding.objects = new CanvasObjects(canvas, binding.nodeHook, {
        app,
        suite: host.suite,
        kit: host.kit,
        index,
        schema: () => host.schema(),
        createMenu: () => host.settings().createMenu,
        tool: () => binding.tools?.active ?? null,
        shapes: () => binding.shapes,
        log: (m) => host.log(m),
      });
      binding.objects.attach();
    }
    if (requireCanvas(canvas, ['nodes', 'view'], 'Open in the right sidebar')) {
      binding.disposers.push(wireModifierOpen(app, canvas, { modifier: () => host.settings().modifier, log: (m) => host.log(m) }));
    }
    this.bindings.set(canvas, binding);
    view.register(() => this.unbind(canvas));
    host.log(`canvas wired: ${view.file?.path ?? '(no file)'}`);
  }

  private unbind(canvas: Canvas): void {
    const binding = this.bindings.get(canvas);
    if (!binding) return;
    this.bindings.delete(canvas);
    /* Reverse of the bind order, so each wrap is the installed one when
       its undo runs. */
    binding.objects?.dispose();
    if (binding.ink) {
      binding.ink.onCommit = null;
      binding.ink.onReload = null;
    }
    binding.mirror?.dispose();
    this.hideMinimap(binding);
    binding.layout?.dispose();
    binding.shapes?.dispose();
    binding.toolbars?.dispose();
    binding.nodeHook?.dispose();
    binding.nested?.dispose();
    binding.tools?.dispose();
    binding.ink?.dispose();
    binding.selection?.dispose();
    for (const dispose of binding.disposers) dispose();
    this.host.log(`canvas released: ${binding.view.file?.path ?? '(no file)'}`);
  }
}
