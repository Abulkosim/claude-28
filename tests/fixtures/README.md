# Fixtures

Made-up pick logs for the tests and for demos. No real warehouse, person or order is in them.

A script writes them, with the same bytes every run. Don't edit them by hand:

```
npx tsx tests/fixtures/make.ts
```

| File | What it stands for | Floor numbers to set |
| --- | --- | --- |
| `sklad-smena.csv` | A 1C-style shift report: Windows-1251, semicolons, two title lines, a totals row | Middle cross aisle after every 18 bays |
| `wave-export.xlsx` | A wave export from Excel: a title, real date cells, four orders on each wave | Two racks share an aisle |
| `split-columns.csv` | Aisle, bay and level in separate columns, tabs, American dates | Defaults |
| `already-good.csv` | Every trip already within 2% of the best order | Defaults |
| `not-a-log.pdf` | The wrong kind of file | |
| `empty.csv` | Nothing in it | |

`shapes.ts` holds the options each log is built from.
