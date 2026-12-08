/* The settings page, drawn with the ICOR kit (kit 1.1.1): the header, Start
 * here, Notes, Drawing, Layout, and the folded Advanced last. No Obsidian
 * import: Obsidian's classes reach the kit through useObsidian (the settings
 * tab calls it), so the tests draw this page in plain Node. Draws through the
 * element (el.doc, el.win), never the global document or window. */
import { advanced, group, header, select, setRow, settingsPage, toggleRow } from '../icor-kit';
import type { KitSetting } from '../icor-kit';
import { PAGE, SETTING_GROUPS, optionsOf, rowsIn } from './definitions';
import type { SettingRow } from './definitions';
import type { CanvasesSettings } from './model';

export interface PageContext {
  pluginId: string;
  version: string;
  settings: CanvasesSettings;
  /* this platform writes the modifier as ⌘ (Mac) or Ctrl */
  mac: boolean;
  /* the plugins the double-click menu uses, on or not */
  objects: boolean;
  planner: boolean;
  /* writes one setting, saves, and applies it to every open canvas */
  set: (key: keyof CanvasesSettings, value: unknown) => unknown;
}

/* Every class this page adds itself; the kit's own are ik-set-*. */
export const PAGE_CLASS = 'icor-canvases-settings-page';

function row(body: HTMLElement, r: SettingRow, ctx: PageContext): KitSetting {
  const base = { name: r.name, sub: r.sub, ...(r.info ? { info: r.info } : {}) };
  const value = ctx.settings[r.key];
  if (r.type === 'toggle') return toggleRow(body, { ...base, value: value as boolean, onChange: (v) => ctx.set(r.key, v) });
  const s = setRow(body, base);
  select(s, { options: Object.entries(optionsOf(r, ctx.mac)), value: String(value), label: r.name, onChange: (v) => ctx.set(r.key, v) });
  return s;
}

/* Draws the whole page into the tab's container and returns its root. */
export function drawSettingsPage(containerEl: HTMLElement, ctx: PageContext): HTMLElement {
  const page = settingsPage(containerEl, ctx.pluginId);
  page.classList.add(PAGE_CLASS);
  header(page, {
    title: PAGE.title,
    lede: PAGE.lede,
    icon: PAGE.icon,
    place: PAGE.place,
    version: ctx.version,
    links: [...PAGE.links],
    deps: [
      { name: 'ICOR Objects', on: ctx.objects },
      { name: 'ICOR Planner', on: ctx.planner },
    ],
  });
  for (const name of SETTING_GROUPS.filter((g) => g !== 'Advanced')) {
    const g = group(page, { name });
    for (const r of rowsIn(name)) row(g.body, r, ctx);
  }
  const adv = advanced(page, { pluginId: ctx.pluginId, sub: PAGE.advancedSub });
  const logs = group(adv.body, { name: 'Logs' });
  for (const r of rowsIn('Advanced')) row(logs.body, r, ctx);
  return page;
}
