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

- **Walked.** For each trip: depot, the picks in the order they were scanned, depot, by the shortest way through the aisles. The real walk was at least this long, so the waste we report is the low end.
- **Best order.** The shortest route that visits the same picks. For a one-block warehouse this is proven shortest (Ratliff and Rosenthal, 1983). For trips with few stops it is proven by exhaustive search. Otherwise it is the best found, and we say so.
- **Wasted** = walked − best order. This is the headline. It needs no new carts and no moves, only a different sort on the pick list.
- **Carts.** Orders that start within a time window are put on one cart, up to a limit. Shown as a separate number.
- **Slots.** Swap the contents of busy far locations with quiet near ones. A short list of swaps, with the metres each one saves. Shown as a separate number.
- The three do not add up. "All together" is computed, not summed.

## What it does not know

Say these on the screen, in plain words, near the numbers they affect.

- Vertical travel, lifts, ladders, waiting, searching. Only horizontal walking is counted.
- Bin sizes. A swap is a suggestion to check, not an order.
- One-way aisles, blocked aisles, congestion.
- Warehouses that are not parallel aisles (mezzanines, several floors, odd shapes).

## The flow

1. **Open.** The page opens on the sample warehouse, already audited. The verdict sentence is the first thing on screen. One quiet line says the data is a made-up sample and invites a real file.
2. **Drop a file** (CSV, TSV, XLSX). Read in the browser.
3. **Check the reading.** One screen: which column is what, how a location code is cut (aisle, bay, level), and a live drawing of the floor we think it describes. A few physical numbers with defaults (bay length, aisle spacing, where the door is). The person fixes what is wrong and goes on. If the reading is confident, they can just press Enter.
4. **The verdict.** Sentence, floor, replay, the three ways back, the worst trips, the pickers, how it was counted.
5. **Take it away.** A one-page report to print or save as PDF. Copy the verdict as text.

## Words

Follow `/home/user/a-stack/taste/words.md` in spirit: the point first, short sentences, everyday words, no em dashes, sentence case. Name things the way a warehouse person would.

| Not this | This |
| --- | --- |
| Routing optimisation potential: 32.6% | 61 km of it was for nothing. |
| Tour | Trip |
| Depot | Door (or "pack station" when the file says so) |
| Batching | Carts |
| Slotting | Slots, or "move fast items closer" |
| Upload failed | Couldn't read this file. It looks like a PDF. Export it as CSV or Excel. |
| No data | No pick log yet. Drop one here. |
| Processing… | Reading 48,112 picks |

## Languages

English, Russian, Uzbek (Latin), Chinese (Simplified). Numbers and dates follow the language. English is the source.

## Money and time

Metres are facts. Hours and money are the person's assumptions and are shown as such, next to the number, editable in place: walking speed (default 1.2 m/s), cost of an hour, working days a year.
