/* What the canvas asks the other plugins to do, as plain steps over their
 * APIs: make a task (linked to its project), make a draft project, make
 * something from a process step, link two notes, and what the menus can
 * offer. No Obsidian and no DOM: the canvas hands in the plugins' APIs and
 * the dialogs, so the tests run every flow against small fakes. Every
 * method is feature-detected; a missing one leaves its step out. */
import { has } from './apis';
import type { ObjectsApi, PlannerApi, Suite } from './apis';
import { AI_ROUTINE_TYPE, PROJECT_TYPE, createChoices, stepTargets, withLink } from './model';
import type { CreateChoice, HabitRequest, LinkOffer, RoutineRequest, StepTarget } from './model';
import type { KitSchema as Schema } from '../icor-kit';

/* What the create menu offers with the plugins that are there. */
export function choicesFor(suite: Suite, schema: Schema | null): CreateChoice[] {
  const objects = suite.objects();
  return createChoices(schema, {
    task: has(suite.planner(), 'addTask'),
    objects: has(objects, 'createObject') || has(objects, 'chooseAndCreate'),
    chooser: has(objects, 'chooseAndCreate'),
  });
}

/* What a step can become with the plugins that are there. */
export function stepChoicesFor(suite: Suite, schema: Schema | null): { target: StepTarget; label: string }[] {
  const planner = suite.planner();
  const objects = suite.objects();
  const types = has(objects, 'createObject') ? Object.keys(schema?.types ?? {}) : [];
  return stepTargets({ task: has(planner, 'addTask'), routine: has(planner, 'addRoutine'), habit: has(planner, 'newHabit'), types });
}

export interface ParsedWords {
  title: string;
  when: string | null;
  durationMinutes: number | null;
}

/* The task's words as the Planner reads them, or as they are. */
export function parseWords(planner: PlannerApi | null, words: string): ParsedWords {
  if (has(planner, 'parse')) {
    try {
      const p = planner.parse(words);
      if (p && typeof p.title === 'string') {
        const minutes = typeof p.durationMinutes === 'number' && p.durationMinutes > 0 ? Math.round(p.durationMinutes) : null;
        return { title: p.title.trim() || words, when: p.when ?? null, durationMinutes: minutes };
      }
    } catch {
      /* the words as they are */
    }
  }
  return { title: words, when: null, durationMinutes: null };
}

export type ProjectPick = { path: string; isNew: boolean } | 'none' | null;

export interface MadeTask {
  path: string;
  project: { path: string; isNew: boolean } | null;
}

/* A task: the words, then the project (null or 'none' make it without
   one), then the Planner's addTask with the project as its linked note. */
export async function makeTask(planner: PlannerApi | null, words: string, chooseProject: () => Promise<ProjectPick>): Promise<MadeTask | null> {
  if (!has(planner, 'addTask') || !words.trim()) return null;
  const parsed = parseWords(planner, words.trim());
  const pick = await chooseProject();
  const project = pick && pick !== 'none' ? pick : null;
  const { path } = await planner.addTask({
    title: parsed.title,
    ...(parsed.when ? { when: parsed.when } : {}),
    ...(parsed.durationMinutes ? { durationMinutes: parsed.durationMinutes } : {}),
    ...(project ? { linkedNote: project.path } : {}),
    source: 'canvases',
  });
  return { path, project };
}

/* A project made on the fly: a draft, linked to the goal picked (or none
   yet). Null when Objects cannot make notes or no name was given. */
export async function makeDraftProject(objects: ObjectsApi | null, title: string | null, pickGoal: () => Promise<string | null>): Promise<string | null> {
  if (!has(objects, 'createObject') || !title?.trim()) return null;
  let goal: string | null = null;
  try {
    goal = await pickGoal();
  } catch {
    goal = null;
  }
  return objects.createObject(PROJECT_TYPE, { title: title.trim(), fields: { status: 'draft' }, ...(goal ? { links: { goal: [goal] } } : {}) });
}

/* What the member chose for a routine or a habit (the dialog's answer);
   null when the dialog was closed, and then nothing is made. */
export interface StepDetails {
  routine?: RoutineRequest;
  habit?: HabitRequest;
}

export interface MadeFromStep {
  path: string;
  /* The Planner made it, and its own notice already said so. */
  byPlanner: boolean;
}

/* A step of a process map made into something; the step's words are its
   title. A task goes through `makeTask` (it asks for a project). A routine
   and a habit are made only with what the member chose (1.2.0): never a
   routine on days and times nobody picked. An AI routine is made off, with
   no time, until the member gives it one. */
export async function makeFromStep(suite: Suite, target: Exclude<StepTarget, 'task'>, title: string, details: StepDetails = {}): Promise<MadeFromStep | null> {
  const planner = suite.planner();
  const objects = suite.objects();
  if (target === 'routine') {
    if (!has(planner, 'addRoutine') || !details.routine) return null;
    return { path: (await planner.addRoutine(details.routine)).path, byPlanner: true };
  }
  if (target === 'habit' && has(planner, 'newHabit')) {
    if (!details.habit) return null;
    const made = await planner.newHabit(details.habit);
    const path = typeof made === 'string' ? made : (made?.path ?? null);
    return path ? { path, byPlanner: true } : null;
  }
  if (!has(objects, 'createObject')) return null;
  const fields = target === AI_ROUTINE_TYPE ? { enabled: false } : target === 'habit' && details.habit ? { cadence: details.habit.cadence, ...(details.habit.start ? { start: details.habit.start } : {}), ...(details.habit.status ? { status: details.habit.status } : {}) } : undefined;
  return { path: await objects.createObject(target, { title, ...(fields ? { fields } : {}) }), byPlanner: false };
}

export interface FrontmatterWriter {
  /* The link text a note writes for another, as `[[...]]`. */
  linkTo(from: string, to: string): string;
  /* Changes one note's properties in place. */
  update(path: string, change: (fm: Record<string, unknown>) => void): Promise<void>;
}

/* A line between two cards made into a link: the Planner's for a task and
   a project, Objects' own for a link field, or the field written the way
   Add a link writes it when Objects has no such method. */
export async function applyLink(suite: Suite, offer: LinkOffer, writer: FrontmatterWriter): Promise<boolean> {
  if (offer.kind === 'task-project') {
    const planner = suite.planner();
    if (!has(planner, 'setTask')) return false;
    await planner.setTask(offer.task, { linkedNote: offer.project });
    return true;
  }
  const objects = suite.objects();
  if (has(objects, 'addLink')) {
    await objects.addLink(offer.from, offer.field, offer.to);
    return true;
  }
  const link = writer.linkTo(offer.from, offer.to);
  await writer.update(offer.from, (fm) => {
    fm[offer.field] = withLink(fm[offer.field], link, offer.many);
  });
  return true;
}
