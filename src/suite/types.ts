/* What a type is called, how it is drawn and what it is a kind of, from the
 * schema the ICOR kit reads (src/icor-kit, copied from ICOR Objects). The
 * kit reads the schema, a note's type, the folders, the colours and the
 * daily folder; this file only looks up a type's label, icon and `extends`
 * in the schema it hands over. Null stands for a vault without a schema of
 * its own. Pure: no Obsidian, no DOM. */
import type { KitSchema } from '../icor-kit';

export const TASK_TYPE = 'planner-item';
export const PROJECT_TYPE = 'project';
export const GOAL_TYPE = 'goal';

/* True when `type` is `target` or a kind of it (`extends`, any depth). */
export function isA(schema: KitSchema | null, type: string | null | undefined, target: string): boolean {
  let t = type ?? null;
  const seen = new Set<string>();
  while (t && !seen.has(t)) {
    if (t === target) return true;
    seen.add(t);
    const next = schema?.types[t]?.extends;
    t = typeof next === 'string' ? next : null;
  }
  return false;
}

export function typeLabel(schema: KitSchema | null, type: string): string {
  if (type === TASK_TYPE) return 'Task';
  const label = schema?.types[type]?.label;
  return typeof label === 'string' && label.trim() ? label : type;
}

export function typeIcon(schema: KitSchema | null, type: string): string {
  const icon = schema?.types[type]?.icon;
  if (typeof icon === 'string' && icon) return icon;
  return type === TASK_TYPE ? 'square-check' : 'file-text';
}
