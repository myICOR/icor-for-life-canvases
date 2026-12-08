/* The one picker the canvas objects use: a list to choose one thing from
 * by keyboard (a project picker with "New project…" at the bottom is one).
 * It resolves once, with null when it was closed without a choice. Since
 * 1.6.0 (ICOR-77) nothing here asks before making something: the title
 * dialog and the routine and habit dialogs are gone (a card takes its
 * title on the card; a routine or a habit takes the defaults). */
import { SuggestModal, prepareFuzzySearch, setIcon } from 'obsidian';
import type { App } from 'obsidian';
import { pickerKeys, rankByQuery } from '../canvas/menuModel';

export interface Choice<T> {
  label: string;
  icon?: string;
  /* One dim word or two after the label. */
  note?: string;
  /* The type's colour for the icon (a CSS colour); none: a neutral grey. */
  color?: string;
  value: T;
}

class ChoiceModal<T> extends SuggestModal<Choice<T>> {
  private chosen = false;

  constructor(
    app: App,
    private readonly choices: readonly Choice<T>[],
    placeholder: string,
    private readonly resolve: (value: T | null) => void,
    /* The rows a typed query adds (a "New project: …" row). */
    private readonly extra?: (query: string) => Choice<T>[],
    enter = 'pick',
  ) {
    super(app);
    this.setPlaceholder(placeholder);
    this.modalEl.addClass('icor-canvases-modal');
    this.setInstructions(pickerKeys(enter));
  }

  override getSuggestions(query: string): Choice<T>[] {
    /* Obsidian's fuzzy search, best first, accents folded (1.2.11). */
    const matched = rankByQuery(this.choices, query, (c) => c.label, prepareFuzzySearch);
    return [...matched, ...(this.extra?.(query.trim()) ?? [])];
  }

  override renderSuggestion(choice: Choice<T>, el: HTMLElement): void {
    el.addClass('icor-canvases-choice');
    /* A type wears its colour on the line icon only, as in ICOR Objects'
       @ menu; the words stay calm (1.2.1). */
    if (choice.color) {
      el.addClass('icor-canvases-choice-typed');
      el.setCssProps({ '--icor-canvases-choice-color': choice.color });
    }
    const icon = el.createSpan({ cls: 'icor-canvases-choice-icon' });
    if (choice.icon) setIcon(icon, choice.icon);
    el.createSpan({ cls: 'icor-canvases-choice-label', text: choice.label });
    if (choice.note) el.createSpan({ cls: 'icor-canvases-choice-note', text: choice.note });
  }

  override onChooseSuggestion(choice: Choice<T>): void {
    this.chosen = true;
    this.resolve(choice.value);
  }

  override onClose(): void {
    super.onClose();
    /* SuggestModal closes before it reports the choice; wait a frame so a
       choice is not read as a close. */
    window.requestAnimationFrame(() => {
      if (!this.chosen) this.resolve(null);
    });
  }
}

/* `enter` names what Enter does in the key footer ("create", "link"…). */
export function pickOne<T>(app: App, choices: readonly Choice<T>[], placeholder: string, extra?: (query: string) => Choice<T>[], enter = 'pick'): Promise<T | null> {
  return new Promise((resolve) => {
    let settled = false;
    const once = (v: T | null): void => {
      if (settled) return;
      settled = true;
      resolve(v);
    };
    new ChoiceModal(app, choices, placeholder, once, extra, enter).open();
  });
}
