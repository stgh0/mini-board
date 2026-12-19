import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";

// A fresh browser context with cache disabled by routing. Only the local
// board origin is reachable, including the real recognition endpoint.
const origin = new URL(process.argv[2] || "http://127.0.0.1:8011").origin;
assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(new URL(origin).hostname));
const browser = await chromium.launch({ channel: process.env.BOARD_BROWSER || "chrome" });
try {
  const page = await browser.newPage({ serviceWorkers: "block" });
  page.setDefaultTimeout(10000);
  const external = [], errors = [];
  let reads = 0, failRead = false;
  page.on("pageerror", err => errors.push(err.message));
  page.on("console", msg => {
    if (msg.type() === "error" && !msg.text().includes("503")) errors.push(msg.text());
  });
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) {
      external.push(url.href);
      return route.abort();
    }
    if (url.pathname === "/read") {
      reads++;
      if (failRead) return route.fulfill({ status: 503 });
    }
    return route.continue();
  });
  await page.goto(origin);
  assert.equal(await page.title(), "Classroom board");
  const click = name => page.getByRole("button", { name, exact: true }).click();
  const editor = page.getByRole("textbox", { name: "LaTeX of the equation" });
  const stroke = async ([start, ...points]) => {
    await page.mouse.move(...start);
    await page.mouse.down();
    for (const pt of points) await page.mouse.move(...pt, { steps: 8 });
    await page.mouse.up();
  };
  await page.locator("canvas").waitFor();
  await click("Zoom");
  const reset = page.getByRole("button", { name: "Reset view" });
  assert.equal(await reset.innerText(), "85%");
  await click("Zoom in");
  assert.notEqual(await reset.innerText(), "85%");
  await reset.click();
  assert.equal(await reset.innerText(), "85%");
  await click("Close settings");
  await stroke([[170,130],[230,190]]);
  await stroke([[230,130],[170,190]]);
  await click("Select");
  await stroke([[130,100],[270,100],[270,220],[130,220],[130,100]]);
  await click("Read equation");
  const first = await editor.inputValue();
  assert.ok(first.trim());
  await click("Read again");
  assert.equal(await editor.inputValue(), first);
  assert.equal(reads, 2);
  await editor.fill("x+1=3");
  await click("Solve");
  await page.getByRole("button", { name: "Put answer on board" }).waitFor();
  await page.locator("mjx-container svg").nth(1).waitFor();
  for (const [width, height] of [[390, 844], [1280, 720]]) {
    await page.setViewportSize({ width, height });
    assert.ok(await editor.evaluate(el => el.clientHeight >= el.scrollHeight - 1),
      "Solving must not collapse the editor");
    assert.ok(await page.locator(".equation-preview").evaluate(el => el.clientHeight > 20),
      "The input equation should still be visible");
  }
  assert.ok(await page.locator("mjx-container").nth(1).locator('[data-c="32"]').count(),
    "The result should contain the digit 2");
  await editor.fill("y=x^{2}");
  await click("Plot graph");
  const graph = page.locator("canvas").nth(1);
  await graph.waitFor();
  assert.ok(await graph.evaluate(el => {
    const pixels = el.getContext("2d").getImageData(0, 0, el.width, el.height).data;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 2] - pixels[i] > 100) return true;
    }
    return false;
  }), "The graph should contain a blue curve");
  await click("Close graph");
  assert.equal(await page.evaluate(() => localStorage.getItem("board-samples")), null);

  failRead = true;
  await click("Read again");
  await page.getByRole("alert").waitFor();
  await click("Resume editing");
  assert.equal(await editor.inputValue(), "y=x^{2}");
  await editor.fill("x");
  await click("Confirm sample");
  await click("Slides");
  const download = page.waitForEvent("download");
  await click("Export samples (1)");
  const file = await download;
  const data = JSON.parse(await readFile(await file.path(), "utf8"));
  assert.equal(data.format, "board-samples-v1");
  assert.equal(data.samples[0].label, "x");
  assert.equal(data.samples[0].strokes.length, 2);
  await click("Keep my writing");
  await stroke([[130,100],[270,100],[270,220],[130,220],[130,100]]);
  await click("Use verified text");
  assert.equal(await editor.inputValue(), "x");
  assert.equal(reads, 3);
  await click("Replace with neat equation");
  await page.locator("mjx-container svg").waitFor();
  failRead = false;
  await click("Slides");
  await click("Review handwriting");
  const review = page.getByRole("dialog");
  const transcription = review.getByLabel("Written transcription");
  assert.equal(await transcription.inputValue(), "x");
  await click("Run check");
  await review.getByText("1/1 checked").waitFor();
  const saved = await page.evaluate(() => localStorage.getItem("board-samples"));
  const picker = review.locator('input[type=file]');
  await picker.setInputFiles({ name: "invalid.json", mimeType: "application/json", buffer: Buffer.from("{}") });
  await review.getByRole("alert").waitFor();
  assert.equal(await transcription.inputValue(), "x");
  const samples = await readFile(new URL("../../ink-server/data/board-samples-cleaned.json", import.meta.url));
  await picker.setInputFiles({ name: "classroom.json", mimeType: "application/json", buffer: samples });
  await review.getByText(/classroom\.json/).waitFor();
  await click("Run check");
  await review.getByText("10/10 checked").waitFor({ timeout: 60000 });
  const reportDownload = page.waitForEvent("download");
  await click("Save results");
  const report = JSON.parse(await readFile(await (await reportDownload).path(), "utf8"));
  assert.equal(report.results.length, 10);
  assert.equal(report.checked, report.sampleCount);
  assert.equal(report.exactMatches, report.results.filter(r => r.exact).length);
  assert.equal(report.tokenErrorRate, report.tokenErrors / report.expectedTokens);
  console.log("Exact matches:", report.results.filter(r => r.exact).length,
    "Differences:", report.results.filter(r => !r.exact).map(r => r.id));
  const dataset = JSON.parse(samples);
  await review.getByLabel("Sample", { exact: true }).selectOption("7");
  await transcription.fill(String.raw`\begin{vmatrix}2&3\\1&1\end{vmatrix}=2-3=1`);
  await click("Verify transcription");
  const verifiedDownload = page.waitForEvent("download");
  await click("Export verified (1)");
  const verified = JSON.parse(await readFile(await (await verifiedDownload).path(), "utf8"));
  assert.equal(verified.samples.length, 1);
  assert.deepEqual(verified.samples[0].strokes, dataset.samples[7].strokes);
  assert.equal(verified.samples[0].id, "board-7");
  assert.equal(verified.samples[0].label, await transcription.inputValue());
  assert.equal(await page.evaluate(() => localStorage.getItem("board-samples")), saved);
  await click("Close");
  await page.locator("mjx-container svg").waitFor();
  assert.deepEqual(external, []);
  assert.deepEqual(errors, []);
  console.log("Passed offline read, retry, math, recovery, sample export and replacement.");
} finally {
  await browser.close();
}
