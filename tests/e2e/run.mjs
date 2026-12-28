// End-to-end check of the built app in a real browser.
// Run after `npm run build`: it serves `dist`, opens every fixture, and compares what the page
// says with what the command line says for the same file. Exit code 0 means every check passed.
//
//   node tests/e2e/run.mjs            run the checks
//   node tests/e2e/run.mjs --shots    also write the README screenshots to docs/

import { spawn, execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const fixtures = join(root, "tests", "fixtures");
const shots = process.argv.includes("--shots");
const PORT = 4179;
const URL = `http://localhost:${PORT}/`;

if (!existsSync(join(root, "dist", "index.html"))) {
  console.error("No dist/ folder. Run `npm run build` first.");
  process.exit(1);
}

let failed = 0;
let passed = 0;
function check(name, ok, detail = "") {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${!ok && detail ? `\n       ${detail}` : ""}`);
}

/** What the command line says for a file, as the page would word the two headline numbers. */
function cli(file, flags = []) {
  const out = execFileSync("node", [join(root, "cli", "qadam.mjs"), "audit", file, "--json", "--anyway", ...flags], {
    cwd: root,
    maxBuffer: 1 << 28,
  });
  const { result } = JSON.parse(out.toString());
  return { walked: result.metres.walked, best: result.metres.best, tours: result.counts.tours, metres: result.metres };
}
const km = (m) => (m / 1000).toFixed(1);

const server = spawn("npx", ["vite", "preview", "--port", String(PORT), "--strictPort"], { cwd: root, stdio: "ignore" });
const stop = () => server.kill();
process.on("exit", stop);

async function up() {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(URL)).ok) return;
    } catch {
      /* not yet */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("the preview server did not start");
}

async function main() {
  await up();
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: shots ? 2 : 1 });
  const page = await context.newPage();

  const errors = [];
  const outside = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("request", (r) => {
    const u = r.url();
    if (!u.startsWith(URL) && !u.startsWith("data:") && !u.startsWith("blob:")) outside.push(u);
  });

  // The page replays the shift once when it opens. For a still picture, send the replay to its end.
  const settle = async (pg) => {
    const slider = pg.getByRole("slider").first();
    await slider.focus();
    await pg.keyboard.press("End");
    await pg.evaluate(() => {
      document.activeElement?.blur();
      window.scrollTo(0, 0);
    });
    await pg.waitForTimeout(900);
  };
  const headline = () => page.locator("h1").first().innerText();
  const verdict = async () => {
    await page.waitForFunction(() => /\d/.test(document.querySelector("h1")?.textContent ?? "") && !document.querySelector("[aria-busy=true]"), null, {
      timeout: 60_000,
    });
    return (await headline()).replace(/\s+/g, " ");
  };
  const open = async (name) => {
    await page.setInputFiles("input[type=file]", join(fixtures, name));
  };
  const onCheck = () => page.getByRole("heading", { name: "Check the reading" }).waitFor({ timeout: 30_000 });
  const count = async () => {
    const go = page.getByRole("button", { name: "Count the steps" });
    const anyway = page.getByRole("button", { name: "Count anyway" });
    await Promise.race([go.waitFor(), anyway.waitFor()]);
    if (await go.isVisible()) await go.click();
    else await anyway.click();
  };

  // 1. The sample opens by itself and matches the command line.
  await page.goto(URL);
  const sampleCsv = join(root, "node_modules", ".cache-qadam-sample.csv");
  execFileSync("sh", ["-c", `node "${join(root, "cli", "qadam.mjs")}" sample > "${sampleCsv}"`], { cwd: root });
  const sample = cli(sampleCsv);
  let h = await verdict();
  check("sample: walked matches the command line", h.includes(km(sample.walked)), `${h} vs ${km(sample.walked)}`);
  check("sample: wasted matches the command line", h.includes(km(sample.walked - sample.best)), `${h} vs ${km(sample.walked - sample.best)}`);
  check("sample: the floor is drawn", (await page.locator("canvas").count()) > 0);
  // Each way to walk less is what that way adds, and the page shows the command line's five numbers.
  {
    const m = sample.metres;
    const text = (await page.locator("body").innerText()).replace(/\s+/g, " ");
    for (const [name, saved] of [
      ["a fixed sort", m.walked - m.sorted],
      ["the shortest order", m.walked - m.best],
      ["carts, on top of the shortest order", m.best - m.batched],
      ["swaps, on top of the shortest order", m.best - m.slotted],
      ["all together", m.walked - m.combined],
    ]) {
      check(`sample: ${name} saves what the command line says`, text.includes(`\u2212${km(saved)}`), `\u2212${km(saved)} km not on the page`);
    }
  }
  if (shots) {
    mkdirSync(join(root, "docs"), { recursive: true });
    await settle(page);
    await page.screenshot({ path: join(root, "docs", "verdict.png") });
  }

  // 2. The replay ends on the headline numbers.
  await settle(page);
  const counters = (await page.locator("body").innerText()).replace(/\s+/g, " ");
  const tail = counters.slice(counters.lastIndexOf("1\u00d7"));
  check(
    "replay: counters end on the totals",
    tail.includes(km(sample.walked)) && tail.includes(km(sample.walked - sample.best)),
    tail.slice(0, 80),
  );

  // 3. Best order removes the red sentence's number from the drawing but not the headline.
  await page.keyboard.press("b");
  await page.waitForTimeout(500);
  if (shots) await page.screenshot({ path: join(root, "docs", "best-order.png") });
  await page.keyboard.press("b");

  // 4. Languages.
  for (const [label, word] of [
    ["Русский", "впустую"],
    ["Oʻzbekcha", "km"],
    ["简体中文", "公里"],
  ]) {
    await page.getByRole("button", { name: /^(Language|Язык|Til|语言)$/ }).first().click();
    await page.getByRole("menuitemradio", { name: label }).or(page.getByRole("menuitem", { name: label })).first().click();
    await page.waitForTimeout(200);
    h = await headline();
    check(`language ${label}: headline is translated`, h.includes(word) && !/This shift/.test(h), h);
    if (shots && label === "Русский") {
      await settle(page);
      await page.screenshot({ path: join(root, "docs", "verdict-ru.png") });
    }
  }
  await page.getByRole("button", { name: /^(Language|Язык|Til|语言)$/ }).first().click();
  await page.getByRole("menuitemradio", { name: "English" }).or(page.getByRole("menuitem", { name: "English" })).first().click();

  // 5. Every fixture, read with its defaults, gives the command line's numbers.
  // The last three are the trip cases that used to go wrong: orders chained on a cart with no cart
  // column, a cart number kept all week, and a transaction log where only some rows are picks.
  for (const name of ["split-columns.csv", "sklad-smena.csv", "wave-export.xlsx", "already-good.csv", "carts-no-column.csv", "cart-reused.csv", "transactions.csv"]) {
    await open(name);
    await onCheck();
    if (shots && name === "sklad-smena.csv") {
      await page.waitForTimeout(1000);
      await page.screenshot({ path: join(root, "docs", "check.png") });
    }
    await count();
    h = await verdict();
    const want = cli(join(fixtures, name));
    check(`${name}: walked matches the command line`, h.includes(km(want.walked)), `${h} vs ${km(want.walked)} km`);
    const wasted = want.walked - want.best;
    const shown = wasted >= 1000 ? `${km(wasted)}km` : `${Math.round(wasted)}m`;
    if (wasted >= 100) check(`${name}: wasted matches the command line`, h.replace(/\s/g, "").includes(shown), `${h} vs ${shown}`);
  }

  // 6. Files that are not logs get a plain answer.
  for (const [name, word] of [
    ["not-a-log.pdf", "PDF"],
    ["empty.csv", "empty"],
  ]) {
    await open(name);
    await page.getByRole("heading", { name: "Couldn't read this file." }).waitFor({ timeout: 15_000 });
    const text = await page.locator("main").innerText();
    check(`${name}: says why`, text.includes(word), text.slice(0, 200));
  }

  // 7. A reading that looks wrong is stopped before the number.
  await page.setInputFiles("input[type=file]", {
    name: "no-order.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "time,location\n" +
        Array.from({ length: 400 }, (_, i) => {
          const s = 6 * 3600 + i * 40;
          const t = `2026-10-13 ${String(Math.floor(s / 3600)).padStart(2, "0")}:${String(Math.floor(s / 60) % 60).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
          return `${t},${"ABCDEFGH"[(i * 7) % 8]}-${1 + ((i * 13) % 30)}-${1 + (i % 4)}`;
        }).join("\n"),
    ),
  });
  await onCheck();
  check("no order column: the count is held back", await page.getByRole("button", { name: "Count anyway" }).isVisible());
  if (shots) {
    await page.waitForTimeout(1000);
    await page.screenshot({ path: join(root, "docs", "doubt.png") });
  }

  // 8. The report is one page.
  await open("sklad-smena.csv");
  await onCheck();
  await count();
  await verdict();
  await page.goto(`${URL}#report`);
  await page.waitForTimeout(800);
  await page.emulateMedia({ media: "print" });
  const pdf = await page.pdf({ format: "A4", printBackground: true });
  const pages = (pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;
  check("report: one page", pages === 1, `${pages} pages`);
  await page.emulateMedia({ media: "screen" });
  if (shots) await page.screenshot({ path: join(root, "docs", "report.png"), fullPage: true });

  // 9. Night and phone, for the README.
  if (shots) {
    await page.goto(URL);
    await verdict();
    await page.keyboard.press("t").catch(() => {});
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const p2 = await phone.newPage();
    await p2.goto(URL);
    await p2.waitForFunction(() => /\d/.test(document.querySelector("h1")?.textContent ?? ""), null, { timeout: 60_000 });
    await settle(p2);
    await phone.close();
    const night = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: "dark" });
    const p3 = await night.newPage();
    await p3.goto(URL);
    await p3.waitForFunction(() => /\d/.test(document.querySelector("h1")?.textContent ?? ""), null, { timeout: 60_000 });
    await settle(p3);
    await p3.screenshot({ path: join(root, "docs", "verdict-night.png") });
    await night.close();
  }

  check("no console errors", errors.length === 0, errors.slice(0, 5).join(" | "));
  check("no request leaves the page", outside.length === 0, outside.slice(0, 5).join(" | "));

  await browser.close();
}

main()
  .catch((e) => {
    failed++;
    console.error(e);
  })
  .finally(() => {
    stop();
    console.log(`\n${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
  });
