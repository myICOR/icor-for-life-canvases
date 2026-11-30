# ICOR Canvases

**Think on a surface, not in a list.**

Draw on an Obsidian canvas with a pen and the ink stays in the file. Put
canvases inside canvases. And under every note, see which canvases it sits on
and what it connects to there.

Part of the [ICOR for Life](https://myicor.com) suite.

## What it is for

Some thinking is not a list. Working out how six ideas relate, sketching a
system, planning a video: these want a surface where you can put things next
to each other and draw the line between them.

Obsidian's canvas gives you the surface. This gives you the pen, the nesting,
and the way back: from any note, the canvases it appears on.

That last part is the one people underestimate. A note you dropped on a
canvas three weeks ago is not lost; the note itself tells you where it is.

## Getting started

Install from Obsidian's community plugin directory: **Settings, Community
plugins, Browse**, search for "ICOR Canvases". Obsidian's own
Canvas plugin must be on.

Open any canvas. A controls column appears on the left. Pick the pen and
draw.

## The tools

**Select, Hand, Pen, Eraser and Text**, in a column on the left. A zoom bar
and a minimap for finding your way around a big canvas.

**Ink lives in the canvas file.** Nothing is written to a separate drawing
file that can go missing.

**Shapes and colours for text cards**, plus plain text with no box at all, in
your theme's handwriting, body or heading face, when you want a label rather
than a card.

## Canvases inside canvases

A card can be another canvas. Open it and you go one level down, with a
breadcrumb to get back up, in the top corner opposite the canvas controls
(top right by default). This is how a canvas stays readable once it gets
big: the detail moves down a level instead of sprawling sideways.

## Finding your way back

**Under every note**, and in the Backlinks pane, a list of the canvases that
note is on, which groups it sits in, and what its card connects to on each.

**On the canvas**, every note card carries two small buttons, and a card that
appears on more than one canvas shows a pill listing the others.

Hold Cmd, or Ctrl on Windows and Linux, and click a note card to open that
note in the right sidebar without leaving the canvas.

## What it touches

- **Canvas files you draw on**, which is the point.
- **Reads your notes and their links** to build the list under each note.

**It makes no network connection and starts no process.**

## Good to know

- **Desktop and mobile.** On a phone the controls column is hidden and the
  tools run from the command palette instead; tablets show the column.
- **Very large canvases.** The whole canvas file is saved on every stroke, so
  a canvas with thousands of strokes writes a bigger file each time. Split it
  into nested canvases before it gets there.
- **The list under a note reads file cards.** A note linked from inside a text
  card is not counted as being on the canvas; Obsidian's own backlinks show
  those.
- **Beta.** If something looks off, open an issue.

## Support

What myICOR supports: the plugin as published in a tagged release, on the
current version, installed from that release. Bugs go to this repo's issues,
security reports to the process in `SECURITY.md`.

What the community maintains: anything marked community-maintained, including
community source adapters. We review it before it is merged. We do not support
it, we cannot promise it keeps working, and it can be disabled or removed in
any release.

What is yours: your own changes, your fork, your local patch. Please reproduce
the problem on a clean install of the current release before reporting it.

## Part of the ICOR for Life suite

ICOR Canvases is one of the plugins of ICOR for Life: your life and work in Obsidian as plain markdown, organised by ICOR (Input, Control, Output, Refine). Each plugin works on its own. Together they work best, because they share one structure for your notes, one look and one place for your AI.

- [ICOR Objects](https://github.com/myICOR/icor-for-life-objects): your notes as connected objects, each of the right type in its folder.
- [ICOR Journal](https://github.com/myICOR/icor-for-life-journal): your journal entries as a calm journal you can browse.
- [ICOR Planner](https://community.obsidian.md/plugins/icor-for-life-planner): your week on one board, with tasks, starred email and calendars.
- [ICOR AI Chat](https://community.obsidian.md/plugins/icor-for-life-chat): a chat panel and bots that work from your vault.
- [ICOR Connect](https://community.obsidian.md/plugins/icor-for-life-connect): your myICOR membership inside your vault.
- **ICOR Canvases** (this plugin): ink, nested canvases, and where every note sits on them.
- [ICOR Focus](https://community.obsidian.md/plugins/icor-for-life-focus): a map of where your attention goes.
- [ICOR Outliner](https://community.obsidian.md/plugins/icor-for-life-outliner): lists that behave like an outline.
- [ICOR PDF Annotation](https://community.obsidian.md/plugins/icor-for-life-pdf-annotation): highlights on a PDF as notes in your vault.
- [ICOR Scratchpad](https://community.obsidian.md/plugins/icor-for-life-scratchpad): a floating scratchpad behind a shortcut you pick.
- [ICOR SQLite Viewer](https://github.com/myICOR/icor-for-life-sqlite-viewer): the SQLite databases in your vault, read-only, with dashboards.
- [ICOR Terminal](https://community.obsidian.md/plugins/icor-for-life-terminal): a real terminal inside your vault.
- [ICOR Interface](https://community.obsidian.md/plugins/icor-for-life-interface): the vault's look in one place, drawn by the INKLINE theme.

They are made for the ICOR for Life vault, which sets up the folders, the note types and the AI they share. Get it, and learn the ICOR way, at [myicor.com](https://myicor.com).

## Licence

Source available, not open source: this plugin is under the [PolyForm Shield License 1.0.0](LICENSE), held by Paperless Movement, S.L. (myICOR).

In plain words:

- **Use it for anything**: privately, at work, in your business, free of charge.
- **Change it** for your own use, and share your changes with the people you help.
- **Don't build a competing product or service on it**: no plugin, app, suite, course or coaching service, free or paid, that does what ICOR for Life or myICOR does. Coaching and setting up ICOR for Life for others is part of the myICOR membership.

Versions released before 0.4.4 stay under the MIT License, as they were published. Releases before 0.4.0 keep the ICOR for Life Source-Available License (Code) v1.0 they were published with.

The licence covers the code only. "ICOR", "ICOR for Life", "myICOR" and
"Paperless Movement" are trademarks of Paperless Movement, S.L.; a fork needs
its own plugin id and name. See `TRADEMARK.md`.

Contributions are welcome as pull requests under the same terms as the
project, the PolyForm Shield License 1.0.0, with a DCO sign-off on every
commit. See `CONTRIBUTING.md`.

Bundled third-party components keep their own licences; see
`THIRD-PARTY-NOTICES.md`.
