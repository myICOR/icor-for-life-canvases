/* The one door to the other ICOR for Life plugins. Each publishes a small
 * API as `api` on its plugin object (the suite contract of 2 Dec 2026);
 * this file is the only place the plugin reaches for another plugin, and
 * every method is feature-detected: a plugin that is off, missing or too
 * old to have a method simply leaves the feature that needs it out. No
 * Canvases feature requires another plugin, and nothing it writes needs
 * one to be read. */
import type { App, TFile } from 'obsidian';

export const OBJECTS_ID = 'icor-for-life-objects';
export const PLANNER_ID = 'icor-for-life-planner';

export interface TypeColor {
  key?: string;
  hex?: string;
  /* A CSS value that follows the theme (Objects 1.3.0 on). */
  color?: string;
  textVar?: string;
}

/* ICOR Objects, as far as Canvases uses it. Every member optional. */
export interface ObjectsApi {
  version?: string;
  schema?: () => unknown;
  typeColor?: (type: string) => TypeColor | null | undefined;
  typeOf?: (file: TFile | string) => string | null;
  createObject?: (type: string, o: { title: string; fields?: Record<string, unknown>; links?: Record<string, string[]>; body?: string }) => Promise<string>;
  chooseAndCreate?: (o: { title?: string; allowedTypes?: string[]; context?: string }) => Promise<{ type: string; path: string } | null>;
  pickNote?: (o: { type: string; title: string }) => Promise<string | null>;
  /* Objects 1.18 (ICOR-77): makes the note at once; `open: false` opens no
     tab, so the canvas keeps the focus. Resolves with the path. */
  createInstant?: (type: string, o: { title?: string; links?: Record<string, string[]>; values?: Record<string, unknown>; body?: string; open?: 'tab' | 'here' | false }) => Promise<string>;
  /* Not in the first contract; used when it is there. */
  addLink?: (path: string, field: string, target: string) => Promise<void>;
}

export interface TaskRequest {
  title: string;
  when?: string;
  linkedNote?: string;
  durationMinutes?: number;
  source?: string;
}

export interface ParsedTask {
  title: string;
  when: string | null;
  durationMinutes: number | null;
}

export interface ProjectSummary {
  path: string;
  title: string;
  status: string;
}

/* ICOR Planner, as far as Canvases uses it. Every member optional. */
export interface PlannerApi {
  version?: string;
  addTask?: (t: TaskRequest) => Promise<{ path: string }>;
  parse?: (text: string) => ParsedTask;
  setTask?: (path: string, patch: { done?: boolean; linkedNote?: string; title?: string }) => Promise<void>;
  projectTasks?: (path: string) => unknown[];
  projects?: (o?: { status?: string }) => ProjectSummary[];
  /* Not in the first contract; used when they are there. */
  /* Planner 1.4.1: { name (or title), routineType, start, end, weekdays,
     steps }; what is not given is New routine's default. */
  addRoutine?: (o: { title: string; name?: string; routineType?: string; start?: string; end?: string; weekdays?: string[]; steps?: string[]; source?: string }) => Promise<{ path: string }>;
  newHabit?: (o: { title: string; name?: string; cadence?: string; cadenceDays?: string[]; monthDay?: number; start?: string; status?: string; source?: string }) => Promise<{ path: string } | string | null>;
  /* Planner 1.6.0: told when its tasks or projects change. What it hands
     back to stop listening is read as it comes (a function, an object
     with off/unsubscribe, or a ref for offChange/offref). */
  onChange?: (callback: () => void) => unknown;
  offChange?: (ref: unknown) => void;
  offref?: (ref: unknown) => void;
}

/* The workspace event a Planner without api.onChange may trigger instead. */
export const PLANNER_CHANGED_EVENT = 'icor-planner:changed';

/* Listens to the Planner's change signal when it has one (1.2.1): the
   function that stops listening, or null when there is no signal and the
   caller keeps its own retry. Never throws. */
export function listenToPlanner(planner: PlannerApi | null, callback: () => void): (() => void) | null {
  if (!has(planner, 'onChange')) return null;
  let ref: unknown;
  try {
    ref = planner.onChange(callback);
  } catch {
    return null;
  }
  const quietly = (stop: () => void) => (): void => {
    try {
      stop();
    } catch {
      /* the Planner is gone already */
    }
  };
  if (typeof ref === 'function') return quietly(() => (ref as () => void)());
  if (typeof ref === 'object' && ref !== null) {
    const r = ref as Record<string, unknown>;
    for (const key of ['off', 'unsubscribe', 'unload', 'dispose']) {
      const stop = r[key];
      if (typeof stop === 'function') return quietly(() => (stop as () => void).call(ref));
    }
  }
  if (has(planner, 'offChange')) return quietly(() => planner.offChange(ref ?? callback));
  if (has(planner, 'offref') && ref !== undefined) return quietly(() => planner.offref(ref));
  /* Nothing to stop it with: the caller ignores calls after it is done. */
  return () => undefined;
}

/* Where a caller finds the plugins: Obsidian's plugin manager. Not in the
   public typings; read as a plain record and checked. */
interface PluginHost {
  plugins?: { plugins?: Record<string, { api?: unknown } | undefined> };
}

function apiOf(app: App, id: string): Record<string, unknown> | null {
  const api = (app as unknown as PluginHost).plugins?.plugins?.[id]?.api;
  return typeof api === 'object' && api !== null ? (api as Record<string, unknown>) : null;
}

/* Lets a test hand in fakes instead of the real plugins. */
export interface Suite {
  objects(): ObjectsApi | null;
  planner(): PlannerApi | null;
}

export function suiteOf(app: App): Suite {
  return {
    objects: (): ObjectsApi | null => apiOf(app, OBJECTS_ID),
    planner: (): PlannerApi | null => apiOf(app, PLANNER_ID),
  };
}

export function has<T extends object, K extends keyof T>(api: T | null | undefined, key: K): api is T & Required<Pick<T, K>> {
  return !!api && typeof api[key] === 'function';
}
