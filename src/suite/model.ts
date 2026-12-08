/* The suite as data: what a canvas card is (a task, a project, a typed
 * note), what a line between two cards can mean, which canvas belongs to
 * which project, what the create menu offers. The schema, folders and
 * colours are the ICOR kit's (src/icor-kit). Pure: no Obsidian, no DOM, so
 * the tests drive it with a fake of each plugin's API. */
import { readBlobString, withBlobString } from '../canvas/format';
import type { CanvasFileData } from '../canvas/format';
import { SHAPE_KEY } from '../canvas/shapeModel';
import type { Shape } from '../canvas/shapeModel';
import { GOAL_TYPE, PROJECT_TYPE, TASK_TYPE, isA, typeIcon, typeLabel } from './types';
import type { KitSchema as Schema } from '../icor-kit';

export { GOAL_TYPE, PROJECT_TYPE, TASK_TYPE };

/* The blob member that names the project a canvas belongs to. */
export const PROJECT_KEY = 'project';

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/* A label inside a sentence: "project", but "Key Element" stays. */
export function inSentence(label: string): string {
  const words = label.split(' ');
  if (words.length > 1 && words.every((w) => /^[A-Z]/.test(w))) return label;
  return label.charAt(0).toLowerCase() + label.slice(1);
}

/* ---------- Tasks ---------- */

export interface Task {
  path: string;
  title: string;
  done: boolean;
  plannedDay: string | null;
  plannedHalf: 'am' | 'pm' | null;
  durationMinutes: number | null;
  due: string | null;
  linkedNote: string | null;
}

function wikiTarget(v: unknown): string | null {
  if (typeof v !== 'string' || !v.trim()) return null;
  const m = /^\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]$/.exec(v.trim());
  return (m?.[1] ?? v).trim() || null;
}

function titleFromBasename(basename: string): string {
  /* A hand-made task's file carries its id: "Order felt (manual-mx64-ab12cd)". */
  return basename.replace(/\s*\((?:manual|todoist|clickup|imap)-?[^)]*\)\s*$/i, '').trim() || basename;
}

/* A task as the Planner writes its note, read without the Planner: the
   card still shows what it is when the Planner is off. */
export function taskFromFrontmatter(fm: unknown, path: string, basename: string): Task | null {
  if (!isRecord(fm) || fm.type !== TASK_TYPE) return null;
  const minutes = Number(fm.duration_minutes);
  return {
    path,
    title: typeof fm.title === 'string' && fm.title.trim() ? fm.title.trim() : titleFromBasename(basename),
    done: fm.status === 'done' || fm.done_local === true,
    plannedDay: typeof fm.planned_day === 'string' && fm.planned_day ? fm.planned_day.slice(0, 10) : null,
    plannedHalf: fm.planned_half === 'am' || fm.planned_half === 'pm' ? fm.planned_half : null,
    durationMinutes: Number.isFinite(minutes) && minutes > 0 ? Math.round(minutes) : null,
    due: typeof fm.due === 'string' && fm.due ? fm.due.slice(0, 10) : null,
    linkedNote: wikiTarget(fm.linked_note),
  };
}

/* A task from the Planner's API, checked field by field. */
export function asTask(v: unknown): Task | null {
  if (!isRecord(v) || typeof v.path !== 'string') return null;
  const minutes = Number(v.durationMinutes);
  return {
    path: v.path,
    title: typeof v.title === 'string' ? v.title : v.path,
    done: v.done === true,
    plannedDay: typeof v.plannedDay === 'string' && v.plannedDay ? v.plannedDay.slice(0, 10) : null,
    plannedHalf: v.plannedHalf === 'am' || v.plannedHalf === 'pm' ? v.plannedHalf : null,
    durationMinutes: Number.isFinite(minutes) && minutes > 0 ? Math.round(minutes) : null,
    due: typeof v.due === 'string' && v.due ? v.due.slice(0, 10) : null,
    linkedNote: typeof v.linkedNote === 'string' && v.linkedNote ? v.linkedNote : null,
  };
}

/* 30 → "30 min", 90 → "1 h 30 min". */
export function minutesText(n: number | null): string {
  if (!n || n <= 0) return '';
  const h = Math.floor(n / 60);
  const m = n % 60;
  return [h ? `${h} h` : '', m ? `${m} min` : ''].filter(Boolean).join(' ');
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function dayNumber(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400000;
}

/* "Today", "Tomorrow", "Yesterday" or "Thu 4 Dec". */
export function dayText(iso: string, today: string): string {
  const d = dayNumber(iso);
  const t = dayNumber(today);
  if (d === null) return iso;
  if (t !== null && d === t) return 'Today';
  if (t !== null && d === t + 1) return 'Tomorrow';
  if (t !== null && d === t - 1) return 'Yesterday';
  const date = new Date(d * 86400000);
  return `${WEEKDAYS[date.getUTCDay()]} ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;
}

/* The task card's one dim line: when it is planned and how long it takes,
   "Not planned yet" when neither. */
export function taskLine(task: Task, today: string): string {
  const parts: string[] = [];
  if (task.plannedDay) {
    parts.push(dayText(task.plannedDay, today));
    if (task.plannedHalf) parts.push(task.plannedHalf === 'am' ? 'morning' : 'afternoon');
  }
  const time = minutesText(task.durationMinutes);
  if (time) parts.push(time);
  if (parts.length === 0 && task.due) parts.push(`due ${dayText(task.due, today)}`);
  return parts.length ? parts.join(' · ') : 'Not planned yet';
}

/* A project card's open tasks: the open ones, planned first, at most `max`,
   and how many more there are. */
export function openTasks(tasks: readonly Task[], max = 5): { shown: Task[]; more: number; total: number } {
  const open = tasks.filter((t) => !t.done);
  const sorted = [...open].sort((a, b) => (a.plannedDay ?? '9999').localeCompare(b.plannedDay ?? '9999') || a.title.localeCompare(b.title));
  return { shown: sorted.slice(0, max), more: Math.max(0, sorted.length - max), total: open.length };
}

/* ---------- 1.2.2: a project card's task list ---------- */

/* Where a project card's list of open tasks is written. */
export interface ProjectListView {
  /* False once a newer render of the card replaced this list. */
  current(): boolean;
  empty(text: string): void;
  row(task: Task): void;
  more(text: string): void;
  fail(): void;
}

/* The list is still the card's when it is still in the card's root. Not
   "is it in the document": a canvas builds its cards before it mounts
   them, so on first load the list is not in the document yet, and 1.2.1
   left it empty until a change (the regression of the 1.2.1 app check). */
export function stillRendered(list: { parentElement: unknown }, root: unknown): boolean {
  return list.parentElement === root;
}

/* Fills a project card's list from the Planner's projectTasks: its open
   tasks, planned first, five at most, or "No open tasks". */
export async function fillProjectTasks(projectTasks: (path: string) => unknown, path: string, view: ProjectListView): Promise<'filled' | 'empty' | 'stale' | 'failed'> {
  let raw: unknown;
  try {
    raw = await projectTasks(path);
  } catch {
    view.fail();
    return 'failed';
  }
  if (!view.current()) return 'stale';
  const tasks = (Array.isArray(raw) ? raw : []).map(asTask).filter((t): t is Task => t !== null);
  const { shown, more, total } = openTasks(tasks);
  if (total === 0) {
    view.empty('No open tasks');
    return 'empty';
  }
  for (const task of shown) view.row(task);
  if (more > 0) view.more(`and ${more} more`);
  return 'filled';
}

/* ---------- Lines between cards ---------- */

export interface Card {
  path: string;
  type: string | null;
}

export type LinkOffer =
  | { kind: 'task-project'; label: string; task: string; project: string }
  | { kind: 'field'; label: string; from: string; field: string; to: string; many: boolean };

/* What a line between two cards can mean, both directions: a task to a
   project is the Planner's link; any other pair is a link field the
   schema gives one card's type to the other's. Empty when nothing fits. */
export function linkOffers(schema: Schema | null, a: Card, b: Card, canLinkTask: boolean): LinkOffer[] {
  if (a.path === b.path) return [];
  const out: LinkOffer[] = [];
  for (const [x, y] of [[a, b], [b, a]] as const) {
    if (x.type === TASK_TYPE && isA(schema, y.type, PROJECT_TYPE)) {
      if (canLinkTask) out.push({ kind: 'task-project', label: 'Link this task to the project', task: x.path, project: y.path });
      return out;
    }
  }
  if (!schema) return out;
  for (const [x, y] of [[a, b], [b, a]] as const) {
    const spec = x.type ? schema.types[x.type] : undefined;
    if (!spec?.links || !y.type) continue;
    for (const [field, link] of Object.entries(spec.links)) {
      if (!isRecord(link) || typeof link.to !== 'string' || !isA(schema, y.type, link.to)) continue;
      const label =
        isA(schema, x.type, PROJECT_TYPE) && link.to === GOAL_TYPE
          ? 'This project serves this goal'
          : `Link this ${inSentence(typeLabel(schema, x.type ?? ''))} to the ${inSentence(typeLabel(schema, link.to))}`;
      out.push({ kind: 'field', label, from: x.path, field, to: y.path, many: link.many === true });
    }
  }
  return out;
}

/* A link field's new value: one link, or the list with the link added
   once. Never drops what was there in a many-field. */
export function withLink(current: unknown, link: string, many: boolean): string | string[] {
  if (!many) return link;
  const list = Array.isArray(current) ? current.filter((v): v is string => typeof v === 'string') : typeof current === 'string' && current ? [current] : [];
  return list.includes(link) ? list : [...list, link];
}

/* ---------- The canvas's project ---------- */

/* The project this canvas belongs to: `metadata.icorCanvases.project`, a
   vault path, or null. */
export function readProject(data: unknown): string | null {
  return readBlobString(data, PROJECT_KEY);
}

/* A new top-level object with the project set (or removed with null); the
   ink and every other member stay (format.ts, withBlobString). */
export function withProject(data: CanvasFileData, project: string | null): CanvasFileData {
  return withBlobString(data, PROJECT_KEY, project);
}

/* ---------- The create menu ---------- */

export type ProcessRole = 'start' | 'step' | 'decision' | 'end';

/* Process shapes are the text card shapes under process names. Sizes on
   the 8 px grid (1.8.0): a step holds two lines of 15 px words with 12 px
   of room, a decision two short lines inside its diamond, a start and an
   end one line inside their ellipse. */
export const PROCESS_SHAPES: Readonly<Record<ProcessRole, { shape: Shape; label: string; text: string; width: number; height: number }>> = {
  start: { shape: 'ellipse', label: 'Start', text: 'Start', width: 160, height: 80 },
  step: { shape: 'rounded', label: 'Step', text: '', width: 240, height: 96 },
  decision: { shape: 'diamond', label: 'Decision', text: '', width: 280, height: 200 },
  end: { shape: 'ellipse', label: 'End', text: 'End', width: 160, height: 80 },
};

export const PROCESS_ROLES: readonly ProcessRole[] = ['start', 'step', 'decision', 'end'];

/* A text card counts as a step unless its shape says start, end or
   decision. */
export function isStepShape(shape: Shape): boolean {
  return shape !== 'ellipse' && shape !== 'circle' && shape !== 'diamond';
}

export type CreateChoice =
  | { kind: 'text'; label: string; icon: string }
  | { kind: 'task'; label: string; icon: string }
  | { kind: 'type'; type: string; label: string; icon: string }
  | { kind: 'other'; label: string; icon: string }
  | { kind: 'process'; role: ProcessRole; label: string; icon: string };

/* The types the menu names by themselves, in this order, when the schema
   has them; the rest are under "Something else…". */
export const QUICK_TYPES: readonly string[] = ['note', 'project', 'goal', 'person', 'topic'];

export interface Capabilities {
  /* Planner's addTask. */
  task: boolean;
  /* Objects can make a note of a type. */
  objects: boolean;
  /* Objects' own chooser of every type. */
  chooser: boolean;
}

/* What "Create here…" offers, in order: a plain text card first (what a
   double-click always made), a task, the common types, every other type,
   then the process shapes. */
export function createChoices(schema: Schema | null, can: Capabilities): CreateChoice[] {
  const out: CreateChoice[] = [{ kind: 'text', label: 'Text card', icon: 'type' }];
  if (can.task) out.push({ kind: 'task', label: 'Task', icon: typeIcon(schema, TASK_TYPE) });
  if (can.objects && schema) {
    for (const type of QUICK_TYPES) {
      const spec = schema.types[type];
      if (spec) out.push({ kind: 'type', type, label: typeLabel(schema, type), icon: typeIcon(schema, type) });
    }
  }
  if (can.chooser) out.push({ kind: 'other', label: 'Something else…', icon: 'shapes' });
  for (const role of PROCESS_ROLES) {
    out.push({ kind: 'process', role, label: `Process: ${PROCESS_SHAPES[role].label.toLowerCase()}`, icon: role === 'decision' ? 'diamond' : role === 'step' ? 'square' : 'circle' });
  }
  return out;
}

/* ---------- A step turned into something ---------- */

export type StepTarget = 'task' | 'routine' | 'habit' | 'ai-routine';

export interface StepCapabilities {
  task: boolean;
  routine: boolean;
  /* The Planner owns habits (api.newHabit); Objects makes one from the
     schema when the Planner cannot. */
  habit?: boolean;
  /* Types Objects can make, from the schema. */
  types: readonly string[];
}

export function stepTargets(can: StepCapabilities): { target: StepTarget; label: string }[] {
  const out: { target: StepTarget; label: string }[] = [];
  if (can.task) out.push({ target: 'task', label: 'Turn this step into a task' });
  if (can.routine) out.push({ target: 'routine', label: 'Turn this step into a routine' });
  if (can.habit || can.types.includes('habit')) out.push({ target: 'habit', label: 'Turn this step into a habit' });
  if (can.types.includes('ai-routine')) out.push({ target: 'ai-routine', label: 'Turn this step into an AI routine' });
  return out;
}

/* ---------- Placement ---------- */

export interface CardRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/* A card of this size centred on a point. */
export function centredAt(point: { x: number; y: number }, size: { width: number; height: number }): CardRect {
  return { x: Math.round(point.x - size.width / 2), y: Math.round(point.y - size.height / 2), width: size.width, height: size.height };
}

/* Where a card that belongs to another goes: to its right, a gap apart. */
export function beside(rect: CardRect, size: { width: number; height: number }, gap = 80): CardRect {
  return { x: rect.x + rect.width + gap, y: Math.round(rect.y + rect.height / 2 - size.height / 2), width: size.width, height: size.height };
}

/* Where a card made from a step goes: under it, a gap apart. */
export function below(rect: CardRect, size: { width: number; height: number }, gap = 60): CardRect {
  return { x: Math.round(rect.x + rect.width / 2 - size.width / 2), y: rect.y + rect.height + gap, width: size.width, height: size.height };
}

/* The first spot near `centre` where a card of this size overlaps none of
   `taken`, looked for ring by ring on a grid; the centre itself when the
   canvas is crowded all round. For the keyboard, which has no pointer to
   say where. */
export function freeSpot(centre: { x: number; y: number }, size: { width: number; height: number }, taken: readonly CardRect[], step = 40, rings = 12): { x: number; y: number } {
  const clear = (x: number, y: number): boolean => {
    const r = centredAt({ x, y }, size);
    return taken.every((t) => r.x + r.width <= t.x || t.x + t.width <= r.x || r.y + r.height <= t.y || t.y + t.height <= r.y);
  };
  if (clear(centre.x, centre.y)) return centre;
  for (let ring = 1; ring <= rings; ring++) {
    const d = ring * step;
    for (let i = -ring; i <= ring; i++) {
      for (const [dx, dy] of [[i * step, -d], [d, i * step], [-i * step, d], [-d, -i * step]] as const) {
        if (clear(centre.x + dx, centre.y + dy)) return { x: centre.x + dx, y: centre.y + dy };
      }
    }
  }
  return centre;
}

export const CARD_SIZE = { width: 300, height: 180 };
export const TASK_CARD_SIZE = { width: 280, height: 110 };

/* ---------- 1.2.0: placing a card beside another, on free space ---------- */

function overlaps(a: CardRect, b: CardRect, margin: number): boolean {
  return !(a.x + a.width + margin <= b.x || b.x + b.width + margin <= a.x || a.y + a.height + margin <= b.y || b.y + b.height + margin <= a.y);
}

/* Where a card made from `anchor` goes: under it, else to its right, its
   left or above it (or in the `order` given), a gap apart, on the first spot no card in `taken`
   covers; further down when all four are taken; the nearest free spot
   around "under it" on a crowded canvas. Never on top of another card. */
export type Side = 'below' | 'right' | 'left' | 'above';

export function placeNear(anchor: CardRect, size: { width: number; height: number }, taken: readonly CardRect[], gap = 60, order: readonly Side[] = ['below', 'right', 'left', 'above']): CardRect {
  const margin = Math.round(gap / 3);
  const others = taken.filter((t) => !(t.x === anchor.x && t.y === anchor.y && t.width === anchor.width && t.height === anchor.height));
  const free = (r: CardRect): boolean => others.every((t) => !overlaps(r, t, margin));
  const under = below(anchor, size, gap);
  const right = beside(anchor, size, gap);
  const left: CardRect = { x: anchor.x - gap - size.width, y: right.y, width: size.width, height: size.height };
  const above: CardRect = { x: under.x, y: anchor.y - gap - size.height, width: size.width, height: size.height };
  const sides: Record<Side, CardRect> = { below: under, right, left, above };
  for (const side of order) if (free(sides[side])) return sides[side];
  for (let k = 1; k <= 8; k++) {
    const r = { ...under, y: under.y + k * (size.height + gap) };
    if (free(r)) return r;
  }
  const spot = freeSpot({ x: under.x + size.width / 2, y: under.y + size.height / 2 }, size, others.map((t) => ({ x: t.x - margin, y: t.y - margin, width: t.width + 2 * margin, height: t.height + 2 * margin })));
  return centredAt(spot, size);
}

/* ---------- 1.2.0: a step's words ---------- */

/* A shape's label as it is kept: no blank lines before it, no space after
   it. The words themselves stay as written. */
export function cleanLabel(text: string): string {
  return text.trim();
}

/* The label a shaped text card should be saved with, when the one it
   carries is not clean; null when there is nothing to do (1.2.1). Only a
   card with the plugin's shape key (`icorShape`) is touched: a plain text
   card keeps every newline its writer put there. Steps made before 1.2.0
   were saved as "\nMeasure the shed"; the first load cleans them once. */
export function storedLabelFix(text: unknown, data: unknown): string | null {
  if (typeof text !== 'string' || typeof data !== 'object' || data === null) return null;
  if (typeof (data as Record<string, unknown>)[SHAPE_KEY] !== 'string') return null;
  const clean = cleanLabel(text);
  return clean === text ? null : clean;
}

/* The title a step gives what is made from it: its first line, trimmed. */
export function stepTitle(text: string, fallback = 'Step'): string {
  const line = cleanLabel(text)
    .split('\n')
    .map((l) => l.replace(/^\s*(#{1,6}\s+|[-*+]\s+(\[[ xX]\]\s+)?|\d+[.)]\s+|>\s+)/, '').replace(/[*_`~]/g, '').trim())
    .find((l) => l.length > 0);
  if (!line) return fallback;
  return line.length <= 120 ? line : `${line.slice(0, 119).trimEnd()}…`;
}

/* ---------- 1.2.0: a routine or a habit, asked for ---------- */

export const ROUTINE_TYPE = 'planner-routine';
export const HABIT_TYPE = 'habit';
export const AI_ROUTINE_TYPE = 'ai-routine';

export type RoutineKind = 'morning' | 'afternoon' | 'evening';
export const ROUTINE_KINDS: readonly RoutineKind[] = ['morning', 'afternoon', 'evening'];
/* The Planner's own defaults for New routine, shown in the dialog. */
export const ROUTINE_TIMES: Readonly<Record<RoutineKind, { start: string; end: string }>> = {
  morning: { start: '06:30', end: '07:30' },
  afternoon: { start: '13:00', end: '13:30' },
  evening: { start: '21:00', end: '21:45' },
};
export const WEEKDAY_CODES = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Weekday = (typeof WEEKDAY_CODES)[number];
export const WEEKDAY_LABELS: Readonly<Record<Weekday, string>> = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' };
export const WORKDAYS: readonly Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri'];

export type HabitCadence = 'daily' | 'weekdays' | 'weekly' | 'monthly';
export const HABIT_CADENCES: readonly HabitCadence[] = ['daily', 'weekdays', 'weekly', 'monthly'];

export interface RoutineForm {
  name: string;
  kind: RoutineKind;
  start: string;
  end: string;
  days: readonly string[];
}

export interface RoutineRequest {
  name: string;
  title: string;
  routineType: RoutineKind;
  start: string;
  end: string;
  weekdays: Weekday[];
  steps: string[];
  source: string;
}

function hm(v: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(v.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h <= 23 && min <= 59 ? h * 60 + min : null;
}

function pad(v: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(v.trim());
  return m ? `${(m[1] ?? '').padStart(2, '0')}:${m[2] ?? '00'}` : v.trim();
}

function weekdaysOf(days: readonly string[]): Weekday[] {
  return WEEKDAY_CODES.filter((d) => days.includes(d));
}

/* What the routine dialog asks the Planner for, or what is wrong, in
   plain words. Its one step is the step's own words, no placeholder. */
export function routineRequest(form: RoutineForm): { ok: true; request: RoutineRequest } | { ok: false; error: string } {
  const name = form.name.trim();
  if (!name) return { ok: false, error: 'Give the routine a name.' };
  if (!ROUTINE_KINDS.includes(form.kind)) return { ok: false, error: 'Pick morning, afternoon or evening.' };
  const start = hm(form.start);
  const end = hm(form.end);
  if (start === null || end === null) return { ok: false, error: 'Times are hours and minutes, like 06:30.' };
  if (end <= start) return { ok: false, error: 'The routine ends after it starts.' };
  const weekdays = weekdaysOf(form.days);
  if (weekdays.length === 0) return { ok: false, error: 'Pick at least one day.' };
  return { ok: true, request: { name, title: name, routineType: form.kind, start: pad(form.start), end: pad(form.end), weekdays, steps: [name], source: 'canvases' } };
}

export interface HabitForm {
  name: string;
  cadence: HabitCadence;
  days: readonly string[];
  monthDay: number | null;
}

export interface HabitRequest {
  name: string;
  title: string;
  cadence: HabitCadence;
  cadenceDays?: Weekday[];
  monthDay?: number;
  /* The day it starts, YYYY-MM-DD (1.6.0). */
  start?: string;
  /* active (1.6.0). */
  status?: string;
  source: string;
}

export function habitRequest(form: HabitForm): { ok: true; request: HabitRequest } | { ok: false; error: string } {
  const name = form.name.trim();
  if (!name) return { ok: false, error: 'Give the habit a name.' };
  if (!HABIT_CADENCES.includes(form.cadence)) return { ok: false, error: 'Pick how often: daily, on weekdays, weekly or monthly.' };
  const request: HabitRequest = { name, title: name, cadence: form.cadence, source: 'canvases' };
  if (form.cadence === 'weekly') {
    const days = weekdaysOf(form.days);
    if (days.length === 0) return { ok: false, error: 'Pick at least one day.' };
    request.cadenceDays = days;
  }
  if (form.cadence === 'monthly') {
    const day = form.monthDay;
    if (day === null || !Number.isInteger(day) || day < 1 || day > 28) return { ok: false, error: 'The day of the month is 1 to 28.' };
    request.monthDay = day;
  }
  return { ok: true, request };
}

/* ---------- 1.6.0: no dialog, the defaults (ICOR-77) ---------- */

/* A routine from a step, as the Planner's New routine started one: in the
   morning, 07:00 to 08:00, Monday to Friday. Changed later in its note. */
export const DEFAULT_ROUTINE = { kind: 'morning', start: '07:00', end: '08:00', days: WORKDAYS } as const;

export function defaultRoutine(name: string): RoutineRequest | null {
  const r = routineRequest({ name, kind: DEFAULT_ROUTINE.kind, start: DEFAULT_ROUTINE.start, end: DEFAULT_ROUTINE.end, days: DEFAULT_ROUTINE.days });
  return r.ok ? r.request : null;
}

/* A habit from a step, as the Planner's New habit started one: every day,
   from today, active. */
export function defaultHabit(name: string, today: string): HabitRequest | null {
  const r = habitRequest({ name, cadence: 'daily', days: [], monthDay: null });
  return r.ok ? { ...r.request, start: today, status: 'active' } : null;
}

/* ---------- 1.2.0: compact cards for routines, habits, AI routines ---------- */

/* "Mon to Fri", "Every day", "Weekends", or "Mon, Wed, Fri". */
export function daysText(days: unknown): string {
  const list = weekdaysOf(Array.isArray(days) ? days.map((d) => String(d).toLowerCase().slice(0, 3)) : []);
  if (list.length === 7) return 'Every day';
  if (list.length === 5 && WORKDAYS.every((d) => list.includes(d))) return 'Mon to Fri';
  if (list.length === 2 && list.includes('sat') && list.includes('sun')) return 'Weekends';
  return list.map((d) => WEEKDAY_LABELS[d]).join(', ');
}

function capital(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function isOff(v: unknown): boolean {
  return v === false || v === 'false';
}

/* The compact card's one dim line, from the note's properties: what it
   is, when, and "Off" when it does not run. */
export function compactLine(type: string, fm: unknown): string {
  const f = isRecord(fm) ? fm : {};
  if (type === ROUTINE_TYPE) {
    const kind = typeof f.routine_type === 'string' && f.routine_type ? `${capital(f.routine_type)} routine` : 'Routine';
    const time = typeof f.start === 'string' && typeof f.end === 'string' && f.start && f.end ? `${f.start} to ${f.end}` : '';
    return [kind, time, daysText(f.weekdays), isOff(f.active) ? 'Off' : ''].filter(Boolean).join(' · ');
  }
  if (type === HABIT_TYPE) {
    const cadence = typeof f.cadence === 'string' ? f.cadence : '';
    const when =
      cadence === 'weekly' ? `Weekly: ${daysText(f.cadence_days) || 'no day yet'}` : cadence === 'monthly' ? `Monthly, day ${typeof f.month_day === 'number' || typeof f.month_day === 'string' ? f.month_day : 1}` : cadence === 'weekdays' ? 'Mon to Fri' : cadence === 'daily' ? 'Daily' : '';
    const status = f.status === 'paused' ? 'Paused' : f.status === 'abandoned' ? 'Stopped' : '';
    return ['Habit', when, status].filter(Boolean).join(' · ');
  }
  if (type === AI_ROUTINE_TYPE) {
    const schedule = typeof f.schedule === 'string' && f.schedule.trim() ? f.schedule.trim() : 'No time yet';
    return ['AI routine', schedule, f.enabled === true || f.enabled === 'true' ? 'On' : 'Off'].join(' · ');
  }
  return '';
}

/* The types shown as a compact card, like tasks and projects. */
export const COMPACT_TYPES: readonly string[] = [ROUTINE_TYPE, HABIT_TYPE, AI_ROUTINE_TYPE];
export const COMPACT_CARD_SIZE = { width: 300, height: 104 };

/* ---------- 1.2.0: one notice per step made ---------- */

/* The canvas's own notice for a thing made from a step, or null when the
   plugin that made it already said so (the Planner announces every
   routine and habit it makes). */
export function stepNotice(target: StepTarget, title: string, madeByPlanner: boolean): string | null {
  if (madeByPlanner) return null;
  if (target === 'ai-routine') return `AI routine "${title}" made from this step. It is off until you give it a time and turn it on.`;
  return `"${title}" made from this step.`;
}
