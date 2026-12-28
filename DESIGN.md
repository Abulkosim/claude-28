# Qadam design

The owner's general taste is in `/home/user/a-stack/taste/TASTE.md`. Read it first. This file is what is specific to Qadam.

## The idea

A warehouse floor already keeps a record of its shifts: the walkways wear. Qadam draws that wear. Each walkway carries a graphite band as wide as its traffic. The metres that did not need walking are drawn in red, the colour 5S floor marking already uses for scrap and waste.

So the page is the floor. It is not a dashboard with a map widget in it.

## The one thing you remember

**The floor.** The plan with the shift worn into it as bands of traffic, and the red inside them. Everything else on the page is quiet type on concrete.

Second, smaller: **the two counters** on the replay bar under the floor, walked and wasted, ticking in fixed-width digits while the shift replays.

## Colour

Red means waste. It is used for wasted metres and nothing else: not for errors, not for buttons, not for links, not for the logo. If a thing is red, it is metres nobody needed to walk. On screen it appears in three places: the headline, the counter and the drawing. Tables are ink, the wasted column in a heavier weight.

| Token | Day | Night | Use |
| --- | --- | --- | --- |
| `--floor` | `#E3E4E0` | `#1A1C1E` | page ground, the sealed concrete |
| `--rack` | `#C9CBC5` | `#2A2D30` | racks on the plan, quiet filled areas |
| `--lift` | `#F1F2EF` | `#232629` | a surface that sits above the floor: popovers, the open dialog, inputs. It has a 1 px rule and no shadow |
| `--ink` | `#14171A` | `#ECEEEA` | text, the walked trail |
| `--quiet` | `#565C61` | `#A2A8AC` | secondary text |
| `--rule` | `rgb(20 23 26 / .14)` | `rgb(236 238 234 / .16)` | the rare line |
| `--waste` | `#C8141E` | `#FF5347` | wasted metres, only |
| `--tape` | `#E2B400` | `#F2C200` | the door mark on the plan, only (floor tape yellow) |

Day and night are both designed. Night is the same floor with the lights off: trails become pale, red stays red. Follow the system setting, with a manual switch.

Errors and doubts about the reading are said in ink, with words. Not in red.

Check contrast: `--ink` on `--floor` and `--quiet` on `--floor` must pass WCAG AA for body text in both themes; `--waste` on `--floor` must pass AA for large text and is never used for small body text.

## Type

One family, two widths: **Roboto Flex** (variable, from `@fontsource-variable/roboto-flex`, bundled, no network). Normal width for text; the width axis pulled in to about 62 for the verdict and the counters, which gives the narrow, upright voice of bin labels and floor signs. It covers Latin, Cyrillic and Uzbek Latin. Chinese falls back to the system face (`"PingFang SC", "Microsoft YaHei", "Noto Sans SC"`).

Sofia Sans was the first choice and was dropped: it has no `ʻ` (U+02BB), which Uzbek needs in every other word. Checked in the font files, along with 24 other families. The letter `ʻ` itself comes from `src/app/fonts/turned-comma.woff2`, one Roboto Flex glyph that puts the ‘ shape on U+02BB.

- Condensed (wdth about 62), weight 600 to 700: the verdict sentence, the counters, big numbers.
- Normal width, 400 and 600: everything else.
- `font-variant-numeric: tabular-nums` on every number. Numbers in a column share a right edge and the same decimals.
- Scale (px): 13, 15, 17 (body), 22, 30, 44, 68. Verdict uses `clamp()` between 40 and 68. No size outside the scale.
- No all-caps labels. No letter-spaced eyebrows. No monospace.
- Beside a big number the unit is 0.66 of its size, in weight 500 (600 in Chinese), in the colour of the number: **197.8** km. In a table the unit is in the column head.
- The stylesheet defines `--font-sans` and `--font-condensed` on `<html>`. Canvas text reads those; no font name is hard-coded in the drawing.

## Layout

Left aligned, one wide column up to 1,680 px, generous outer margin. The first screen holds the headline, the whole plan with its door, and the replay bar, so the plan is limited in height, stands at the left with about two thirds of the width, and a table takes the rest: "Where the waste is", or the stops of the trip in hand. On wide screens the plan gets the extra. The table names the five worst places and puts all others in one last row, so the column adds up to the headline. The switch between "Walked" and "Best order" stands directly above the plan it changes. In "Best order" the table has its own title, and for a trip it lists the best order: number, location, metres from the last stop, no wasted column. The floor block is as tall as the taller of the plan and its side column, at every width and floor shape, so nothing can run into the replay bar. What the colours mean is said under the table, so that the plan keeps its height; under a low plan, and on a narrow window, it is said under the plan. No cards. No pills. No boxes around sections: space separates them, and a rule appears only where space can't do the job (table rows).

```
Qadam  Sample warehouse, made up, Tue 13 Oct        Report  EN  ☼  [Open a pick log]

This shift walked 197.8 km.
62.2 km of it was for nothing.
That is 14 h 24 min of walking. About €259 a day at €18 an hour.
Change how the work is organised and up to 137.3 km comes off.

Walked  Best order
 A  B  C  D  E  F  G  H                 Where the waste is
┌───────────────────────────┐           Place           Walked, km   Wasted, km
│ ▌▌ ▌▌ ▌▌ ▌▌ ▌▌ ▌▌ ▌▌ ▌▌   │           Front walkway         63.8         21.9
│ ▌▌ ▌▌ ▌▌ ▌▌ ▌▌ ▌▌ ▌▌ ▌▌   │           Back walkway          27.5         10.3
│ ▌▌ ▌▌ ▌▌ ▌▌ ▌▌ ▌▌ ▌▌ ▌▌   │           Aisle M               10.8          3.9
│ ▌▌ ▌▌ ▌▌ ▌▌ ▌▌ ▌▌ ▌▌ ▌▌   │           17 other aisles       81.6         21.9
│ ■ door                    │           The wider the band, the more often it
└───────────────────────────┘           was walked. Red is what the best order would not need.
 ▶  06:00 ───────────────●──── 13:36  1×     walked 197.8 km   wasted 62.2 km
Counted with 1.2 m bays, 3.4 m between aisles, the door at the left end, trips by the column tour_id. Change

Ways to walk less                  Less walking, km   Worth a day   What it takes
Sort the pick list by aisle and bay           −46.7          €195
The shortest order for every trip             −62.2          €259
Put orders on one cart                        −63.7          €266
Move fast items closer                        −21.3           €89
All together                                 −137.3          €572

The worst trips                         (rows: click to see it on the floor)
Pickers
How this was counted
```

The verdict sentence is real text, written from the numbers. Red is on the wasted figure because that figure is waste, not for emphasis.

Phone: same order, one column. The floor rotates so aisles run across the screen if that gives it more room. Tables keep at most three columns.

## The floor drawing

A flow map on a floor plan. Minard's map is the reference.

- A plan, drawn like a plan. Racks are flat `--rack` slabs between the aisles, with a gap at each cross aisle. No 3D, no isometric, no shadows, no grid.
- Each stretch of walkway carries one solid band, centred in the walkway. **Its width grows with the traffic there, but less than in proportion**: four times the passes is under twice as wide, so that a quiet aisle stays visible beside the trunk. One scale serves the whole drawing and both views. The legend therefore only says "the wider the band, the more often it was walked". The front cross aisle is a trunk that thins away from the door; an aisle tapers where people turn back.
- **Red is the wasted metres.** Inside a band, the red share of the width is the wasted share of the walking there. Each trip's red is spread over the stretches its best route would skip and adds up to that trip's waste, so the red on the whole map adds up to the headline number. Flat, no blur, no stacking.
- "Best order" view: the bands slim down to the best-route traffic and the red is gone. The switch animates the widths over 200 ms.
- Beside the list of swaps, and only there, racks are tinted, quietly, by how often the bays beside them were picked. Busy items stored far from the door show up as dark bays deep in the building.
- The door is a small `--tape` square on the front cross aisle, with the word "Door" where it can't touch anything. Aisle names sit on the far side, in `--quiet`, thinned when crowded.
- Replay: the shift plays in about 20 seconds by default. Each picker is a small dot with a short tail. The bands grow. The counters tick. Scrub with the slider, space to play and pause.
- One trip selected: the bands fade back, the trip's recorded route is drawn firmly with stops numbered in the order they were scanned, the best route for the same trip is dashed alongside.
- Hover or tap a walkway: how far it was walked and how much of that was wasted.
- Marks: a ring and a short label on a location, used to show the two ends of a proposed swap.
- Reduced motion: no autoplay; the finished drawing is shown and the slider still works.

## Motion

150 to 250 ms, ease-out, never a bounce. Nothing loops for decoration. The only motion that plays without being asked is the first replay of the sample when the page opens, once.

No spinners. While a file is read, the floor draws itself as far as it is known and the counts climb in place: "Reading 48,112 picks".

## Controls

Radix primitives (the `radix-ui` package), styled here in the shadcn manner: `src/app/ui/*.tsx`, one file per control, variants with `class-variance-authority`. No native select, checkbox, dialog or range input. No default library look showing through.

- One of a few with an explanation each: a list of radios with rules between them. Several of many: checkboxes with the count at the right.
- Buttons: ink on floor. The primary action is a solid ink button. There is one primary action on a screen.
- A choice between two or three views is words in a row, the chosen one in ink over a 3 px band. No box around them.
- Radius: 6 px on controls, 0 on the floor drawing and tables. Not one radius on everything.
- Focus: 2 px ink outline, 2 px offset, always visible for keyboard.
- Hit targets at least 40 px on touch.

## States to design

Sample (first open), reading a file, check the reading, verdict, one trip selected, a file we can't read, a file with rows we skipped ("Skipped 212 rows: 180 had no location, 32 had a date we couldn't read"), a log with nothing to save ("This shift was already walked close to the shortest way: 1.8% over"), a reading we doubt (said at the top of the check screen; if the headline would mislead, the first action leads to the fix and "Count anyway" is the second), a log where the chosen kinds of rows leave no picks, a log with no times, a layout we can't model, print (one page, A4 or Letter).

## Never

Cards for everything, pills, badges, gradients, glow, drop shadows as decoration, spinners, a welcome pop-up, emoji, all-caps labels, em dashes in copy, arrows appended to links, more than one accent colour.
