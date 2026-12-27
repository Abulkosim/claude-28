# Qadam

*Qadam* is Uzbek for "step".

Drop a warehouse pick log. Qadam redraws the shift on the floor, counts the metres that were walked for nothing, and says how to get them back. Nothing leaves the browser.

## Who it is for

A warehouse manager or a WMS person with an export from their system and ten minutes. They know their building. They don't know how much of the walking is waste, and nobody has shown it to them as a number they can defend.

## What it answers

1. How far did the shift walk?
2. How much of that was for nothing? (Same picks, same trips, only a better order. No change to the building.)
3. What else is there if we change how we work? (Carts that take several orders. Fast items closer to the door.)
4. What is that in hours and money?

## The numbers, and why they hold

- **Walked.** For each trip: depot, the picks in the order they were scanned, depot, by the shortest way through the aisles. If the trips and the floor were read right, the real walk was at least this long. Say it with that condition, never without.
- **Best order.** The shortest route that visits the same picks. For a one-block warehouse this is proven shortest (Ratliff and Rosenthal, 1983). For trips with few stops it is proven by exhaustive search. Otherwise it is the best found, and we say so.
- **Wasted** = walked − best order. This is the headline. It needs no new carts and no moves, but the system has to work out the order of each trip.
- **Sort the list.** What one fixed order, by aisle and bay, would save against the walk as it was. It is part of the wasted metres, and the cheapest part to get. Shown as a number, or as a sentence when it saves nothing.
- **Carts.** Orders that start within a time window are put on one cart, up to a limit. The number is what this adds on top of the best order.
- **Slots.** Swap the contents of busy far locations with quiet near ones. A short list of swaps, with the metres each one saves. The number is what they add on top of the best order, the sum of the list.
- The ways overlap and do not add up. "All together" is computed, not summed.
- Swaps are chosen and measured on the same log: what this shift would have saved, not a forecast.
- **How trips were cut** decides the headline more than anything else, so it is the first thing to check: by a trip column, by that column and long pauses, each order on its own, orders joined when there was no time to go to the door between them, or by pauses. The check screen says the rule and what the trips look like, and lets the person choose another. The verdict and the report name it.
- Under 2 km of walking, every table and counter is in metres. Under 50 picks there is no sum for a year.

## What it does not know

Say these on the screen, in plain words, near the numbers they affect.

- Vertical travel, lifts, ladders, waiting, searching. Only horizontal walking is counted.
- Bin sizes. A swap is a suggestion to check, not an order.
- One-way aisles, blocked aisles, congestion.
- Warehouses that are not parallel aisles (mezzanines, several floors, odd shapes).

## The flow

1. **Open.** The page opens on the sample warehouse, already audited. The verdict sentence is the first thing on screen. One quiet line says the data is a made-up sample and invites a real file.
2. **Drop a file** (CSV, TSV, XLSX). Read in the browser.
3. **Check the reading.** One screen: which column is what, how a location code is cut (aisle, bay, level), and a live drawing of the floor we think it describes. A few physical numbers with defaults (bay length, aisle spacing, where the door is). What we doubt about the reading is said first, then how the trips were cut. If the file also has put-aways or cancelled lines, the person sees which kinds of rows count as picks. The person fixes what is wrong and goes on. If the reading is confident, they can just press Enter.
4. **The verdict.** Sentence, floor, replay, the ways to walk less, the worst trips, the pickers, how it was counted.
5. **Take it away.** A one-page report to print or save as PDF. Copy the verdict as text.

## Words

Follow `/home/user/a-stack/taste/words.md` in spirit: the point first, short sentences, everyday words, no em dashes, sentence case. Name things the way a warehouse person would.

| Not this | This |
| --- | --- |
| Routing optimisation potential: 32.6% | 61 km of it was for nothing. |
| Tour | Trip |
| Depot | Door (or "pack station" when the file says so) |
| Batching | Carts |
| Slotting | Move fast items closer |
| S-shape heuristic | Sort the pick list by aisle and bay |
| Optimal routing | The shortest order for every trip |
| Upload failed | Couldn't read this file. It looks like a PDF. Export it as CSV or Excel. |
| No data | No pick log yet. Drop one here. |
| Processing… | Reading 48,112 picks |

## Languages

English, Russian, Uzbek (Latin), Chinese (Simplified). Numbers and dates follow the language. English is the source.

## Money and time

Metres are facts. Hours and money are the person's assumptions and are shown as such, next to the number, editable in place: walking speed (default 1.2 m/s), cost of an hour (its default follows the language), working days a year. Hours and money are for one working day, also when the log covers several.

The log is cut where nobody picks for 4 hours or more. A stretch of up to 24 hours belongs to the date of its middle, and stretches with the same date are one day; a longer stretch counts its length in days, rounded.
