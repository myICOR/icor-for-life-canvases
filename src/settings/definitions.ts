/* The settings page as data (1.3.0: the ICOR kit's settings page). Every word a
 * member reads is here, so the tests can hold it to the INKLINER rules: a
 * label of two to four words, a subline of one line (at most 70 characters),
 * an "i" of at most 240, and no jargon outside Advanced. The page itself is
 * drawn by page.ts; the settings tab hands Obsidian's search the same rows
 * (SettingsTab.ts). */
import { INK_COLOR_NAMES } from '../canvas/inkModel';
import type { CanvasesSettings } from './model';
import type { SearchRow } from '../icor-kit';

/* The groups in page order: Start here first, then what changes the
   canvas, then layout, and the folded Advanced last. */
export type SettingGroup = 'Start here' | 'Notes' | 'Drawing' | 'Layout' | 'Advanced';

export const SETTING_GROUPS: readonly SettingGroup[] = ['Start here', 'Notes', 'Drawing', 'Layout', 'Advanced'];

interface RowBase {
  group: SettingGroup;
  key: keyof CanvasesSettings;
  /* two to four words, sentence case */
  name: string;
  /* one line, at most 70 characters: what the setting does */
  sub: string;
  /* the "i": at most 240 characters */
  info?: string;
}

export interface ToggleRow extends RowBase {
  type: 'toggle';
}

export interface DropdownRow extends RowBase {
  type: 'dropdown';
  /* value → label; a select with a chevron on the page */
  options: Record<string, string>;
}

export type SettingRow = ToggleRow | DropdownRow;

export const PAGE = {
  title: 'Canvases',
  lede: 'Draw, link and plan on a canvas.',
  icon: 'layout-dashboard',
  place: 'var(--ik-place-control, var(--color-green))',
  links: [
    { label: 'How it works', href: 'https://myicor.com/obsidian' },
    { label: 'What\'s new', href: 'https://github.com/myICOR/icor-for-life-canvases/releases' },
  ],
  advancedSub: 'Logs for when something goes wrong',
} as const;

/* The open-beside key as this platform writes it: the key cap first, then
   its name (C4). The stored values stay 'mod' and 'alt'. */
export function modifierOptions(mac: boolean): Record<string, string> {
  return mac ? { mod: '⌘ Command', alt: '⌥ Option' } : { mod: 'Ctrl', alt: 'Alt' };
}

export const SETTING_ROWS: readonly SettingRow[] = [
  {
    type: 'toggle',
    group: 'Start here',
    key: 'createMenu',
    name: 'Double-click menu',
    sub: 'Double-click makes a card, task, note or project.',
    info: 'Off, a double-click makes a text card at once, as Obsidian does. The menu needs ICOR Objects or ICOR Planner; "Create here…" in the right-click menu works either way.',
  },
  {
    type: 'toggle',
    group: 'Start here',
    key: 'minimap',
    name: 'Minimap',
    sub: 'A small map of the canvas in the corner.',
    info: 'Click or drag on it to move the view; scroll on it to zoom. M shows or hides it. On a canvas narrower than 800 pixels it stays hidden until you press M.',
  },
  {
    type: 'toggle',
    group: 'Start here',
    key: 'toolbar',
    name: 'Toolbar on note cards',
    sub: 'Open buttons on each note card.',
    info: 'Two buttons show while the pointer is over a card: open the note in a new tab, or in the right sidebar. A note on more than one canvas also lists the others.',
  },
  {
    type: 'toggle',
    group: 'Notes',
    key: 'footer',
    name: 'Canvases under the note',
    sub: 'Lists the canvases a note is on, at its end.',
    info: 'Next to the backlinks at the end of a note: each canvas it is on and what its card connects to there. The Canvases section in the Backlinks pane shows the same either way.',
  },
  {
    type: 'dropdown',
    group: 'Drawing',
    key: 'penColor',
    name: 'Pen colour',
    sub: 'The colour the pencil starts with.',
    info: 'The canvas palette, as used for cards and lines. Default is the theme\'s text colour.',
    options: {
      default: INK_COLOR_NAMES[''],
      '1': INK_COLOR_NAMES['1'],
      '2': INK_COLOR_NAMES['2'],
      '3': INK_COLOR_NAMES['3'],
      '4': INK_COLOR_NAMES['4'],
      '5': INK_COLOR_NAMES['5'],
      '6': INK_COLOR_NAMES['6'],
    },
  },
  {
    type: 'dropdown',
    group: 'Drawing',
    key: 'penWidth',
    name: 'Pen width',
    sub: 'How thick a new stroke starts.',
    info: 'Strokes zoom with the cards. A pen that senses pressure varies the width a little.',
    options: {
      thin: 'Thin',
      medium: 'Medium',
      thick: 'Thick',
    },
  },
  {
    type: 'toggle',
    group: 'Drawing',
    key: 'penDraws',
    name: 'A stylus always draws',
    sub: 'A pen draws at once; a finger or the mouse still moves.',
    info: 'An Apple Pencil or other stylus draws without turning on drawing mode first, and its eraser end erases. Off, the stylus acts like a finger until drawing mode is on.',
  },
  {
    type: 'dropdown',
    group: 'Layout',
    key: 'controlsSide',
    name: 'Controls side',
    sub: 'The edge the zoom and tool buttons sit on.',
    info: 'Left sits next to the toolbar; right is where Obsidian puts them on its own.',
    options: {
      left: 'Left',
      right: 'Right',
    },
  },
  {
    type: 'dropdown',
    group: 'Layout',
    key: 'modifier',
    name: 'Open in sidebar with',
    sub: 'Hold this key and click a note to open it beside.',
    info: 'The note opens in the right sidebar. Shift keeps its usual meaning: it adds the card to the selection.',
    options: modifierOptions(false),
  },
  {
    type: 'toggle',
    group: 'Advanced',
    key: 'debug',
    name: 'Debug logging',
    sub: 'Writes what the plugin did to the developer console. Never note text.',
  },
];

export function settingKeys(): (keyof CanvasesSettings)[] {
  return SETTING_ROWS.map((r) => r.key);
}

export function rowsIn(group: SettingGroup): SettingRow[] {
  return SETTING_ROWS.filter((r) => r.group === group);
}

/* A row's options on this platform: the modifier names this platform's key. */
export function optionsOf(row: DropdownRow, mac: boolean): Record<string, string> {
  return row.key === 'modifier' ? modifierOptions(mac) : row.options;
}

/* Every setting as Obsidian 1.13+'s settings search lists it (ICOR kit 1.1.4,
   searchableSettings): the page's rows, by the same name and subline, with
   the control Obsidian draws in a search result. */
export function searchRows(mac: boolean): SearchRow[] {
  return SETTING_ROWS.map((row) => ({
    name: row.name,
    sub: row.sub,
    control: row.type === 'toggle' ? { type: 'toggle', key: row.key } : { type: 'dropdown', key: row.key, options: optionsOf(row, mac) },
  }));
}
