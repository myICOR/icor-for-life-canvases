/* Real notes, tasks and projects on a canvas (1.1.0). Per canvas:
 * - "Create here…" in the background menu, and a double-click on an empty
 *   spot, offer a text card, a task, the common note types, every other
 *   type (ICOR Objects' own chooser) and the process shapes; the note is
 *   made in its type's folder and placed as a card where you asked.
 * - A task (ICOR Planner) asks for its project straight away, with "New
 *   project…" at the bottom, which makes a draft project.
 * - Cards show what they are: the type's colour as a thin edge and its
 *   icon; a task card its checkbox, day and time (ticking it ticks the
 *   task in the Planner); a project card its open tasks.
 * - A line drawn between two cards offers the link it can mean.
 * - The canvas can belong to a project (metadata.icorCanvases.project).
 * - A step of a process map turns into a task, a routine or a habit.
 * Every piece is feature-detected through src/suite/apis.ts; without
 * Objects and Planner the canvas behaves as it always did. Cards stay
 * standard file and text nodes. */
import { Menu, Notice, TFile, debounce, setIcon, setTooltip } from 'obsidian';
import { densify } from './denseMenu';
import type { App, EventRef, Events, TooltipOptions } from 'obsidian';
import { around, hasUnknownData, isEdge, isFileNode, isInkCard, isTextNode, nodeFile, nodeFromElement, targetElement } from './internals';
import type { Canvas, CanvasNode } from './internals';
import type { NodeAddHook } from './nodeHook';
import { NodeShapes } from './shapes';
import { TURN_INTO_LABEL, foldText, shapeMenuEntries, stepIcon } from './menuModel';
import type { ShapeAction } from './menuModel';
import { readShape, sizeOnRow, withShape } from './shapeModel';
import type { RowCard } from './shapeModel';
import { basename } from '../index/parse';
import type { CanvasIndex, Unsubscribe } from '../index/CanvasIndex';
import { openInNewTab } from '../open';
import { PLANNER_CHANGED_EVENT, has, listenToPlanner } from '../suite/apis';
import { isA, typeIcon, typeLabel } from '../suite/types';
import type { Kit, KitSchema as Schema } from '../icor-kit';
import type { PlannerApi, Suite } from '../suite/apis';
import {
  CARD_SIZE,
  COMPACT_CARD_SIZE,
  COMPACT_TYPES,
  PROCESS_SHAPES,
  PROJECT_TYPE,
  TASK_CARD_SIZE,
  TASK_TYPE,
  asTask,
  cleanLabel,
  compactLine,
  defaultHabit,
  defaultRoutine,
  freeSpot,
  isStepShape,
  linkOffers,
  placeNear,
  readProject,
  stepNotice,
  stepTitle,
  stillRendered,
  storedLabelFix,
  fillProjectTasks,
  taskFromFrontmatter,
  taskLine,
  withProject,
} from '../suite/model';
import type { CardRect, CreateChoice, LinkOffer, StepTarget, Task } from '../suite/model';
import { applyLink, choicesFor, makeDraftProject, makeFromStep, makeTask, stepChoicesFor } from '../suite/flows';
import type { ProjectPick, StepDetails } from '../suite/flows';
import { pickOne } from '../suite/modals';
import type { Choice } from '../suite/modals';

export interface ObjectsHost {
  app: App;
  suite: Suite;
  index: CanvasIndex;
  /* The ICOR kit: a note's type and a type's colour. */
  kit: Kit;
  /* The vault's schema through the kit, or null in a vault without one. */
  schema(): Schema | null;
  /* The setting: a double-click on an empty spot opens the create menu. */
  createMenu(): boolean;
  /* The active tool of this canvas; only Select creates on double-click. */
  tool(): string | null;
  shapes(): NodeShapes | null;
  log(message: string): void;
}

interface Point {
  x: number;
  y: number;
}


const READONLY = 'This canvas is read-only.';
const ROOT_CLASS = 'icor-canvases-object';
const TYPED_CLASS = 'icor-canvases-typed';
const TYPE_COLOR_VAR = '--icor-canvases-type-color';
/* A checkbox's tooltip goes to its left, outside the card's words: the
   checkbox is the first thing in its row (1.2.1, review #4). */
const CHECK_TOOLTIP = { placement: 'left', gap: 8, classes: ['icor-canvases-tooltip'] } as const satisfies TooltipOptions;
const STATUS_LABELS: Record<string, string> = { draft: 'Draft', active: 'Started', paused: 'Paused', done: 'Finished', dropped: 'Dropped' };

/* Today in local time, as the Planner writes its days. */
function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function newId(): string {
  let id = '';
  for (let i = 0; i < 16; i++) id += Math.floor(Math.random() * 16).toString(16);
  return id;
}

export class CanvasObjects {
  private readonly abort = new AbortController();
  private readonly roots = new Map<CanvasNode, HTMLElement>();
  private readonly chip: HTMLElement;
  private readonly refs: EventRef[] = [];
  /* The blur wraps on process shapes made here (their label is cleaned
     when editing ends). */
  private readonly nodeRestores: (() => void)[] = [];
  private restoreMenu: (() => void) | null = null;
  private unhook: (() => void) | null = null;
  private unsubscribe: Unsubscribe | null = null;
  private lastMenuPoint: Point | null = null;
  /* Where the last card was asked for (a task's), so a project named on
     the way gets its card near it. */
  private lastPos: Point | null = null;
  private edgeSnapshot: Set<string> | null = null;
  private disposed = false;
  private readonly refreshSoon = debounce(() => this.refreshProjects(), 250, true);
  /* The retry for a Planner with no change signal: its list lags the
     file by a moment (1.2.0). */
  private readonly refreshLater = debounce(() => this.refreshProjects(), 1500, true);
  /* The Planner's change signal (1.2.1): the api it was asked of, how to
     stop it, and whether the workspace event has been seen. */
  private signalSource: PlannerApi | null = null;
  private stopPlanner: (() => void) | null = null;
  private plannerEventSeen = false;
  private workspaceRef: EventRef | null = null;

  constructor(
    private readonly canvas: Canvas,
    private readonly nodes: NodeAddHook,
    private readonly host: ObjectsHost,
  ) {
    this.chip = createDiv({ cls: 'icor-canvases-project-chip' });
  }

  attach(): void {
    const { canvas, host } = this;
    const opts = { signal: this.abort.signal };
    const addItems = (menu: Menu, pos: Point): void => {
      if (!this.disposed) this.addBackgroundItems(menu, pos);
    };
    this.restoreMenu = around(canvas, 'showCreationMenu', (original) => {
      return function (this: Canvas, menu: Menu, pos: Point, size?: { width: number; height: number }) {
        original.call(this, menu, pos, size);
        addItems(menu, pos);
      };
    });
    const wrapper = canvas.wrapperEl;
    wrapper.addEventListener('contextmenu', (evt) => (this.lastMenuPoint = { x: evt.clientX, y: evt.clientY }), { capture: true, ...opts });
    /* A shape's own right-click menu (1.2.0): what a step can become, Edit,
       Shape, Zoom to selection and Remove, for the mouse. */
    wrapper.addEventListener('contextmenu', (evt) => this.onShapeContextMenu(evt), { capture: true, ...opts });
    /* Core's own double-click makes a text card when nothing prevented it
       and the press landed on the wrapper itself (1.13.7 to 1.15.1,
       onDoubleClick); this runs first and offers the choice instead. */
    wrapper.addEventListener('dblclick', (evt) => this.onDoubleClick(evt), { capture: true, ...opts });
    /* A line drawn by hand: the edges before the press and after it. */
    wrapper.addEventListener('pointerdown', () => (this.edgeSnapshot = new Set(canvas.edges.keys())), { capture: true, ...opts });
    wrapper.doc.addEventListener('pointerup', (evt) => this.onPointerUp(evt), { capture: true, ...opts });
    for (const type of ['pointerdown', 'click', 'dblclick'] as const) {
      this.chip.addEventListener(type, (evt) => evt.stopPropagation(), opts);
    }
    this.chip.addEventListener('click', (evt) => void this.openProject(evt), opts);
    this.chip.addEventListener(
      'contextmenu',
      (evt) => {
        evt.preventDefault();
        evt.stopPropagation();
        this.projectMenu().showAtMouseEvent(evt);
      },
      opts,
    );
    this.unhook = this.nodes.on((node) => this.decorate(node));
    this.unsubscribe = host.index.subscribe(() => this.renderChip());
    const cache = host.app.metadataCache;
    this.refs.push(
      cache.on('changed', (file, _data, fileCache) => {
        if (this.disposed) return;
        for (const node of canvas.nodes.values()) {
          if (nodeFile(node) === file) this.decorate(node);
        }
        /* A task was made or changed: the project cards that list it follow,
           once soon and once more when the Planner has read it too (its
           list lags the file by a moment; 1.2.0). */
        if (fileCache.frontmatter?.type === TASK_TYPE) this.refreshProjectsSoon();
      }),
    );
    /* The Planner says when its tasks change (1.6.0, api.onChange or the
       workspace event): project cards follow it, and the retry is left
       for a Planner that says nothing. */
    this.workspaceRef = (host.app.workspace as Events).on(PLANNER_CHANGED_EVENT, () => {
      this.plannerEventSeen = true;
      this.onPlannerChange();
    });
    this.hasPlannerSignal();
    this.refreshAll();
    /* Once more after opening, when the Planner may still be reading the
       vault at startup and says nothing until something changes (1.2.2). */
    this.refreshLater();
    this.renderChip();
  }

  private onPlannerChange(): void {
    if (!this.disposed) this.refreshSoon();
  }

  /* True when the Planner tells of its changes; asks the current Planner
     again when it was turned off and on (a new api object). */
  private hasPlannerSignal(): boolean {
    const planner = this.host.suite.planner();
    if (planner !== this.signalSource) {
      this.stopPlanner?.();
      this.signalSource = planner;
      this.stopPlanner = listenToPlanner(planner, () => this.onPlannerChange());
    }
    return this.stopPlanner !== null || this.plannerEventSeen;
  }

  dispose(): void {
    this.disposed = true;
    this.abort.abort();
    this.refreshSoon.cancel();
    this.refreshLater.cancel();
    this.stopPlanner?.();
    this.stopPlanner = null;
    if (this.workspaceRef) this.host.app.workspace.offref(this.workspaceRef);
    this.workspaceRef = null;
    for (const ref of this.refs) this.host.app.metadataCache.offref(ref);
    this.unhook?.();
    this.unsubscribe?.();
    this.restoreMenu?.();
    this.restoreMenu = null;
    for (const restore of this.nodeRestores.splice(0)) restore();
    for (const node of [...this.roots.keys()]) this.strip(node);
    this.chip.detach();
  }

  owns(node: CanvasNode): boolean {
    return this.canvas.nodes.get(node.id) === node;
  }

  /* ---------- what is there ---------- */

  private schema(): Schema | null {
    return this.host.schema();
  }

  /* Anything to offer beyond what the canvas does on its own. */
  private suitePresent(): boolean {
    const objects = this.host.suite.objects();
    const planner = this.host.suite.planner();
    return has(objects, 'createObject') || has(objects, 'chooseAndCreate') || has(planner, 'addTask');
  }

  private choices(): CreateChoice[] {
    return choicesFor(this.host.suite, this.schema());
  }

  /* A type's colour as a CSS value: ICOR Objects' (it follows the theme),
     else the kit's hex; '' when the type has none. */
  private typeColor(type: string): string {
    const objects = this.host.suite.objects();
    if (has(objects, 'typeColor')) {
      try {
        const tc = objects.typeColor(type);
        const c = tc?.color ?? tc?.hex ?? '';
        if (c) return c;
      } catch {
        /* the kit's */
      }
    }
    return this.host.kit.typeColor(type)?.hex ?? '';
  }

  private typeOf(file: TFile): string | null {
    return this.host.kit.typeOf(file);
  }

  /* ---------- create ---------- */

  private addBackgroundItems(menu: Menu, pos: Point): void {
    if (this.canvas.readonly) return;
    menu.addItem((item) =>
      item
        .setSection('create')
        .setTitle('Create here…')
        .setIcon('square-plus')
        .onClick(() => this.openCreateMenu(pos, this.lastMenuPoint)),
    );
    const objects = this.host.suite.objects();
    if (has(this.host.suite.planner(), 'projects') || has(objects, 'pickNote')) {
      const project = readProject(this.canvas.data);
      menu.addItem((item) =>
        item
          .setSection('create')
          .setTitle(project ? `Plan for ${basename(project)}: change…` : 'This canvas belongs to a project…')
          .setIcon('folder-kanban')
          .onClick(() => void this.chooseCanvasProject()),
      );
    }
  }

  private onDoubleClick(evt: MouseEvent): void {
    const { canvas, host } = this;
    if (evt.defaultPrevented || evt.target !== canvas.wrapperEl || canvas.readonly) return;
    if (!host.createMenu() || !this.suitePresent()) return;
    const tool = host.tool();
    if (tool && tool !== 'select') return;
    evt.preventDefault();
    this.openCreateMenu(canvas.posFromEvt(evt), { x: evt.clientX, y: evt.clientY });
  }

  /* The mouse menu at the pointer, or the keyboard list when there is no
     pointer (the command). */
  openCreateMenu(pos: Point, at: Point | null): void {
    if (this.canvas.readonly) {
      new Notice(READONLY);
      return;
    }
    const choices = this.choices();
    if (!at) {
      /* The keyboard has no pointer: the nearest free spot to the centre. */
      const taken = [...this.canvas.nodes.values()].filter((n) => !isInkCard(n)).map((n) => this.rectOf(n));
      pos = freeSpot(pos, CARD_SIZE, taken);
      const colorOf = (c: CreateChoice): string | undefined => (c.kind === 'task' ? this.typeColor(TASK_TYPE) : c.kind === 'type' ? this.typeColor(c.type) : '') || undefined;
      void pickOne(this.host.app, choices.map((c): Choice<CreateChoice> => ({ label: c.label, icon: c.icon, color: colorOf(c), value: c })), 'Create here: a card, a task, a note…', undefined, 'create').then((choice) => {
        if (choice) void this.create(choice, pos);
      });
      return;
    }
    const menu = new Menu();
    densify(menu);
    let section = '';
    for (const choice of choices) {
      const next = choice.kind === 'process' ? 'process' : 'create';
      if (section && next !== section) menu.addSeparator();
      section = next;
      menu.addItem((item) =>
        item
          .setTitle(choice.label)
          .setIcon(choice.icon)
          .onClick(() => void this.create(choice, pos)),
      );
    }
    menu.showAtPosition(at);
  }

  async create(choice: CreateChoice, pos: Point): Promise<void> {
    const { canvas } = this;
    if (choice.kind === 'text') {
      canvas.createTextNode({ pos, position: 'center' });
      return;
    }
    if (choice.kind === 'process') {
      const spec = PROCESS_SHAPES[choice.role];
      /* 1.8.0: a shape added on a row of its kind takes their size from
         the start (a step beside steps), the preset otherwise. */
      const row: RowCard[] = [];
      for (const n of canvas.nodes.values()) {
        if (!isTextNode(n) || !hasUnknownData(n)) continue;
        const shape = readShape(n.unknownData).shape;
        if (shape !== 'card') row.push({ id: n.id, shape, x: n.x, y: n.y, width: n.width, height: n.height });
      }
      const size = sizeOnRow(row, spec.shape, pos, { width: spec.width, height: spec.height });
      /* Made with no text at all (1.2.0): what the member types is kept
         without a blank first line, trimmed when the editing ends. */
      const node = canvas.createTextNode({ pos, size, position: 'center', text: spec.text || undefined, save: false, focus: !spec.text });
      this.shapeNode(node, spec.shape);
      this.cleanOnBlur(node);
      return;
    }
    if (choice.kind === 'task') {
      await this.createTask(pos);
      return;
    }
    if (choice.kind === 'type') {
      await this.createTyped(choice.type, pos);
      return;
    }
    const objects = this.host.suite.objects();
    if (!has(objects, 'chooseAndCreate')) return;
    try {
      const made = await objects.chooseAndCreate({ context: 'canvas' });
      if (made) this.placeFile(made.path, pos, made.type === TASK_TYPE ? TASK_CARD_SIZE : CARD_SIZE);
    } catch (error) {
      new Notice(`Could not create it: ${errorText(error)}`);
    }
  }

  private shapeNode(node: CanvasNode, shape: ReturnType<typeof readShape>['shape']): void {
    const shapes = this.host.shapes();
    if (shapes) {
      shapes.set(node, { shape });
      return;
    }
    if (hasUnknownData(node)) node.unknownData = withShape(node.unknownData, { shape });
    this.canvas.requestSave();
  }

  /* A note of one type (1.6.0, ICOR-77): the card appears where asked
     with its title in edit on the card; Enter makes the note with that
     title (Objects' instant path, no tab, when it is there). An Objects
     without either way to make a titled note keeps its own chooser. */
  private async createTyped(type: string, pos: Point): Promise<void> {
    const objects = this.host.suite.objects();
    try {
      if (has(objects, 'createInstant') || has(objects, 'createObject')) {
        const label = typeLabel(this.schema(), type);
        const asked = await this.titleOnCard(pos, CARD_SIZE, `The ${label.toLowerCase()}'s name`);
        if (!asked) return;
        let path: string | null = null;
        if (has(objects, 'createInstant')) path = await objects.createInstant(type, { title: asked.title, open: false });
        else if (has(objects, 'createObject')) path = await objects.createObject(type, { title: asked.title });
        if (path) this.placeFileAt(path, asked.rect);
        return;
      }
      if (has(objects, 'chooseAndCreate')) {
        const path = (await objects.chooseAndCreate({ allowedTypes: [type], context: 'canvas' }))?.path ?? null;
        if (path) this.placeFile(path, pos, CARD_SIZE);
      }
    } catch (error) {
      new Notice(`Could not create it: ${errorText(error)}`);
    }
  }

  /* A placeholder card with its title in edit (1.6.0, ICOR-77): a text
     card that is never saved, with one field on it. Enter, or leaving the
     field with words in it, resolves with the words and where the card was;
     Escape, or leaving it empty, resolves null. The placeholder goes either
     way: the real card takes its place. `hint` is a dim line under the
     words (the Planner's reading of "tomorrow 30m"). */
  private titleOnCard(pos: Point, size: { width: number; height: number }, placeholder: string, hint?: (text: string) => string): Promise<{ title: string; rect: CardRect } | null> {
    const { canvas } = this;
    return new Promise((resolve) => {
      let node: CanvasNode;
      try {
        canvas.deselectAll();
        node = canvas.createTextNode({ pos, size, position: 'center', text: '', save: false, focus: false });
      } catch {
        resolve(null);
        return;
      }
      const rect = this.rectOf(node);
      node.nodeEl.addClass('icor-canvases-title-card');
      const box = node.nodeEl.createDiv({ cls: 'icor-canvases-title-card-box' });
      const input = box.createEl('input', { cls: 'icor-canvases-title-card-input', type: 'text', attr: { placeholder, spellcheck: 'false', 'aria-label': placeholder } });
      const hintEl = hint ? box.createDiv({ cls: 'icor-canvases-title-card-hint' }) : null;
      let settled = false;
      const finish = (title: string | null): void => {
        if (settled) return;
        settled = true;
        try {
          if (canvas.nodes.get(node.id) === node) canvas.removeNode(node);
        } catch {
          node.nodeEl.remove();
        }
        canvas.requestFrame();
        resolve(title ? { title, rect } : null);
      };
      /* Typing on the card is not a canvas shortcut, and a press on it is
         not a press on the canvas. */
      for (const type of ['pointerdown', 'mousedown', 'click', 'dblclick', 'contextmenu', 'wheel', 'keyup'] as const) {
        box.addEventListener(type, (evt) => evt.stopPropagation());
      }
      input.addEventListener('keydown', (evt) => {
        evt.stopPropagation();
        if (evt.isComposing) return;
        if (evt.key === 'Enter') {
          evt.preventDefault();
          finish(input.value.trim() || null);
        } else if (evt.key === 'Escape') {
          evt.preventDefault();
          finish(null);
        }
      });
      input.addEventListener('input', () => {
        if (hintEl && hint) hintEl.setText(input.value.trim() ? hint(input.value) : '');
      });
      input.addEventListener('blur', () => window.requestAnimationFrame(() => finish(input.value.trim() || null)));
      window.requestAnimationFrame(() => input.focus());
    });
  }

  /* A task: its words on its card (the Planner reads "tomorrow 30m"), then
     its project straight away. Escape in the project list makes it without
     one. */
  async createTask(pos: Point, given?: { title: string; from?: CanvasNode }): Promise<void> {
    const planner = this.host.suite.planner();
    if (!has(planner, 'addTask')) return;
    this.lastPos = pos;
    let words = given?.title ?? null;
    if (words === null) {
      /* Its words on the card, where it will be (1.6.0, ICOR-77). */
      words = (await this.titleOnCard(pos, TASK_CARD_SIZE, 'What needs doing? "tomorrow 30m" plans it', (text) => this.taskHint(text)))?.title ?? null;
    }
    if (!words) return;
    let made: Awaited<ReturnType<typeof makeTask>>;
    try {
      made = await makeTask(planner, words, () => this.chooseProject('Which project is this task for?', 'No project'));
    } catch (error) {
      new Notice(`Could not create the task: ${errorText(error)}`);
      return;
    }
    if (!made) return;
    const { path, project: linked } = made;
    const rect = given?.from ? placeNear(this.rectOf(given.from), TASK_CARD_SIZE, this.takenRects()) : null;
    const taskNode = rect ? this.placeFileAt(path, rect) : this.placeFile(path, pos, TASK_CARD_SIZE);
    if (taskNode && given?.from) this.addEdge(given.from, taskNode);
    if (taskNode && linked) {
      const existing = this.nodeForPath(linked.path);
      if (existing) this.addEdge(taskNode, existing);
      else if (linked.isNew) {
        const projectNode = this.placeFileAt(linked.path, placeNear(this.rectOf(taskNode), CARD_SIZE, this.takenRects(), 80, ['right', 'below', 'left', 'above']));
        if (projectNode) this.addEdge(taskNode, projectNode);
      }
      /* The project card lists the new task as soon as the Planner has it. */
      this.refreshProjectsSoon();
    }
    new Notice(linked ? `Task created, in ${basename(linked.path)}${linked.isNew ? ' (a draft project)' : ''}.` : 'Task created.');
  }

  /* What the Planner reads in the words, as the task card will say it. */
  private taskHint(text: string): string {
    const planner = this.host.suite.planner();
    if (!has(planner, 'parse')) return '';
    try {
      const parsed: unknown = planner.parse(text);
      const t = typeof parsed === 'object' && parsed ? asTask({ ...parsed, path: '' }) : null;
      return t && (t.plannedDay || t.durationMinutes) ? taskLine(t, today()) : '';
    } catch {
      return '';
    }
  }

  /* The project picker: the open projects (this canvas's own first), "New
     project…" at the bottom, which makes a draft. `noneLabel` is the row
     for no project at all. */
  async chooseProject(placeholder: string, noneLabel: string): Promise<ProjectPick> {
    const { suite, app } = this.host;
    const planner = suite.planner();
    const objects = suite.objects();
    const canCreate = has(objects, 'createObject');
    if (!has(planner, 'projects')) {
      if (!has(objects, 'pickNote')) return 'none';
      const path = await objects.pickNote({ type: PROJECT_TYPE, title: placeholder });
      return path ? { path, isNew: false } : 'none';
    }
    let list: { path: string; title: string; status: string }[] = [];
    try {
      list = planner.projects().filter((p) => p && typeof p.path === 'string' && p.status !== 'done' && p.status !== 'dropped');
    } catch {
      list = [];
    }
    const own = readProject(this.canvas.data);
    list.sort((a, b) => Number(b.path === own) - Number(a.path === own) || a.title.localeCompare(b.title));
    type Pick = { kind: 'project'; path: string } | { kind: 'new'; name: string } | { kind: 'none' };
    const projectColor = this.typeColor(PROJECT_TYPE) || undefined;
    const rows: Choice<Pick>[] = list.map((p) => ({ label: p.title, icon: 'folder-kanban', color: projectColor, note: p.path === own ? 'This canvas' : p.status === 'active' ? undefined : STATUS_LABELS[p.status], value: { kind: 'project', path: p.path } }));
    const extra = (query: string): Choice<Pick>[] => {
      const out: Choice<Pick>[] = [];
      if (canCreate) {
        const exact = list.some((p) => foldText(p.title) === foldText(query));
        if (query && !exact) out.push({ label: `New project: ${query}`, icon: 'plus', note: 'Draft', value: { kind: 'new', name: query } });
        else if (!query) out.push({ label: 'New project…', icon: 'plus', note: 'Draft', value: { kind: 'new', name: '' } });
      }
      if (!query) out.push({ label: noneLabel, icon: 'circle-off', value: { kind: 'none' } });
      return out;
    };
    const picked = await pickOne(app, rows, placeholder, extra, 'use it');
    if (!picked) return null;
    if (picked.kind === 'none') return 'none';
    if (picked.kind === 'project') return { path: picked.path, isNew: false };
    const path = await this.newDraftProject(picked.name);
    return path ? { path, isNew: true } : null;
  }

  /* A project made on the fly starts as a draft, linked to the goal picked
     next (or none yet). */
  private async newDraftProject(name: string): Promise<string | null> {
    const objects = this.host.suite.objects();
    if (!has(objects, 'createObject')) return null;
    let title = name;
    if (!title) {
      /* Its name on a card beside the last place something was made here
         (1.6.0, ICOR-77); the project's own card goes where the caller puts
         it. */
      const at = this.lastPos ?? { x: this.canvas.x, y: this.canvas.y };
      const spot = freeSpot(at, CARD_SIZE, this.takenRects());
      title = (await this.titleOnCard(spot, CARD_SIZE, 'The project, in a few words'))?.title ?? '';
    }
    if (!title) return null;
    const pickGoal = async (): Promise<string | null> => (has(objects, 'pickNote') ? objects.pickNote({ type: 'goal', title: `Which goal does ${title} serve? Esc: none yet` }) : null);
    try {
      return await makeDraftProject(objects, title, pickGoal);
    } catch (error) {
      new Notice(`Could not create the project: ${errorText(error)}`);
      return null;
    }
  }

  /* ---------- placing cards and lines ---------- */

  private placeFile(path: string, pos: Point, size: { width: number; height: number }): CanvasNode | null {
    return this.placeFileAt(path, { x: pos.x - size.width / 2, y: pos.y - size.height / 2, ...size });
  }

  private placeFileAt(path: string, rect: CardRect): CanvasNode | null {
    if (this.disposed) return null;
    const file = this.host.app.vault.getFileByPath(path);
    if (!file) {
      new Notice(`Made ${basename(path)}, but could not find it to put on the canvas.`);
      return null;
    }
    const node = this.canvas.createFileNode({ pos: { x: rect.x, y: rect.y }, size: { width: rect.width, height: rect.height }, file, save: true, focus: false });
    this.host.log(`card placed: ${path}`);
    return node;
  }

  private rectOf(node: CanvasNode): CardRect {
    return { x: node.x, y: node.y, width: node.width, height: node.height };
  }

  /* Every card's rectangle but the ink's picture, for placement. */
  private takenRects(): CardRect[] {
    return [...this.canvas.nodes.values()].filter((n) => !isInkCard(n)).map((n) => this.rectOf(n));
  }

  private nodeForPath(path: string): CanvasNode | null {
    for (const node of this.canvas.nodes.values()) {
      if (nodeFile(node)?.path === path) return node;
    }
    return null;
  }

  /* A plain line, the canvas's own: through importData, as a paste. */
  private addEdge(from: CanvasNode, to: CanvasNode): void {
    if (this.disposed || this.canvas.readonly) return;
    this.canvas.importData({ nodes: [], edges: [{ id: newId(), fromNode: from.id, toNode: to.id }] }, false);
    this.canvas.requestSave();
  }

  /* ---------- cards ---------- */

  /* The project cards again, when there are any. */
  private refreshProjects(): void {
    if (this.disposed) return;
    for (const node of [...this.roots.keys()]) {
      if (node.nodeEl.hasClass('icor-canvases-typed-project')) this.decorate(node);
    }
  }

  private refreshProjectsSoon(): void {
    if (this.disposed) return;
    this.refreshSoon();
    if (!this.hasPlannerSignal()) this.refreshLater();
  }

  refreshAll(): void {
    if (this.disposed) return;
    for (const node of this.canvas.nodes.values()) this.decorate(node);
    for (const node of [...this.roots.keys()]) {
      if (!this.canvas.nodes.has(node.id)) this.strip(node);
    }
  }

  private strip(node: CanvasNode): void {
    this.roots.get(node)?.detach();
    this.roots.delete(node);
    node.nodeEl.removeClass(TYPED_CLASS, 'icor-canvases-typed-task', 'icor-canvases-typed-project', 'icor-canvases-typed-compact');
    node.nodeEl.setCssProps({ [TYPE_COLOR_VAR]: '' });
  }

  decorate(node: CanvasNode): void {
    if (this.disposed) return;
    this.cleanStoredLabel(node);
    const file = isFileNode(node) && !isInkCard(node) ? nodeFile(node) : null;
    const type = file && file.extension === 'md' && this.suiteForCards() ? this.typeOf(file) : null;
    if (!file || !type) {
      this.strip(node);
      return;
    }
    let root = this.roots.get(node);
    if (!root || root.parentElement !== node.nodeEl) {
      root?.detach();
      root = node.nodeEl.createDiv({ cls: ROOT_CLASS });
      for (const evt of ['pointerdown', 'click', 'dblclick'] as const) {
        root.addEventListener(
          evt,
          (e) => {
            if (targetElement(e.target)?.closest('.icor-canvases-object-check')) e.stopPropagation();
          },
          { signal: this.abort.signal },
        );
      }
      this.roots.set(node, root);
    }
    root.empty();
    const hex = this.typeColor(type);
    node.nodeEl.addClass(TYPED_CLASS);
    node.nodeEl.setCssProps({ [TYPE_COLOR_VAR]: hex });
    const isTask = type === TASK_TYPE;
    const isProject = isA(this.schema(), type, PROJECT_TYPE);
    const isCompact = !isTask && !isProject && COMPACT_TYPES.some((t) => isA(this.schema(), type, t));
    node.nodeEl.toggleClass('icor-canvases-typed-task', isTask);
    node.nodeEl.toggleClass('icor-canvases-typed-project', isProject);
    node.nodeEl.toggleClass('icor-canvases-typed-compact', isCompact);
    if (isTask) this.renderTask(root, file);
    else if (isProject) this.renderProject(root, file);
    else if (isCompact) this.renderCompact(root, file, type);
    else this.renderTypeChip(root, type);
  }

  /* Cards say what they are in a vault with a schema, or once Objects or
     the Planner is there. */
  private suiteForCards(): boolean {
    return this.schema() !== null || this.host.suite.objects() !== null || this.host.suite.planner() !== null;
  }

  private icon(type: string): string {
    return typeIcon(this.schema(), type);
  }

  private renderTypeChip(root: HTMLElement, type: string): void {
    root.removeClass('icor-canvases-object-full');
    const chip = root.createDiv({ cls: 'icor-canvases-object-chip' });
    setIcon(chip.createSpan({ cls: 'icor-canvases-object-icon' }), this.icon(type));
    chip.createSpan({ text: typeLabel(this.schema(), type) });
  }

  /* A routine, a habit or an AI routine (1.2.0): a compact card like a
     task's, its kind and rhythm on one dim line, its name as the title;
     the note itself opens from the card as any note does. */
  private renderCompact(root: HTMLElement, file: TFile, type: string): void {
    root.addClass('icor-canvases-object-full');
    const fm: unknown = this.host.app.metadataCache.getFileCache(file)?.frontmatter;
    const name = typeof fm === 'object' && fm !== null && typeof (fm as { name?: unknown }).name === 'string' ? ((fm as { name: string }).name.trim() || file.basename) : file.basename;
    root.createDiv({ cls: 'icor-canvases-object-title', text: name });
    const line = root.createDiv({ cls: 'icor-canvases-object-line' });
    setIcon(line.createSpan({ cls: 'icor-canvases-object-icon' }), this.icon(type));
    line.createSpan({ text: compactLine(COMPACT_TYPES.find((t) => isA(this.schema(), type, t)) ?? type, fm) || typeLabel(this.schema(), type) });
  }

  private check(parent: HTMLElement, task: Task): void {
    const planner = this.host.suite.planner();
    const box = parent.createEl('input', { cls: 'icor-canvases-object-check', type: 'checkbox' });
    box.checked = task.done;
    if (!has(planner, 'setTask') || this.canvas.readonly) {
      box.disabled = true;
      setTooltip(box, 'Ticking a task here needs ICOR Planner 1.3 or newer.', CHECK_TOOLTIP);
      return;
    }
    setTooltip(box, task.done ? 'Mark as not done' : 'Mark as done', CHECK_TOOLTIP);
    box.addEventListener(
      'change',
      () => {
        planner.setTask(task.path, { done: box.checked }).catch((error: unknown) => {
          box.checked = !box.checked;
          new Notice(`Could not change the task: ${errorText(error)}`);
        });
      },
      { signal: this.abort.signal },
    );
  }

  private renderTask(root: HTMLElement, file: TFile): void {
    root.addClass('icor-canvases-object-full');
    const task = taskFromFrontmatter(this.host.app.metadataCache.getFileCache(file)?.frontmatter, file.path, file.basename);
    if (!task) return;
    const head = root.createDiv({ cls: 'icor-canvases-object-head' });
    this.check(head, task);
    head.createDiv({ cls: ['icor-canvases-object-title', ...(task.done ? ['is-done'] : [])], text: task.title });
    const line = root.createDiv({ cls: 'icor-canvases-object-line' });
    setIcon(line.createSpan({ cls: 'icor-canvases-object-icon' }), this.icon(TASK_TYPE));
    line.createSpan({ text: taskLine(task, today()) });
    if (task.linkedNote) root.createDiv({ cls: 'icor-canvases-object-line', text: basename(task.linkedNote) });
  }

  private renderProject(root: HTMLElement, file: TFile): void {
    root.addClass('icor-canvases-object-full');
    const fm = this.host.app.metadataCache.getFileCache(file)?.frontmatter;
    const status = typeof fm?.status === 'string' ? fm.status : '';
    const head = root.createDiv({ cls: 'icor-canvases-object-line' });
    setIcon(head.createSpan({ cls: 'icor-canvases-object-icon' }), this.icon(PROJECT_TYPE));
    head.createSpan({ text: [typeLabel(this.schema(), PROJECT_TYPE), STATUS_LABELS[status]].filter(Boolean).join(' · ') });
    root.createDiv({ cls: 'icor-canvases-object-title', text: file.basename });
    const planner = this.host.suite.planner();
    if (!has(planner, 'projectTasks')) return;
    const list = root.createDiv({ cls: 'icor-canvases-object-tasks' });
    /* Current while the list is in this card's root, whether or not the
       canvas has mounted the card yet (1.2.2). */
    void fillProjectTasks((path) => planner.projectTasks(path), file.path, {
      current: () => !this.disposed && stillRendered(list, root),
      empty: (text) => list.createDiv({ cls: 'icor-canvases-object-line', text }),
      row: (task) => {
        const row = list.createDiv({ cls: ['icor-canvases-object-task', ...(task.done ? ['is-done'] : [])] });
        this.check(row, task);
        row.createSpan({ cls: 'icor-canvases-object-task-title', text: task.title });
      },
      more: (text) => list.createDiv({ cls: 'icor-canvases-object-line', text }),
      fail: () => list.detach(),
    }).catch(() => list.detach());
  }

  /* ---------- lines ---------- */

  private onPointerUp(evt: PointerEvent): void {
    const before = this.edgeSnapshot;
    this.edgeSnapshot = null;
    if (!before || this.disposed || this.canvas.readonly) return;
    const point = { x: evt.clientX, y: evt.clientY };
    this.canvas.wrapperEl.win.requestAnimationFrame(() => {
      if (this.disposed) return;
      for (const [id, edge] of this.canvas.edges) {
        if (before.has(id)) continue;
        const offers = this.offersFor(edge.from.node, edge.to.node);
        if (offers.length > 0) {
          this.offerMenu(offers).showAtPosition(point);
          return;
        }
      }
    });
  }

  private offersFor(a: CanvasNode, b: CanvasNode): LinkOffer[] {
    const fa = nodeFile(a);
    const fb = nodeFile(b);
    if (!fa || !fb || fa.extension !== 'md' || fb.extension !== 'md') return [];
    const objects = this.host.suite.objects();
    const planner = this.host.suite.planner();
    if (!objects && !planner) return [];
    const offers = linkOffers(this.schema(), { path: fa.path, type: this.typeOf(fa) }, { path: fb.path, type: this.typeOf(fb) }, has(planner, 'setTask'));
    return offers.map((offer) => {
      if (offer.kind !== 'field' || offer.many) return offer;
      const from = this.host.app.vault.getFileByPath(offer.from);
      const current: unknown = from ? this.host.app.metadataCache.getFileCache(from)?.frontmatter?.[offer.field] : null;
      const target = basename(offer.to);
      const now = typeof current === 'string' ? current.replace(/^\[\[|\]\]$/g, '').split('|')[0]?.split('/').pop() ?? '' : '';
      if (!now || now === target) return offer;
      return { ...offer, label: `${offer.label} (instead of ${now})` };
    });
  }

  private offerMenu(offers: LinkOffer[]): Menu {
    const menu = new Menu();
    densify(menu);
    for (const offer of offers) {
      menu.addItem((item) =>
        item
          .setTitle(offer.label)
          .setIcon('link')
          .onClick(() => void this.applyOffer(offer)),
      );
    }
    menu.addItem((item) => item.setTitle('Keep it a plain line').setIcon('minus'));
    return menu;
  }

  async applyOffer(offer: LinkOffer): Promise<void> {
    const { app, suite } = this.host;
    const file = (path: string): TFile | null => app.vault.getFileByPath(path);
    try {
      const done = await applyLink(suite, offer, {
        linkTo: (from, to) => {
          const target = file(to);
          return target ? `[[${app.metadataCache.fileToLinktext(target, from, true)}]]` : `[[${basename(to)}]]`;
        },
        update: async (path, change) => {
          const target = file(path);
          if (target) await app.fileManager.processFrontMatter(target, change);
        },
      });
      if (!done) return;
      const [from, to] = offer.kind === 'task-project' ? [offer.task, offer.project] : [offer.from, offer.to];
      new Notice(offer.kind === 'task-project' ? `Task linked to ${basename(to)}.` : `${basename(from)} now links to ${basename(to)}.`);
    } catch (error) {
      new Notice(`Could not link them: ${errorText(error)}`);
    }
  }

  /* The command: two selected cards, or one selected line. */
  async linkSelected(): Promise<void> {
    const selected = [...this.canvas.selection];
    let pair: [CanvasNode, CanvasNode] | null = null;
    if (selected.length === 1 && isEdge(selected[0])) pair = [selected[0].from.node, selected[0].to.node];
    else {
      const cards = selected.filter((s): s is CanvasNode => !isEdge(s));
      if (cards.length === 2 && cards[0] && cards[1]) pair = [cards[0], cards[1]];
    }
    if (!pair) {
      new Notice('Select two cards, or the line between them, then link them.');
      return;
    }
    const offers = this.offersFor(pair[0], pair[1]);
    if (offers.length === 0) {
      new Notice('These two cards have nothing to link: try a task and a project, or a project and a goal.');
      return;
    }
    const offer = offers.length === 1 ? offers[0] : await pickOne(this.host.app, offers.map((o) => ({ label: o.label, icon: 'link', value: o })), 'What does the line mean?', undefined, 'link');
    if (offer) await this.applyOffer(offer);
  }

  /* ---------- the canvas's project ---------- */

  async chooseCanvasProject(): Promise<void> {
    if (this.canvas.readonly) {
      new Notice(READONLY);
      return;
    }
    const current = readProject(this.canvas.data);
    const picked = await this.chooseProject('Which project is this canvas the plan for?', current ? 'No project: this canvas belongs to none' : 'No project');
    if (picked === null || this.disposed) return;
    this.setCanvasProject(picked === 'none' ? null : picked.path);
  }

  setCanvasProject(path: string | null): void {
    if (this.canvas.readonly) return;
    this.canvas.data = withProject(this.canvas.data, path);
    this.canvas.requestSave();
    this.renderChip();
    new Notice(path ? `This canvas is the plan for ${basename(path)}.` : 'This canvas belongs to no project now.');
  }

  renderChip(): void {
    if (this.disposed) return;
    const { canvas, chip } = this;
    if (chip.parentElement !== canvas.wrapperEl) canvas.wrapperEl.appendChild(chip);
    const project = readProject(canvas.data);
    chip.empty();
    chip.toggle(project !== null);
    if (!project) return;
    setIcon(chip.createSpan({ cls: 'icor-canvases-object-icon' }), 'folder-kanban');
    chip.createSpan({ text: `Plan for ${basename(project)}` });
    setTooltip(chip, 'Open the project in a new tab. Right-click to change it.', { placement: 'bottom' });
  }

  private projectMenu(): Menu {
    const menu = new Menu();
    densify(menu);
    menu.addItem((item) =>
      item
        .setTitle('Change the project…')
        .setIcon('folder-kanban')
        .onClick(() => void this.chooseCanvasProject()),
    );
    menu.addItem((item) =>
      item
        .setTitle('This canvas belongs to no project')
        .setIcon('circle-off')
        .onClick(() => this.setCanvasProject(null)),
    );
    return menu;
  }

  private async openProject(evt: MouseEvent): Promise<void> {
    evt.preventDefault();
    const project = readProject(this.canvas.data);
    const file = project ? this.host.app.vault.getFileByPath(project) : null;
    if (file) await openInNewTab(this.host.app, file);
    else if (project) new Notice(`${basename(project)} is not in the vault any more.`);
  }

  /* ---------- a step turned into something ---------- */

  stepOptions(node: CanvasNode): { target: StepTarget; label: string }[] {
    if (this.canvas.readonly || !isTextNode(node) || !hasUnknownData(node) || !isStepShape(readShape(node.unknownData).shape)) return [];
    return stepChoicesFor(this.host.suite, this.schema());
  }

  /* Core's card menu (a plain text card): what the step can become. */
  addStepMenuItems(menu: Menu, node: CanvasNode): void {
    for (const option of this.stepOptions(node)) {
      menu.addItem((item) =>
        item
          .setSection('canvas')
          .setTitle(option.label)
          .setIcon(stepIcon(option.target))
          .onClick(() => void this.turnStep(node, option.target)),
      );
    }
  }

  /* The shape bar's "Turn this step into…" button (1.2.0): the same
     choices as a menu under the button. Null when the card is no step or
     nothing can be made. */
  stepButton(node: CanvasNode): { label: string; open: (anchor: HTMLElement) => void } | null {
    if (!isTextNode(node) || !hasUnknownData(node) || readShape(node.unknownData).shape === 'card') return null;
    const options = this.stepOptions(node);
    if (options.length === 0) return null;
    return {
      label: TURN_INTO_LABEL,
      open: (anchor) => {
        const menu = new Menu();
        densify(menu);
        for (const option of options) {
          menu.addItem((item) =>
            item
              .setTitle(option.label)
              .setIcon(stepIcon(option.target))
              .onClick(() => void this.turnStep(node, option.target)),
          );
        }
        const r = anchor.getBoundingClientRect();
        menu.showAtPosition({ x: r.left, y: r.bottom + 4 });
      },
    };
  }

  /* A right-click on a shaped card (1.2.0): the plugin's own menu, so a
     step can be turned into something with the mouse. A plain text card
     keeps the canvas's menu, and so does a card being edited. */
  private onShapeContextMenu(evt: MouseEvent): void {
    if (this.disposed || evt.defaultPrevented) return;
    const node = nodeFromElement(this.canvas, evt.target);
    if (!node || !isTextNode(node) || !hasUnknownData(node) || readShape(node.unknownData).shape === 'card') return;
    if ((node as CanvasNode & { isEditing?: boolean }).isEditing) return;
    evt.preventDefault();
    evt.stopPropagation();
    const canvas = this.canvas;
    if (typeof canvas.selectOnly === 'function') canvas.selectOnly(node);
    const convert = (node as CanvasNode & { convertToFile?: () => void }).convertToFile;
    const entries = shapeMenuEntries({ steps: this.stepOptions(node), readonly: canvas.readonly, canConvert: typeof convert === 'function' });
    const menu = new Menu();
    densify(menu, { removeKey: true });
    for (const entry of entries) {
      menu.addItem((item) => {
        item
          .setSection(entry.section)
          .setTitle(entry.title)
          .setIcon(entry.icon)
          .onClick(() => this.runShapeAction(node, entry.action));
        if (entry.warning) item.setWarning(true);
      });
    }
    const shapes = this.host.shapes();
    if (shapes && !canvas.readonly) NodeShapes.addMenuItems(menu, node, shapes);
    menu.showAtMouseEvent(evt);
  }

  private runShapeAction(node: CanvasNode, action: ShapeAction): void {
    const canvas = this.canvas;
    if (action.kind === 'turn') void this.turnStep(node, action.target);
    else if (action.kind === 'edit') (node as CanvasNode & { startEditing?: () => void }).startEditing?.();
    else if (action.kind === 'zoom') {
      if (typeof canvas.selectOnly === 'function') canvas.selectOnly(node);
      if (typeof canvas.zoomToSelection === 'function') canvas.zoomToSelection();
    } else if (action.kind === 'convert') (node as CanvasNode & { convertToFile?: () => void }).convertToFile?.();
    else if (action.kind === 'remove' && typeof canvas.removeNode === 'function') {
      canvas.removeNode(node);
      canvas.requestSave();
    }
  }

  /* The selected step, for the command. */
  selectedStep(): CanvasNode | null {
    const selected = [...this.canvas.selection];
    const node = selected.length === 1 ? selected[0] : null;
    return node && !isEdge(node) && this.stepOptions(node).length > 0 ? node : null;
  }

  async turnSelectedStep(): Promise<void> {
    const node = this.selectedStep();
    if (!node) {
      new Notice('Select one step of the process first.');
      return;
    }
    const target = await pickOne(this.host.app, this.stepOptions(node).map((o) => ({ label: o.label, icon: stepIcon(o.target), value: o.target })), TURN_INTO_LABEL, undefined, 'make it');
    if (target) await this.turnStep(node, target);
  }

  /* The step's label as kept: no blank first line (1.2.0). A process
     shape made here is cleaned when its editing ends; an older one when
     it is used. */
  private cleanStep(node: CanvasNode): string {
    const n = node as CanvasNode & { text?: string; setText?: (t: string) => void };
    const text = typeof n.text === 'string' ? n.text : '';
    const clean = cleanLabel(text);
    if (clean !== text && typeof n.setText === 'function' && !this.canvas.readonly) {
      n.setText(clean);
      this.canvas.requestSave();
    }
    return clean;
  }

  /* A shaped card saved before 1.2.0 carries "\n" before its words: the
     first time the canvas loads it, the stored text is cleaned (1.2.1).
     Only shaped cards, never one being edited, never on a read-only
     canvas; the next load finds nothing to do. */
  private cleanStoredLabel(node: CanvasNode): void {
    if (this.canvas.readonly || !isTextNode(node) || !hasUnknownData(node)) return;
    const n = node as CanvasNode & { text?: string; setText?: (t: string) => void; isEditing?: boolean };
    if (n.isEditing === true || typeof n.setText !== 'function') return;
    const fixed = storedLabelFix(n.text, node.unknownData);
    if (fixed === null) return;
    n.setText(fixed);
    this.canvas.requestSave();
  }

  private cleanOnBlur(node: CanvasNode): void {
    const n = node as CanvasNode & { blur?: () => void };
    if (typeof n.blur !== 'function') return;
    const clean = (): void => {
      if (!this.disposed && this.owns(node)) this.cleanStep(node);
    };
    this.nodeRestores.push(
      around(n as { blur: () => void }, 'blur', (original) => {
        return function (this: CanvasNode) {
          original.call(this);
          clean();
        };
      }),
    );
  }

  /* The step's words become the title; the step card stays as it is, and
     the new card goes beside it on free space (under it first), with a
     line from the step. A routine and a habit take the defaults (1.6.0). */
  async turnStep(node: CanvasNode, target: StepTarget): Promise<void> {
    const title = stepTitle(this.cleanStep(node));
    if (target === 'task') {
      await this.createTask({ x: node.x, y: node.y }, { title, from: node });
      return;
    }
    const details: StepDetails = {};
    /* No dialog (1.6.0, ICOR-77): a routine starts in the morning, 07:00
       to 08:00, Monday to Friday; a habit every day from today, active.
       Both change later in their note. */
    if (target === 'routine') {
      const routine = defaultRoutine(title);
      if (!routine) return;
      details.routine = routine;
    } else if (target === 'habit') {
      const habit = defaultHabit(title, today());
      if (!habit) return;
      details.habit = habit;
    }
    let made: Awaited<ReturnType<typeof makeFromStep>> = null;
    try {
      made = await makeFromStep(this.host.suite, target, title, details);
    } catch (error) {
      new Notice(`Could not make it: ${errorText(error)}`);
      return;
    }
    if (!made || this.disposed) return;
    const size = target === 'routine' || target === 'habit' || target === 'ai-routine' ? COMPACT_CARD_SIZE : CARD_SIZE;
    const card = this.placeFileAt(made.path, placeNear(this.rectOf(node), size, this.takenRects()));
    if (card) this.addEdge(node, card);
    const notice = stepNotice(target, basename(made.path), made.byPlanner);
    if (notice) new Notice(notice);
  }
}
