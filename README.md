# ICOR Canvases

**Beta.** ICOR for Life 3.0 is in beta: it shows how the ICOR methodology works in Obsidian, and it will change as we learn. An update can bring breaking changes; before a breaking update touches your notes, ICOR for Life tells you what changes, makes a backup and waits for your OK.

**Works best with the ICOR for Life folder.** ICOR Canvases is part of the ICOR for Life suite, and it is built for the free ICOR for Life folder: the scaffold with the folders, the schema, the templates and the AI instructions the plugins share. Get it at [myicor.com/obsidian](https://myicor.com/obsidian). In a vault without that folder, some features won't find what they expect, and things may not work as this README describes.

**Think on a surface, not in a list.**

Draw on an Obsidian canvas with a pen and the ink stays in the file. Put
canvases inside canvases. And under every note, see which canvases it sits on
and what it connects to there.

Part of the [ICOR for Life](https://myicor.com/obsidian) suite.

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

**Create new canvas** (the command or the ribbon button) asks what to call
the canvas and, in an ICOR for Life vault, puts it in your notes folder
(or where your schema puts canvases), not in the Inbox as "Untitled".

## The tools

**Select, Hand, Pen, Eraser and Text**, in a column on the left. A zoom bar
and a minimap for finding your way around a big canvas (on a canvas narrower
than 800 pixels the minimap hides until you press M). Zoom to fit uses the
whole pane beside the column, keeps your cards clear of the zoom bar and the
minimap only where they are, never zooms past 100 percent, and fits again
when you resize the pane, until you move the view yourself.

**Ink lives in the canvas file.** The editable strokes are in the canvas
itself. A copy is saved as a picture (an SVG in `10 Files/Images/Canvas ink/`,
or beside the canvas) shown behind the cards, so the drawing is still there
in plain Obsidian with the plugin off.

**Shapes and colours for text cards**, plus plain text with no box at all, in
your theme's handwriting, body or heading face, when you want a label rather
than a card.

## Real notes, tasks and projects

Double-click an empty spot, or right-click and choose **Create here…**, and
pick what to make: a text card, a task, a note, a project, a goal, a person,
a topic, or a process shape. The note is made in its folder and placed as a
card where you clicked.

A task asks for its project straight away, with **New project…** at the
bottom; a project made there starts as a draft. A task card shows its
checkbox, day and time, and ticking it ticks the task in ICOR Planner. A
project card lists its open tasks. Draw a line from a task to a project, or
from a project to a goal, and the canvas offers to make the link. A canvas
can belong to a project: it then shows "Plan for <project>".

For process maps there are start, step, decision and end shapes, drawn as one
calm diagram: a quiet surface, a 1.5 px outline in the same colour as the
lines between them, the words centred with room to the outline, and line
labels as small pills on the line. **Fit shape to text** on one shape or a
selection sizes them to their words, and the shapes of one kind on a row
of the same process (the steps, the start and the end) come out the same
size where there is room; a new step on a row of steps takes their size. A step
turns into a task, a routine, a habit or an AI routine from its right-click
menu, from **Turn this step into…** on its shape bar, or from the command of
that name. A routine or a habit first asks when: the time of day and the days,
or how often. The new card goes on free space beside the step, with a line
from it.

This uses ICOR Objects and ICOR Planner when they are on. Without them the
canvas behaves as it always did.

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

- **Canvas files you draw on**, which is the point, and one picture of the
  ink per canvas you draw on.
- **Notes and tasks you ask it to make**, through ICOR Objects and ICOR
  Planner, and a link property when you accept a line's offer.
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

ICOR Canvases is one of the plugins of [ICOR for Life](https://myicor.com/obsidian): your life and work in Obsidian as plain markdown, organised by ICOR (Input, Control, Output, Refine). Each plugin works on its own. Together they work best, because they share one structure for your notes, one look and one place for your AI.

- [ICOR Objects](https://github.com/myICOR/icor-for-life-objects): your notes as connected objects, each of the right type in its folder.
- [ICOR Journal](https://github.com/myICOR/icor-for-life-journal): your journal entries as a calm journal you can browse.
- [ICOR Planner](https://community.obsidian.md/plugins/icor-for-life-planner): your week on one board, with tasks, starred email and calendars.
- [ICOR Agents](https://community.obsidian.md/plugins/icor-for-life-chat): a chat panel and bots that work from your vault.
- [ICOR Connect](https://community.obsidian.md/plugins/icor-for-life-connect): your myICOR membership inside your vault.
- **ICOR Canvases** (this plugin): ink, nested canvases, and where every note sits on them.
- [ICOR Focus](https://community.obsidian.md/plugins/icor-for-life-focus): a map of where your attention goes.
- [ICOR Outliner](https://community.obsidian.md/plugins/icor-for-life-outliner): lists that behave like an outline.
- [ICOR PDF Annotation](https://community.obsidian.md/plugins/icor-for-life-pdf-annotation): highlights on a PDF as notes in your vault.
- [ICOR Scratchpad](https://community.obsidian.md/plugins/icor-for-life-scratchpad): a floating scratchpad behind a shortcut you pick.
- [ICOR SQLite Viewer](https://github.com/myICOR/icor-for-life-sqlite-viewer): the SQLite databases in your vault, read-only, with dashboards.
- [ICOR Terminal](https://community.obsidian.md/plugins/icor-for-life-terminal): a real terminal inside your vault.
- [ICOR Interface](https://community.obsidian.md/plugins/icor-for-life-interface): the vault's look in one place, drawn by the INKLINE theme.

They are made for the ICOR for Life vault, which sets up the folders, the note types and the AI they share. Get it, and learn the ICOR way, at [myicor.com/obsidian](https://myicor.com/obsidian).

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
