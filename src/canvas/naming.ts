/* The name of a new nested canvas, as one file name inside the parent's
 * folder. Pure, so the tests drive it. Obsidian's normalizePath and
 * Vault.create accept ".." (Vex, 1.13.7 bundle), so the segment check
 * lives here: no separator, no dot segment, no leading or trailing dot,
 * no control character, none of the characters the vault refuses, no
 * reserved Windows name. */

import { DAILY_TYPE, defaultSchema, folderIn, folderVariants, untitledName } from '../icor-kit';

/* The daily folders: the one the ICOR kit finds (Obsidian's Daily notes
   setting, then the schema, then the names it had), what the setting and
   the schema name, then the kit's own daily folder under every name it has
   had; each once. Matched by full name. */
export function dailyFolders(...named: (string | null | undefined)[]): string[] {
  const out: string[] = [];
  for (const f of [...named, ...folderVariants(folderIn(defaultSchema(), DAILY_TYPE) ?? '')]) {
    const clean = typeof f === 'string' ? f.replace(/^\/+|\/+$/g, '').trim() : '';
    if (clean && !out.includes(clean)) out.push(clean);
  }
  return out;
}

const FALLBACK_DAILY = dailyFolders();

const FORBIDDEN = /[\\/:*?"<>|]/;
// eslint-disable-next-line no-control-regex -- the class is the control range the vault refuses in a name
const CONTROL = /[\u0000-\u001f]/;
const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;

export type NameVerdict = { ok: true; name: string } | { ok: false; reason: string };

export function validateCanvasName(raw: string): NameVerdict {
  const name = raw.trim();
  if (!name) return { ok: false, reason: 'The name is empty.' };
  if (name === '.' || name === '..') return { ok: false, reason: 'The name cannot be a dot segment.' };
  if (name.startsWith('.')) return { ok: false, reason: 'The name cannot start with a dot.' };
  if (name.endsWith('.')) return { ok: false, reason: 'The name cannot end with a dot.' };
  if (FORBIDDEN.test(name)) return { ok: false, reason: 'The name is one file name: no slash, backslash, colon, quotes, or * ? < > |.' };
  if (CONTROL.test(name)) return { ok: false, reason: 'The name cannot carry control characters.' };
  if (RESERVED.test(name)) return { ok: false, reason: 'That name is reserved on some systems.' };
  return { ok: true, name };
}

/* True when a vault path stays inside the vault: no segment is "..". */
export function staysInVault(path: string): boolean {
  return !path.split('/').includes('..');
}

/* The first free "<parent> 2", "<parent> 3"… in the parent's folder
   (1.6.0, ICOR-77: made at once, no name asked). It starts with the
   parent's whole name, so a canvas in the daily notes keeps its dated
   start ("2026-11-02_canvas 2" passes Scaffold Check). */
export function childName(parentBasename: string, taken: (name: string) => boolean): string {
  for (let n = 2; n < 10000; n++) {
    const name = `${parentBasename} ${n}`;
    if (!taken(name)) return name;
  }
  return `${parentBasename} ${Date.now()}`;
}

export function inScratchpad(folder: string, daily: readonly string[] = FALLBACK_DAILY): boolean {
  return daily.some((d) => folder === d || folder.startsWith(`${d}/`));
}

/* The part of the name the user cannot change, or null when all of it is
   theirs. The daily folder takes dated names only: Scaffold Check accepts
   `YYYY-MM-DD_canvas...` there and reads any other name as a note about a
   subject, so a nested canvas keeps its parent's name in front. */
export function scratchpadPrefix(parentBasename: string, folder: string, daily: readonly string[] = FALLBACK_DAILY): string | null {
  return inScratchpad(folder, daily) ? `${parentBasename} - ` : null;
}

/* The whole name from what was typed after the prefix. Nothing typed stays
   nothing, so the validator refuses it. A pasted whole name keeps one prefix. */
export function withPrefix(prefix: string, typed: string): string {
  const suffix = typed.trim();
  if (!suffix) return '';
  return suffix.startsWith(prefix) ? suffix : `${prefix}${suffix}`;
}

/* ---------- 1.2.9: where "Create new canvas" puts a canvas (R3-25) ---------- */

/* The folder a canvas made with Obsidian's "Create new canvas" goes to in
   an ICOR for Life vault: the files folder the schema's `files` map gives
   the `canvas` extension, if it gives one; else the notes folder (where
   the `note` type lives, 04 Notes). Never the Inbox, where a canvas made on
   purpose would sit as an unprocessed capture. The vault's own folder for
   new notes is not touched. */
export function newCanvasFolder(schema: { files?: unknown; folders?: unknown } | null, notesFolder: string | null): string {
  const files = schema?.files;
  if (files && typeof files === 'object') {
    for (const [key, spec] of Object.entries(files as Record<string, unknown>)) {
      const exts = spec && typeof spec === 'object' ? (spec as { extensions?: unknown }).extensions : null;
      if (Array.isArray(exts) && exts.some((e) => typeof e === 'string' && e.replace(/^\./, '').toLowerCase() === 'canvas')) {
        /* The files folder by its schema key, the kit's built-in name when the vault's schema has no folder list. */
        const own = schema?.folders && typeof schema.folders === 'object' ? Object.keys(schema.folders) : [];
        const root = [...own, ...Object.keys(defaultSchema().folders ?? {})].find((f) => /(^|\s)Files$/.test(f));
        if (root) return `${root}/${key}`;
      }
    }
  }
  return (notesFolder ?? '').trim().replace(/^\/+|\/+$/g, '') || (folderIn(defaultSchema(), 'note') ?? '');
}

/* The path of a canvas made at once (1.6.0, ICOR-77): "Untitled canvas",
   then "Untitled canvas 2"… in `folder`, counted as Obsidian counts (the
   kit's untitledName). */
export function untitledCanvasPath(folder: string, taken: (path: string) => boolean): string {
  const base = folder ? `${folder}/` : '';
  return `${base}${untitledName('canvas', (name) => taken(`${base}${name}.canvas`))}.canvas`;
}

/* A canvas with nothing on it: an empty file, or JSON with no card and no
   line (what Obsidian may write back on its own). Anything else, or text
   that is not JSON, counts as something. */
export function isEmptyCanvasText(text: string): boolean {
  const t = String(text ?? '').trim();
  if (!t) return true;
  try {
    const data: unknown = JSON.parse(t);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
    const { nodes, edges } = data as { nodes?: unknown; edges?: unknown };
    const none = (v: unknown): boolean => v === undefined || (Array.isArray(v) && v.length === 0);
    return none(nodes) && none(edges);
  } catch {
    return false;
  }
}
