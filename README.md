# Qadam

Qadam means "step" in Uzbek. Drop a warehouse pick log on the page and it draws the shift on a plan of the floor, counts the metres that were walked for nothing, and says how to get them back.

![The verdict for the sample warehouse](docs/verdict.png)

It runs in the browser. The file is read on your machine and goes nowhere: the page makes no request after it has loaded, and there is a test for that.

## What you get

- **One sentence.** "This shift walked 197.8 km. 62.2 km of it was for nothing." Then the hours and the money, with the speed, the hourly cost and the working days as things you can change in the sentence.
- **The floor.** Every stretch of walkway is a band; the wider the band, the more often it was walked. The red part is what a better pick order removes. Press play and the shift replays.
- **Ways to walk less**, each with what it adds:
  - sort the pick list by aisle and bay (one fixed sort, set up once)
  - the shortest order for every trip (the system has to work it out per trip)
  - several orders on one cart, on top of the shortest order
  - fast items closer to the door, on top of the shortest order, with the list of swaps
  - all of them together, counted, not added up
- **The worst trips**, one click from seeing each on the floor as it was walked and as it could have been, stop by stop.
- **Something to take away**: a one-page report to print or copy, the swap list and the best pick order for every trip as CSV.
- English, Russian, Uzbek and Chinese.

| | |
|---|---|
| ![The same shift in the best order](docs/best-order.png) | ![Checking how the file was read](docs/check.png) |
| ![A reading that needs a look](docs/doubt.png) | ![The one-page report](docs/report.png) |
| ![In Russian](docs/verdict-ru.png) | ![At night](docs/verdict-night.png) |

## What it reads

A pick log is the list of every line picked: when, from which location, by whom. Most warehouse systems can export it as pick history or completed tasks.

- CSV, TSV and Excel (`.xlsx`). Commas, semicolons, tabs or pipes. UTF-8, UTF-16, Windows-1251, Windows-1252 and GB18030.
- Column names in English, Russian, Uzbek, German, French, Spanish, Polish, Turkish, Chinese and common system codes. Unknown names are guessed from the values and marked as unsure.
- It needs a time and a location. A picker, an order number and a cart or trip number make it better.
- Location codes such as `A-12-3`, `01-022-1`, `02R043` or aisle, bay and level in separate columns.

Before it counts, it shows what it read: which column is what, how trips were cut, how a location code is cut, and the floor it sees. A log often cannot say what a trip is, so that line comes first and can be changed: by the cart column, by order, orders joined when there was no time to reach the door between them, or a new trip after a pause.

If the reading looks wrong it says so, and holds the count back when the number would mean nothing: no order or trip column, a walk the clock has no room for, scans that were plainly not made at the shelf.

## What the numbers mean

- **Walked**: door, the picks in the order they were scanned, door, by the shortest way through the aisles. If the trips and the floor are right, and each pick was scanned at the shelf, the real walk was at least this long.
- **Best order**: the shortest way round the same picks. For a floor with one block of aisles it is proven shortest for every trip; for trips of up to 12 stops on any floor too. Longer trips on floors with cross aisles get a very good order, not a proven one, and the page says what share was proven.
- **For nothing**: the first minus the second. Same items, same trips, same floor.

What it does not know: lifts and ladders, waiting and searching, one-way aisles, bin sizes, and floors that are not parallel aisles. A log has no metres in it either: bay length, aisle spacing and whether two racks share an aisle are yours to set, and they change the result. The full list is in [KNOWN-ISSUES.md](KNOWN-ISSUES.md).

## Run it

```bash
npm install
```

```bash
npm run dev
```

Then open the address it prints. To build the static files into `dist/`:

```bash
npm run build
```

There is nothing to host besides those files, and nothing to pay for.

## Command line

The same counting, from a terminal:

```bash
node cli/qadam.mjs audit tests/fixtures/sklad-smena.csv --cross-every 18
```

```bash
node cli/qadam.mjs sample > sample.csv
```

`node cli/qadam.mjs --help` lists the options (floor sizes and shape, how trips are cut, cart size, JSON output). It exits with 2 when the reading needs a look first.

## Checks

```bash
npm run verify
```

That is the type check, about 670 unit tests, the build, and an end-to-end run in a real browser that opens every test file and compares what the page says with what the command line says.

The routing is checked hardest: the exact method for one block of aisles (Ratliff and Rosenthal, 1983) and the one for two to four blocks are compared with an exhaustive search on thousands of random floors in every test run. The reading is checked against about 200 awkward exports with a known right answer, most of them written by reviewers who had not seen the code's own tests.

## How it is built

TypeScript, React and Vite. The engine in `src/engine` has no browser or Node dependencies, so the page (in a worker), the command line and the tests all run the same code. The drawing in `src/floor` is one canvas. Controls are Radix primitives with their own styling. `PRODUCT.md` and `DESIGN.md` say what it is for and how it should look and talk.

## Licence

MIT
