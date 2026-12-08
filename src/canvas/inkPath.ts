/* Where a canvas's ink picture goes: the vault's pictures folder (the
 * schema's files folder and its `Images` group, as the ICOR kit reads the
 * schema) in `Canvas ink/`, or beside the canvas in a vault without a
 * schema of its own. Pure: no Obsidian, no DOM. */
import type { KitSchema } from '../icor-kit';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/* The folder pictures go in, or null in a vault without one. */
export function imagesFolder(schema: KitSchema | null): string | null {
  if (!schema || !isRecord(schema.files) || !('Images' in schema.files)) return null;
  const root = Object.keys(schema.folders ?? {}).find((f) => /(^|\s)Files$/.test(f));
  return root ? `${root}/Images` : null;
}

export function inkPicturePath(schema: KitSchema | null, canvasPath: string, taken: (path: string) => boolean): string {
  const slash = canvasPath.lastIndexOf('/');
  const folder = slash >= 0 ? canvasPath.slice(0, slash) : '';
  const name = canvasPath.slice(slash + 1).replace(/\.canvas$/, '');
  const images = imagesFolder(schema);
  const base = images ? `${images}/Canvas ink/${name}` : `${folder ? `${folder}/` : ''}${name} ink`;
  for (let n = 1; n < 1000; n++) {
    const path = `${base}${n === 1 ? '' : ` ${n}`}.svg`;
    if (!taken(path)) return path;
  }
  return `${base} ${Date.now()}.svg`;
}
