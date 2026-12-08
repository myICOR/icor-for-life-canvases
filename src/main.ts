/* ICOR Canvases. For Obsidian's canvas: an ink layer per
 * canvas, saved in the .canvas file; modifier-click on a note card to open
 * it in the right sidebar; a toolbar on every note card with a pill for
 * notes that sit on more than one canvas; and an index of every canvas in
 * the vault that shows, under each note and inside the Backlinks pane,
 * which canvases the note is on and what its card is connected to there.
 * The canvas API Obsidian does not publish is reached through one guarded
 * adapter (src/canvas/internals.ts). */
import { FileView, Notice, Plugin, TFile } from 'obsidian';
import { CanvasRegistry } from './canvas/registry';
import { NewCanvasFlow } from './canvas/newCanvas';
import { registerNodeMenu } from './canvas/shapes';
import { OPEN_IN_NEW_TAB, needsOpenInNewTab } from './canvas/menuModel';
import { minimapToggle } from './canvas/minimapStyle';
import { EDGE_MENU_EVENT, SELECTION_MENU_EVENT, menuItems, onCanvasMenu, onNodeMenu } from './canvas/internals';
import { densify, readonlyOf } from './canvas/denseMenu';
import type { Tool } from './canvas/tools';
import { VIEW_TYPE } from './constants';
import { CanvasIndex } from './index/CanvasIndex';
import type { Placement } from './index/parse';
import { DAILY_TYPE, coreDailyFolder, folderIn, freshNotes, kitFor } from './icor-kit';
import type { Kit } from './icor-kit';
import { dailyFolders } from './canvas/naming';
import { suiteOf } from './suite/apis';
import type { Suite } from './suite/apis';
import { debugLog } from './log';
import { openInNewTab, openInRightSidebar } from './open';
import { DEFAULT_SETTINGS, normaliseSettings } from './settings/model';
import type { CanvasesSettings } from './settings/model';
import { CanvasesSettingsTab } from './settings/SettingsTab';
import { BACKLINK_VIEW_TYPE, BacklinksSections } from './views/backlinksSection';
import { Footers } from './views/footer';
import { updateGuard, type BreakingChange, type UpdateGuard } from './icor-kit';

const NO_SIDEBAR = 'The right sidebar is not available in this window.';

/* What other plugins may ask of Canvases (the suite contract, 2 Dec 2026):
   `app.plugins.plugins["icor-for-life-canvases"].api`. Read only. */
export interface CanvasesApi {
  version: string;
  /* The canvases a note sits on, in path order. */
  canvasesFor(path: string): string[];
  /* Where a note sits on each canvas and what its card connects to. */
  placementsFor(path: string): Placement[];
  /* The project a canvas belongs to, or null. */
  projectOf(canvasPath: string): string | null;
  /* The canvases that belong to a project. */
  canvasesOfProject(projectPath: string): string[];
}

/** Breaking changes, oldest first (ICOR kit 1.12.0, the update guard): each says what changes in plain words, names the
 *  files its migration touches (only those are backed up) and migrates only after the person's Continue. Empty: no
 *  release has broken anything yet. */
export const BREAKING_CHANGES: BreakingChange[] = [];

export default class CanvasesPlugin extends Plugin {
  /** the update guard (kit 1.12.0): while it is `waiting`, keep the old behaviour and never write the new format */
  guard!: UpdateGuard;
  override settings: CanvasesSettings = { ...DEFAULT_SETTINGS };
  private index!: CanvasIndex;
  private registry!: CanvasRegistry;
  private footers!: Footers;
  private backlinks!: BacklinksSections;
  private suite!: Suite;
  private kit!: Kit;
  api!: CanvasesApi;

  override async onload(): Promise<void> {
    // 1.7.0: the update guard (kit 1.12.0), first: a breaking update tells what changes, backs up and waits for an OK
    // before it touches a note.
    this.guard = updateGuard(this, { changes: BREAKING_CHANGES, views: [] });
    await this.guard.check();
    this.settings = normaliseSettings(await this.loadData());
    const log = (message: string): void => this.log(message);
    const settings = (): CanvasesSettings => this.settings;
    this.index = new CanvasIndex(this.app, log);
    this.suite = suiteOf(this.app);
    /* The ICOR kit reads the schema (again the moment it changes), a
       note's type, the folders, the colours and the daily folder. */
    const kit = kitFor(this.app, this);
    this.kit = kit;
    /* The canvases made at once on this device and untouched so far (kit
       1.9.0, ICOR-77): trashed when their last tab closes, and at the next
       start for one left open when Obsidian quit. */
    const fresh = freshNotes(this, { owner: this.manifest.id });
    /* The vault's schema, or null in a vault without one; with ICOR Objects
       there the kit's built-in one, as Objects itself has. */
    const ownSchema = () => (kit.source() === 'built in' && !this.suite.objects() ? null : kit.schema());
    this.registry = new CanvasRegistry({
      app: this.app,
      index: this.index,
      settings,
      toggleMinimap: () => void this.toggleMinimap(),
      suite: this.suite,
      kit,
      schema: ownSchema,
      dailyFolders: () => dailyFolders(kit.dailyFolder(), coreDailyFolder(this.app), folderIn(kit.schema(), DAILY_TYPE)),
      log,
    });
    const index = this.index;
    this.api = Object.freeze({
      version: '1',
      canvasesFor: (path: string) => index.canvasesFor(path),
      placementsFor: (path: string) => index.placementsFor(path),
      projectOf: (canvasPath: string) => index.projectOf(canvasPath),
      canvasesOfProject: (projectPath: string) => index.canvasesOfProject(projectPath),
    });
    this.footers = new Footers({ app: this.app, index: this.index, enabled: () => this.settings.footer, log });
    this.backlinks = new BacklinksSections({ app: this.app, index: this.index, log });

    this.addSettingTab(new CanvasesSettingsTab(this.app, this));
    this.registerCommands();
    this.registerIndexEvents();
    this.registerNodeMenu();
    /* INKLINERL (1.4.0): every card, selection and line menu is dense, with
       the canvas's delete key named on Remove. */
    this.registerEvent(onNodeMenu(this.app, (menu, node) => densify(menu, { removeKey: true, readonly: readonlyOf(node) })));
    this.registerEvent(onCanvasMenu(this.app, SELECTION_MENU_EVENT, (menu, canvas) => densify(menu, { removeKey: true, readonly: readonlyOf(canvas) })));
    this.registerEvent(onCanvasMenu(this.app, EDGE_MENU_EVENT, (menu, edge) => densify(menu, { removeKey: true, readonly: readonlyOf(edge) })));
    /* The private node-menu event, for the Shape item on a text card. */
    this.registerEvent(
      registerNodeMenu(
        this.app,
        (node) => this.registry.shapesFor(node),
        (menu, node) => this.registry.objectsFor(node)?.addStepMenuItems(menu, node),
      ),
    );

    const sweep = (): void => {
      this.registry.sweep();
      this.registry.refreshStatusBar();
      this.footers.sweep();
      this.backlinks.sweep();
    };
    this.registerEvent(this.app.workspace.on('layout-change', sweep));
    this.registerEvent(
      this.app.workspace.on('css-change', () => {
        this.registry.refreshTheme();
        this.registry.refreshStatusBar();
      }),
    );
    this.registerEvent(this.app.workspace.on('resize', () => this.registry.refreshStatusBar()));
    this.registerEvent(this.app.workspace.on('active-leaf-change', sweep));
    this.registerEvent(
      this.app.workspace.on('file-open', () => {
        this.footers.sweep();
        this.backlinks.sweep();
        this.registry.refreshFiles();
      }),
    );
    this.registerMarkdownPostProcessor(() => {
      this.footers.scheduleSweep();
    });
    this.app.workspace.onLayoutReady(() => {
      /* 0.1.0 had its own "Canvases" sidebar view; 0.2.0 folds it into the
         Backlinks pane. A leaf of the retired type left in the workspace
         would otherwise show as a view that no longer exists. */
      this.app.workspace.detachLeavesOfType(VIEW_TYPE);
      void this.index.rebuild();
      void this.kit.load().then(() => this.registry.refreshObjects());
      this.register(this.kit.onChange(() => this.registry.refreshObjects()));
      this.footers.start();
      this.backlinks.start();
      sweep();
      /* "Create new canvas" makes "Untitled canvas" at once where the
         schema puts canvases, never in the Inbox (1.2.9, R3-25), and
         selects its name in the tab's title (1.6.0, ICOR-77). */
      const flow = new NewCanvasFlow({
        app: this.app,
        schema: () => (kit.source() === 'built in' ? null : kit.schema()),
        notesFolder: () => kit.folderOf('note'),
        fresh,
        log,
      });
      flow.attach();
      this.registerEvent(this.app.vault.on('modify', (file) => flow.onModify(file)));
      this.register(() => flow.detach());
    });
  }

  override onunload(): void {
    this.registry.disposeAll();
    this.footers.disposeAll();
    this.backlinks.disposeAll();
    this.index.dispose();
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  /* The minimap setting, flipped from the zoom flyout, the M key or the
     command; every open canvas follows. */
  async toggleMinimap(): Promise<void> {
    /* 1.2.6: on a narrow pane the minimap hides by itself, and M shows or
       hides it in that view only; on a wide pane it flips the setting. */
    const before = this.registry.active()?.minimap ?? null;
    const next = minimapToggle({ setting: this.settings.minimap, narrow: before?.isNarrow() ?? false, override: before?.shownByOverride ?? null });
    if (next.setting !== this.settings.minimap) {
      this.settings = { ...this.settings, minimap: next.setting };
      await this.saveSettings();
      this.applySettings();
    }
    const after = this.registry.active()?.minimap ?? null;
    if (!after) return;
    if (after !== before) after.setOverride(after.isNarrow() ? true : null);
    else after.setOverride(next.override);
  }

  /* After a settings change: every open canvas and note follows. */
  applySettings(): void {
    this.registry.applySettings();
    this.footers.sweep();
    this.backlinks.renderAll();
  }

  log(message: string): void {
    debugLog(this.settings.debug, message);
  }

  private registerCommands(): void {
    /* The 0.1.0 id is kept: the pen tool is what drawing mode became. */
    this.addCommand({
      id: 'toggle-drawing-mode',
      name: 'Pen tool',
      icon: 'pencil',
      checkCallback: (checking) => {
        const binding = this.registry.active();
        if (!binding?.ink) return false;
        if (!checking) {
          if (binding.tools) binding.tools.toggle('pen');
          else binding.ink.toggleDraw();
        }
        return true;
      },
    });
    const setTool = (checking: boolean, tool: Tool): boolean => {
      const binding = this.registry.active();
      if (!binding?.tools) return false;
      if (!checking) binding.tools.setTool(tool);
      return true;
    };
    this.addCommand({
      id: 'select-tool',
      name: 'Select tool',
      icon: 'mouse-pointer',
      checkCallback: (checking) => setTool(checking, 'select'),
    });
    this.addCommand({
      id: 'hand-tool',
      name: 'Hand tool',
      icon: 'hand',
      checkCallback: (checking) => setTool(checking, 'hand'),
    });
    this.addCommand({
      id: 'eraser-tool',
      name: 'Eraser tool',
      icon: 'eraser',
      checkCallback: (checking) => setTool(checking, 'eraser'),
    });
    this.addCommand({
      id: 'zoom-to-fit',
      name: 'Zoom to fit',
      icon: 'maximize',
      checkCallback: (checking) => {
        const binding = this.registry.active();
        if (!binding?.layout) return false;
        if (!checking) binding.canvas.zoomToFit();
        return true;
      },
    });
    this.addCommand({
      id: 'zoom-to-100',
      name: 'Zoom to 100%',
      icon: 'scan',
      checkCallback: (checking) => {
        const binding = this.registry.active();
        if (!binding?.layout) return false;
        if (!checking) binding.layout.zoomTo(100);
        return true;
      },
    });
    this.addCommand({
      id: 'toggle-minimap',
      name: 'Toggle minimap',
      icon: 'map',
      callback: () => void this.toggleMinimap(),
    });
    this.addCommand({
      id: 'fit-shape-to-text',
      name: 'Fit shape to text',
      icon: 'scaling',
      checkCallback: (checking) => {
        const binding = this.registry.active();
        /* Every shaped card in the selection (1.8.0); the row evens out. */
        const nodes = binding?.shapes?.selectedShapedAll() ?? [];
        if (!binding?.shapes || nodes.length === 0) return false;
        if (!checking) binding.shapes.fitAll(nodes);
        return true;
      },
    });
    this.addCommand({
      id: 'group-selection',
      name: 'Group the selection',
      icon: 'create-group',
      checkCallback: (checking) => {
        const binding = this.registry.active();
        if (!binding?.tools) return false;
        if (!checking) binding.tools.createGroup();
        return true;
      },
    });
    this.addCommand({
      id: 'undo-last-stroke',
      name: 'Undo last stroke',
      icon: 'undo-2',
      checkCallback: (checking) => {
        const binding = this.registry.active();
        if (!binding?.ink) return false;
        if (!checking) binding.ink.undoLast();
        return true;
      },
    });
    const objects = (checking: boolean, run: (o: NonNullable<ReturnType<CanvasRegistry['active']>>['objects'] & object) => void): boolean => {
      const binding = this.registry.active();
      const o = binding?.objects;
      if (!o || binding.canvas.readonly) return false;
      if (!checking) run(o);
      return true;
    };
    this.addCommand({
      id: 'create-here',
      name: 'Create here…',
      icon: 'square-plus',
      checkCallback: (checking) =>
        objects(checking, (o) => {
          const box = this.registry.active()?.canvas.getViewportBBox();
          if (box) o.openCreateMenu({ x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 }, null);
        }),
    });
    this.addCommand({
      id: 'link-selected-cards',
      name: 'Link selected cards',
      icon: 'link',
      checkCallback: (checking) => objects(checking, (o) => void o.linkSelected()),
    });
    this.addCommand({
      id: 'canvas-belongs-to-project',
      name: 'This canvas belongs to a project…',
      icon: 'folder-kanban',
      checkCallback: (checking) => objects(checking, (o) => void o.chooseCanvasProject()),
    });
    this.addCommand({
      id: 'turn-step-into',
      name: 'Turn this step into…',
      icon: 'square-check',
      checkCallback: (checking) => {
        const o = this.registry.active()?.objects;
        if (!o || !o.selectedStep()) return false;
        if (!checking) void o.turnSelectedStep();
        return true;
      },
    });
    /* The 0.1.0 id is kept so a hotkey bound to it survives; the panel
       is the Backlinks pane now. */
    this.addCommand({
      id: 'open-canvases-panel',
      name: 'Show canvases for this note',
      icon: 'links-coming-in',
      callback: () => void this.showBacklinks(),
    });
  }

  private registerIndexEvents(): void {
    const { vault, metadataCache } = this.app;
    this.registerEvent(
      vault.on('modify', (file) => {
        if (this.index.isCanvasFile(file)) this.index.touch(file.path);
      }),
    );
    this.registerEvent(
      vault.on('create', (file) => {
        if (this.index.isCanvasFile(file)) this.index.touch(file.path);
      }),
    );
    this.registerEvent(
      vault.on('delete', (file) => {
        if (file instanceof TFile && file.extension === 'canvas') this.index.remove(file.path);
      }),
    );
    this.registerEvent(
      vault.on('rename', (file, oldPath) => {
        if (this.index.isCanvasFile(file)) this.index.rename(oldPath, file);
        else if (oldPath.endsWith('.canvas')) this.index.remove(oldPath);
      }),
    );
    /* Core indexes one canvas per idle callback at startup and reports
       each through `resolve`; the index reads it then, so no canvas waits
       for a sweep. `resolved` fires each time the resolver drains; the
       first one runs a final, non-clearing sweep. */
    this.registerEvent(
      metadataCache.on('resolve', (file) => {
        if (this.index.isCanvasFile(file)) this.index.touch(file.path);
      }),
    );
    const once = metadataCache.on('resolved', () => {
      metadataCache.offref(once);
      void this.index.rebuild();
    });
    this.registerEvent(once);
  }

  /* The context menu of a note card fires the public `file-menu` event
     with the source 'canvas-menu' (1.13.7), so the two items need no
     private event. */
  private registerNodeMenu(): void {
    this.registerEvent(
      this.app.workspace.on('file-menu', (menu, file, source) => {
        if (source !== 'canvas-menu' || !(file instanceof TFile)) return;
        densify(menu);
        /* Obsidian adds its own "Open in new tab" to a Markdown note's card
           before this event; the plugin's goes only where it is missing
           (1.2.0: the item was listed twice). */
        const openInTab = needsOpenInNewTab(menuItems(menu), file.extension);
        menu.addItem((item) =>
          item
            .setSection('open')
            .setTitle('Open in right sidebar')
            .setIcon('panel-right')
            .onClick(() => void openInRightSidebar(this.app, file)),
        );
        if (openInTab) {
          menu.addItem((item) =>
            item
              .setSection('open')
              .setTitle(OPEN_IN_NEW_TAB)
              .setIcon('maximize-2')
              .onClick(() => void openInNewTab(this.app, file)),
          );
        }
      }),
    );
  }

  /* Reveals the core Backlinks pane, where the Canvases section lives. */
  private async showBacklinks(): Promise<void> {
    const { workspace } = this.app;
    const existing = workspace.getLeavesOfType(BACKLINK_VIEW_TYPE)[0];
    if (existing) {
      await workspace.revealLeaf(existing);
      this.backlinks.sweep();
      return;
    }
    const leaf = workspace.getRightLeaf(false);
    if (!leaf) {
      new Notice(NO_SIDEBAR);
      return;
    }
    await leaf.setViewState({ type: BACKLINK_VIEW_TYPE, active: true });
    /* With the core Backlinks plugin off the type is unknown and the leaf
       shows a placeholder; the pane is a FileView when it is real. */
    if (!(leaf.view instanceof FileView)) {
      leaf.detach();
      new Notice('Turn on the core backlinks plugin to see the canvases section.');
      return;
    }
    await workspace.revealLeaf(leaf);
    this.backlinks.sweep();
  }
}
