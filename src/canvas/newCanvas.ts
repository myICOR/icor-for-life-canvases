/* "Create new canvas" in an ICOR for Life vault (1.2.9, R3-25; at once
 * since 1.6.0, ICOR-77; the ribbon item's callback since 1.6.3, so ICOR
 * Interface's Tools row lands in the same place). Obsidian's command and ribbon button make
 * "Untitled.canvas" in the vault's folder for new files, the Inbox in an
 * ICOR for Life vault, where a canvas made on purpose then counts as an
 * unprocessed capture. With a vault schema, both make "Untitled canvas"
 * ("Untitled canvas 2"…) at once where the schema puts canvases
 * (newCanvasFolder: the notes folder unless the schema's `files` map names
 * one), open it and select its name in the tab's title, which Obsidian
 * renames in place. No dialog first. A canvas left untouched (no card, the
 * temporary name, the exact text written) goes to the trash when its last
 * tab closes, through the kit's fresh list. The folder menu's own "New
 * canvas" keeps its folder, and the vault's folder for new notes is not
 * changed. Without a vault schema, Obsidian's own command runs. */
import { Notice, TFolder, normalizePath } from 'obsidian';
import type { App, TAbstractFile } from 'obsidian';
import { TFile } from 'obsidian';
import { isTemporaryName } from '../icor-kit';
import type { FreshHandle } from '../icor-kit';
import { around } from './internals';
import { isEmptyCanvasText, newCanvasFolder, untitledCanvasPath } from './naming';

export const NEW_CANVAS_COMMAND = 'canvas:new-file';

export interface NewCanvasHost {
  app: App;
  /* The vault's own schema, or null when it has none (a plain vault). */
  schema(): { files?: unknown; folders?: unknown } | null;
  /* The folder the `note` type lives in, as the vault has it. */
  notesFolder(): string | null;
  /* The kit's per-device list of canvases made here, untouched so far. */
  fresh: FreshHandle;
  log(message: string): void;
}

/* What a new canvas holds: nothing, as Obsidian's own command writes. */
export const EMPTY_CANVAS_TEXT = '';

/* Obsidian's private command and ribbon registries, read as plain records. */
interface CommandRecord {
  callback?: (...args: unknown[]) => unknown;
}
interface RibbonItem {
  id?: string;
  icon?: string;
  buttonEl?: HTMLElement;
  callback?: (...args: unknown[]) => unknown;
}
interface AppPrivate {
  commands?: { commands?: Record<string, CommandRecord | undefined> };
  workspace?: { leftRibbon?: { items?: RibbonItem[] } };
}

export class NewCanvasFlow {
  private readonly restores: (() => void)[] = [];
  /* The canvases this flow made in this session. */
  private readonly made = new Set<string>();

  constructor(private readonly host: NewCanvasHost) {}

  /* Takes over the command and the ribbon button, once the layout is
     ready (core's canvas plugin has registered them by then). */
  attach(): void {
    this.detach();
    const priv = this.host.app as unknown as AppPrivate;
    const command = priv.commands?.commands?.[NEW_CANVAS_COMMAND];
    if (command && typeof command.callback === 'function') {
      const run = (newTab: boolean): Promise<boolean> => this.run(newTab);
      this.restores.push(
        around(command as Required<CommandRecord>, 'callback', (original) => {
          return function (this: unknown, ...args: unknown[]) {
            void run(false).then((handled) => {
              if (!handled) original.apply(this, args);
            });
          };
        }),
      );
    }
    const item = priv.workspace?.leftRibbon?.items?.find((i) => i.id?.startsWith('canvas:') && i.icon === 'lucide-layout-dashboard');
    const button = item?.buttonEl;
    if (button) {
      /* Core's click handler sits on the button itself; ours, in the
         capture phase on the same element, runs first and keeps it from
         running when the vault has a schema. */
      const onClick = (evt: MouseEvent): void => {
        if (!this.host.schema()) return;
        evt.preventDefault();
        evt.stopImmediatePropagation();
        void this.run(evt.metaKey || evt.ctrlKey || evt.button === 1);
      };
      button.addEventListener('click', onClick, { capture: true });
      button.addEventListener('auxclick', onClick, { capture: true });
      this.restores.push(() => {
        button.removeEventListener('click', onClick, { capture: true });
        button.removeEventListener('auxclick', onClick, { capture: true });
      });
    }
    /* 1.6.3 (validation week 2, m1): the ribbon item's own callback too.
       ICOR Interface's Tools row and its More menu call the item's
       callback, not the button, so the canvas landed where Obsidian puts
       new files (the Inbox) with Obsidian's name. One flow for every way
       in: the command, the button, the callback. */
    if (item && typeof item.callback === 'function') {
      const run = (newTab: boolean): Promise<boolean> => this.run(newTab);
      this.restores.push(
        around(item as Required<Pick<RibbonItem, 'callback'>>, 'callback', (original) => {
          return function (this: unknown, ...args: unknown[]) {
            const evt = args[0] as Partial<MouseEvent> | undefined;
            const newTab = !!evt && (!!evt.metaKey || !!evt.ctrlKey || evt.button === 1);
            void run(newTab).then((handled) => {
              if (!handled) original.apply(this, args);
            });
          };
        }),
      );
    }
  }

  /* Obsidian may write an empty canvas back as JSON with no card, which the
     kit reads as a touch. A canvas made here that still has no card and its
     temporary name goes back on the list with what is in it now (after the
     kit's own check), and the sweep notes that a tab shows it. */
  onModify(file: TAbstractFile): void {
    if (!(file instanceof TFile) || file.extension !== 'canvas' || !this.made.has(file.path) || !isTemporaryName(file.basename)) return;
    const { app, fresh } = this.host;
    void app.vault.read(file).then((text) => {
      if (!isEmptyCanvasText(text)) {
        this.made.delete(file.path);
        return;
      }
      void sleep(60).then(() => {
        if (fresh.isFresh(file.path) || app.vault.getFileByPath(file.path) !== file) return;
        fresh.remember(file, text);
        void fresh.sweep();
      });
    });
  }

  detach(): void {
    for (const restore of this.restores.splice(0).reverse()) restore();
  }

  /* False when the vault has no schema: Obsidian's own command runs. */
  async run(newTab: boolean): Promise<boolean> {
    const schema = this.host.schema();
    if (!schema) return false;
    const { app } = this.host;
    const folderPath = normalizePath(newCanvasFolder(schema, this.host.notesFolder()));
    try {
      let folder = app.vault.getAbstractFileByPath(folderPath);
      if (!folder) folder = await app.vault.createFolder(folderPath);
      if (!(folder instanceof TFolder)) throw new Error(`${folderPath} is not a folder.`);
      const path = untitledCanvasPath(folder.path, (p) => app.vault.getAbstractFileByPath(p) !== null);
      const file = await app.vault.create(path, EMPTY_CANVAS_TEXT);
      this.made.add(file.path);
      this.host.fresh.remember(file, EMPTY_CANVAS_TEXT);
      /* Canvases have no inline title, so the kit selects the name in the
         view header's title, which Obsidian renames in place. */
      await this.host.fresh.open(file, { where: newTab ? 'tab' : 'auto', title: 'inline', noun: 'canvas', first: 'name it' });
      this.host.log(`new canvas: ${file.path}`);
    } catch (error) {
      new Notice(`Could not create the canvas: ${error instanceof Error ? error.message : String(error)}`);
    }
    return true;
  }
}
