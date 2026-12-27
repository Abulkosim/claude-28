# Qadam design

The owner's general taste is in `/home/user/a-stack/taste/TASTE.md`. Read it first. This file is what is specific to Qadam.

## The idea

A warehouse floor already keeps a record of its shifts: the walkways wear. Qadam draws that wear. Every metre walked is a faint graphite stroke on a concrete floor, and a shift builds up like a long exposure. The metres that did not need walking are drawn in red, the colour 5S floor marking already uses for scrap and waste.

So the page is the floor. It is not a dashboard with a map widget in it.

## The one thing you remember

**The exposure.** The floor plan with the shift worn into it, and the red on top. Everything else on the page is quiet type on concrete.

Second, smaller: **the two counters** above the floor, walked and wasted, ticking in fixed-width digits while the shift replays.

## Colour

Red means waste. It is used for wasted metres and nothing else: not for errors, not for buttons, not for links, not for the logo. If a thing is red, it is metres nobody needed to walk.

| Token | Day | Night | Use |
| --- | --- | --- | --- |
| `--floor` | `#E3E4E0` | `#1A1C1E` | page ground, the sealed concrete |
| `--rack` | `#C9CBC5` | `#2A2D30` | racks on the plan, quiet filled areas |
| `--lift` | `#F1F2EF` | `#232629` | a surface that sits above the floor: popovers, the open dialog, inputs |
| `--ink` | `#14171A` | `#ECEEEA` | text, the walked trail |
| `--quiet` | `#565C61` | `#A2A8AC` | secondary text |
| `--rule` | `rgb(20 23 26 / .14)` | `rgb(236 238 234 / .16)` | the rare line |
| `--waste` | `#C8141E` | `#FF5347` | wasted metres, only |
| `--tape` | `#E2B400` | `#F2C200` | the door mark on the plan, only (floor tape yellow) |

Day and night are both designed. Night is the same floor with the lights off: trails become pale, red stays red. Follow the system setting, with a manual switch.

Errors are said in ink, with words. Not in red.

Check contrast: `--ink` on `--floor` and `--quiet` on `--floor` must pass WCAG AA for body text in both themes; `--waste` on `--floor` must pass AA for large text and is never used for small body text.

## Type

One family, two widths: **Roboto Flex** (variable, from `@fontsource-variable/roboto-flex`, bundled, no network). Normal width for text; the width axis pulled in to about 62 for the verdict and the counters, which gives the narrow, upright voice of bin labels and floor signs. It covers Latin, Cyrillic and Uzbek Latin. Chinese falls back to the system face (`"PingFang SC", "Microsoft YaHei", "Noto Sans SC"`).

Sofia Sans was the first choice and was dropped: it has no `ʻ` (U+02BB), which Uzbek needs in every other word. Checked in the font files, along with 24 other families.

- Condensed (wdth about 62), weight 600 to 700: the verdict sentence, the counters, big numbers.
- Normal width, 400 and 600: everything else.
- `font-variant-numeric: tabular-nums` on every number. Numbers in a column share a right edge and the same decimals.
- Scale (px): 13, 15, 17 (body), 22, 30, 44, 68. Verdict uses `clamp()` between 44 and 68. No size outside the scale.
- No all-caps labels. No letter-spaced eyebrows. No monospace.
- Units are set smaller and quieter than their number: **187.4** km.
- The stylesheet defines `--font-sans` and `--font-condensed` on `<html>`. Canvas text reads those; no font name is hard-coded in the drawing.

## Layout

Left aligned, one wide column, generous outer margin. The floor spans the full content width. No cards. No pills. No boxes around sections: space separates them, and a rule appears only where space can't do the job (table rows).

```
Qadam   Sample warehouse, Tue 14 Oct                 EN   ◐   Open a pick log

This shift walked 187.4 km.
61.2 km of it was for nothing.
That is 14 h of walking. About €255 a day at €18 an hour.

 walked 187.4 km      wasted 61.2 km                 Walked | Best order
┌───────────────────────────────────────────────────────────────────────┐
│ ▌▌ ▌▌ ▌▌ ▌▌ ▌▌ ▌▌ ▌▌ ▌▌ ▌▌ ▌▌ ▌▌    racks as flat slabs               │
│ ▌▌ ▌▌ ▌▌ ▌▌ ▌▌ ▌▌ ▌▌ ▌▌ ▌▌ ▌▌ ▌▌    wear in graphite, waste in red    │
│ ■ door                                                                │
└───────────────────────────────────────────────────────────────────────┘
 ▶  06:02 ────────●──────────────────────────────── 14:11        1×

Three ways to get it back
Pick in a better order        −61.2 km    a sort rule on the pick list. No moves.
Put orders on one cart        −23.0 km    up to 4 orders a cart, 30 min apart
Move fast items closer        −17.6 km    40 swaps, once
All three together            −84.9 km

The worst trips                                     (rows: click to see it on the floor)
Pickers
How this was counted
```

The verdict sentence is real text, written from the numbers. Red is on the wasted figure because that figure is waste, not for emphasis.

Phone: same order, one column. The floor rotates so aisles run across the screen if that gives it more room. Tables keep at most three columns.

## The floor drawing

- A plan, drawn like a plan. Racks are flat `--rack` slabs between the aisles, with a gap at each cross aisle. No 3D, no isometric, no shadows, no grid.
- The door is a small `--tape` square on the front cross aisle, with the word "Door".
- Aisle names along the front in `--quiet`, thinned out when crowded.
- Trails: 1 px (device pixel aware) strokes in `--ink` at low alpha, so repeated walking darkens. A busy aisle reads as worn.
- Waste: where the recorded route walks a stretch the best route does not need, the stroke is `--waste`. Same weight, a little more alpha.
- "Best order" view: the same shift, redrawn with the best routes. No red. Visibly lighter. Switching views crossfades in 200 ms.
- Replay: the shift plays in about 20 seconds by default. Each picker is a small ink dot. The trail builds behind them. The counters tick. Scrub with the slider, space to play and pause, left and right arrows to step.
- One trip selected: the rest of the exposure fades back, the trip is drawn firmly, stops are numbered in visiting order, recorded against best.
- Hover or tap an aisle: how many times it was walked.
- Reduced motion: no replay autoplay; the finished exposure is shown and the slider still works.

## Motion

150 to 250 ms, ease-out, never a bounce. Nothing loops for decoration. The only motion that plays without being asked is the first replay of the sample when the page opens, once.

No spinners. While a file is read, the floor draws itself as far as it is known and the counts climb in place: "Reading 48,112 picks".

## Controls

Radix primitives (the `radix-ui` package), styled here in the shadcn manner: `src/app/ui/*.tsx`, one file per control, variants with `class-variance-authority`. No native select, checkbox, dialog or range input. No default library look showing through.

- Buttons: ink on floor. The primary action is a solid ink button. There is one primary action on a screen.
- Radius: 6 px on controls, 0 on the floor drawing and tables. Not one radius on everything.
- Focus: 2 px ink outline, 2 px offset, always visible for keyboard.
- Hit targets at least 40 px on touch.

## States to design

Sample (first open), reading a file, check the reading, verdict, one trip selected, a file we can't read, a file with rows we skipped ("Skipped 212 rows: 180 had no location, 32 had a date we couldn't read"), a log with nothing to save ("This shift was already walked close to the shortest way: 1.8% over"), a layout we can't model, print.

## Never

Cards for everything, pills, badges, gradients, glow, drop shadows as decoration, spinners, a welcome pop-up, emoji, all-caps labels, em dashes in copy, arrows appended to links, more than one accent colour.
