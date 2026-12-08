/* The settings tab (1.3.0, on the ICOR kit's searchableSettings since
 * 1.3.2): the kit's settings page, and Obsidian's settings search kept.
 *
 * Obsidian 1.13 and newer draw a tab from `getSettingDefinitions()` and index
 * those definitions for its search; `display()` is not called while they are
 * there. The kit's searchableSettings hands Obsidian two things: first one
 * item that draws the kit's page (page.ts) into the tab, then every setting
 * as an ordinary definition with its control, under the same name and
 * subline the page shows (definitions.ts, searchRows). In the tab the kit's
 * settings.css hides Obsidian's own rows, so the member sees the kit's page;
 * in the search results they are Obsidian's own working rows. A change is
 * applied at once to every open canvas and note through the plugin's
 * `applySettings`. */
import { FuzzySuggestModal, Menu, Platform, PluginSettingTab, Setting, setIcon, setTooltip, Modal } from 'obsidian';
import type { App } from 'obsidian';
import type CanvasesPlugin from '../main';
import { searchableSettings, useObsidian } from '../icor-kit';
import type { KitObsidian } from '../icor-kit';
import { PLUGIN_ID } from '../constants';
import { suiteOf } from '../suite/apis';
import { PAGE, searchRows } from './definitions';
import { drawSettingsPage } from './page';
import { normaliseSettings } from './model';
import type { CanvasesSettings } from './model';

type Definitions = ReturnType<PluginSettingTab['getSettingDefinitions']>;

/* Obsidian's FuzzySuggestModal is abstract in its types; the kit sets the
   three methods it needs on the instance. */
useObsidian({ Setting, Modal, setIcon, setTooltip, Menu, Platform, FuzzySuggestModal: FuzzySuggestModal as unknown as KitObsidian['FuzzySuggestModal'] });

export class CanvasesSettingsTab extends PluginSettingTab {
  constructor(app: App, private readonly plugin: CanvasesPlugin) {
    super(app, plugin);
  }

  /* Obsidian 1.13 and newer: the page, and every setting beside it. */
  override getSettingDefinitions(): Definitions {
    return searchableSettings(this, { name: PAGE.title, draw: (el: HTMLElement) => this.drawPage(el), rows: searchRows(Platform.isMacOS) }) as Definitions;
  }

  /* The page, into the tab (never emptying it: Obsidian's rows for the search
     are there too). */
  drawPage(el: HTMLElement): void {
    const suite = suiteOf(this.app);
    drawSettingsPage(el, {
      pluginId: PLUGIN_ID,
      version: this.plugin.manifest.version,
      settings: this.plugin.settings,
      mac: Platform.isMacOS,
      objects: suite.objects() !== null,
      planner: suite.planner() !== null,
      set: (key, value) => this.setControlValue(key, value),
    });
  }

  override getControlValue(key: string): unknown {
    return (this.plugin.settings as unknown as Record<string, unknown>)[key];
  }

  override async setControlValue(key: string, value: unknown): Promise<void> {
    this.plugin.settings = normaliseSettings({ ...this.plugin.settings, [key as keyof CanvasesSettings]: value });
    await this.plugin.saveSettings();
    this.plugin.applySettings();
  }
}
