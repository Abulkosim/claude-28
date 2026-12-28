# Known issues

What Qadam does not do, gets wrong, or has not been tried on. It went through three rounds of independent review; this is what was left, and what no review could cover.

## Not tried

- **A real export from a real warehouse system.** Every file so far was made for testing: by the builders, and by reviewers who wrote several hundred awkward ones with a known right answer. The rules for cutting trips were tuned on those made-up files and will be weaker on real ones. The first real file will find something.
- **Safari, Firefox, a real phone, a screen reader, a real printer.** Everything was checked in Chromium, at desktop and phone sizes, and as PDF.
- **A native reader for Russian, Uzbek and Chinese.** The words were written and reviewed by a model. Warehouse terms differ from site to site.
- **60 frames a second on real hardware.** Frame times in a browser without a graphics card were about 1 ms on the sample and 4 to 7 ms at 100,000 picks, with single frames up to 25 ms while warming up.

## The number rests on three things the log cannot prove

The page says each of these, and says "if" in the one sentence that depends on them.

- **The floor.** A log has no metres in it. Bay length (1.2 m) and aisle spacing (3.4 m) are defaults to replace, and whether two racks share an aisle, whether odd and even bays face each other and whether there is a walkway across the middle cannot be seen in a log at all. Wrong settings can double the walk. A check against the clock catches gross errors only: a bay set to three times its length passed at normal picking speed. In review, every result that was still wrong without a warning was a run given the wrong floor settings.
- **The trips.** With a cart or trip column this is usually plain. Without one, Qadam joins orders that follow each other too fast to have been to the door, and says so with both readings. With no picker column it cannot do that, and warns. One pallet per trip on orders of several pallets cannot be expressed.
- **The scans.** "Walked" follows the order of the scans. Where lines are confirmed later (at the pack desk, or in bursts), the order is not the walk. Qadam stops when scans are evenly spaced whatever the distance, and warns when many moves are faster than a person walks. It stays silent when only a few trips are confirmed late (5% of trips moved the result by under 3% in tests).

## What the model of the floor leaves out

- Lifts, ladders, waiting, searching, and anything else that is not walking on the floor.
- One-way aisles, blocked aisles, congestion.
- Floors that are not parallel aisles: mezzanines, several storeys, odd shapes. Several floors or buildings in one log are laid side by side, with a warning.
- Bin sizes and weights. A proposed swap is a candidate to check, not an instruction.
- How many orders fit on a cart is counted in orders, not in volume or lines.
- Bays numbered up one side of an aisle and back down the other.

## Where a number is an estimate

- **Best order on floors with cross aisles, for trips of more than 12 stops**, is a very good order, not a proven one: 0.5% to 2.6% over the shortest on average in the last review, 16% on the worst single trip. This understates the waste. The page shows the share of trips that were proven.
- **Swap savings on floors with five or more blocks** are estimates, off by a couple of metres per swap in tests. The page says "about" there.
- **Swaps are picked greedily**, best first, on the same log they are measured on. The metres are what that shift would have saved, not a forecast. On very large logs with several blocks the search stops early and the page says the list may be incomplete.
- **Times to the minute.** Inside a minute the order of the file is taken as the order of the walk. Results on such logs were within about 3% of the truth in tests, twice a little over, and carry a warning.
- **Carts on very large logs** (over about 20,000 carts) compare orders in smaller groups for speed, which finds a little less saving.
- **The drawing.** Band width grows with traffic but less than in proportion, so a quiet aisle looks busier next to a busy one than it is. The red share of each band is the wasted share of that place. The numbers in the tables are exact.
- **Money defaults** (18 euros, 400 roubles, 25,000 soʻm, 30 yuan an hour) are round guesses to be replaced, not facts about wages.

## Reading files

Still wrong, with a warning that names it:

- Rows that are not picks when the column says so only in bare codes (601 / 602), and short picks. The person chooses which values count.
- Aisle and bay the other way round in a code where both are numbers. The clock usually gives it away and the page then asks.
- Location codes written as hexadecimal, or with long check digits.
- Order numbers on their own heading rows with the lines below them.
- Formulas in a workbook saved without values. Commas inside a field that is not quoted.
- The hour that repeats when clocks go back.

Wrong without a warning:

- Lines with a quantity of zero that were never walked to.
- Dates where half the pickers write the month first and half the day first, and every date reads both ways.
- A zone part in front of aisle names that interleave between zones (`01-A`, `02-B`, `01-C`).

Not read:

- KOI8-R and CP866 text, `.xls` (old Excel) and `.ods`. Save as `.xlsx` or CSV.
- Text separated by `^` or `:`, and fixed-width text. Headers spread over two rows.
- Password-locked workbooks (the message for these was never tested on a real one).

## The page

- **Inside a sandboxed frame**: printing is blocked there and the page says so and offers Copy; downloads may be blocked and fall back to copying. If the host does not send a cross-origin header for the files, the page stays blank in such a frame.
- **Where a browser forbids workers altogether**, a large file is counted on the page itself and the page freezes until it is done.
- **Reloading drops your file.** Nothing about a file is stored, by design, so a reload goes back to the sample and says so once.
- **One trip cannot be replayed** on its own; the replay is for the whole shift.
- **On a phone** the hardest trips are dense, and with 60 aisles the bands are thin.
- **A report with four or more overridden warnings** may run to a second page.
- **Very large logs.** 300,000 rows count in 12 to 16 seconds with ordinary trips and up to about 25 seconds with very long ones, using up to 1.3 GB of memory. A 150 MB file may not fit in a browser tab.
- **The main script is about 800 kB** (270 kB compressed), with the worker inlined so that it runs in sandboxed frames.

## Process

- The design brief asked for the impeccable tool (critique, audit, polish). Its site could not be reached from the build machine, so the design was reviewed against the owner's written taste by independent reviewers instead.
- Controls are Radix primitives styled by hand, because the shadcn registry could not be reached either.
- The fixes from the third review round were checked by the builder against the reviewers' files and by the end-to-end test, not by a fourth independent review.
