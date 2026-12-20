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
  let reads = 0, failRead = false, duplicateRead = false;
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
      if (duplicateRead) return route.fulfill({ json: { lines: [{ latex: "xx+1=y" }] } });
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
  assert.ok(await page.evaluate(() => [...document.fonts].some(face =>
    face.family === "Inter" && face.status === "loaded")), "Inter should load before drawing");
  assert.match(await page.locator(".board-tool").first().evaluate(el => getComputedStyle(el).fontFamily), /^Inter\b/);
  // Keyboard entry lands on the active theme and Escape returns to the toolbar.
  const board = page.getByRole("button", { name: "Board", exact: true });
  await board.focus();
  await page.keyboard.press("Enter");
  const settings = page.getByRole("region", { name: "Board settings" });
  await settings.getByRole("button", { name: "White", pressed: true }).and(page.locator(":focus")).waitFor();
  for (const [width, height] of [[320, 568], [480, 320], [844, 390], [1280, 720]]) {
    await page.setViewportSize({ width, height });
    assert.ok(await settings.evaluate(el => {
      const { left, top, right, bottom } = el.getBoundingClientRect();
      return left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight &&
        el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1;
    }), "All Board actions should be visible at " + width + " x " + height);
  }
  await page.keyboard.press("Escape");
  await board.and(page.locator(":focus")).waitFor();
  assert.equal(await board.getAttribute("aria-expanded"), "false");
  await click("Zoom");
  const reset = page.getByRole("button", { name: "Reset view" });
  const zoomValue = reset.locator("[aria-live]");
  assert.equal(await zoomValue.innerText(), "85%");
  await click("Zoom in");
  assert.equal(await zoomValue.innerText(), "106%");
  await reset.click();
  assert.equal(await zoomValue.innerText(), "85%");
  // Scrolling over the panel leaves the board alone. The wheel works without Ctrl.
  await page.mouse.wheel(0, -100);
  await page.mouse.move(240, 180);
  await page.mouse.wheel(0, -100);
  await reset.getByText("102%").waitFor();
  await page.waitForFunction(() => {
    const t = document.querySelector("canvas").getContext("2d").getTransform();
    return Math.abs(t.a - 1.02) < 0.001 && Math.abs(t.e + 48) < 0.01 && Math.abs(t.f + 36) < 0.01;
  });
  await page.mouse.wheel(0, 100);
  await reset.getByText("85%").waitFor();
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
  await editor.fill("x+5=1\nx=4");
  await click("Check work");
  await page.getByText(/Line 1 gives x = -4/).waitFor();
  await click("Edit line 2");
  assert.equal(await editor.evaluate(e => e.value.slice(e.selectionStart, e.selectionEnd)), "x=4");
  await page.keyboard.insertText("x=-4");
  assert.equal(await page.locator(".work-check").count(), 0);
  await click("Check work");
  await page.getByText("Same solution as line 1.").waitFor();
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
  assert.match(await graph.evaluate(el => el.getContext("2d").font), /\bInter\b/);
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
  assert.equal(report.complete, true);
  assert.equal(report.verified.checked, 0);
  assert.equal(report.labelsChangedSinceCheck, false);
  assert.equal(report.topics.reduce((n, group) => n + group.checked, 0), 10);
  assert.equal(report.results.some(row => "strokes" in row), false);
  console.log("Exact matches:", report.results.filter(r => r.exact).length,
    "Differences:", report.results.filter(r => !r.exact).map(r => r.id));
  const dataset = JSON.parse(samples);
  await review.getByLabel("Sample", { exact: true }).selectOption("7");
  await transcription.fill(String.raw`\begin{vmatrix}2&3\\1&1\end{vmatrix}=2-3=1`);
  await click("Verify transcription");
  await review.getByText(/Labels changed/).waitFor();
  const beforeRerun = page.waitForEvent("download");
  await click("Save results");
  const stale = JSON.parse(await readFile(await (await beforeRerun).path(), "utf8"));
  assert.equal(stale.labelsChangedSinceCheck, true);
  assert.deepEqual(stale.results, report.results);
  const verifiedDownload = page.waitForEvent("download");
  await click("Export verified (1)");
  const verified = JSON.parse(await readFile(await (await verifiedDownload).path(), "utf8"));
  assert.equal(verified.samples.length, 1);
  assert.deepEqual(verified.samples[0].strokes, dataset.samples[7].strokes);
  assert.equal(verified.samples[0].id, "board-7");
  assert.equal(verified.samples[0].verified, true);
  assert.equal(verified.samples[0].label, await transcription.inputValue());
  assert.equal(await page.evaluate(() => localStorage.getItem("board-samples")), saved);
  await click("Close");
  await page.locator("mjx-container svg").waitFor();

  // Keep the correction test deterministic even if the checkpoint improves.
  duplicateRead = true;
  await click("Slides");
  await click("Add slide");
  await click("Pen");
  await click("Close settings");
  const equation = [
    [[10,15],[40,45]], [[40,15],[10,45]], [[53,30],[83,30]], [[68,15],[68,45]],
    [[95,25],[105,15],[105,45]], [[120,25],[145,25]], [[120,35],[145,35]],
    [[160,15],[173,40],[186,15],[167,60]],
  ];
  for (const line of equation) await stroke(line.map(([x,y]) => [x + 200, y + 100]));
  await click("Select");
  await stroke([[180,95],[415,95],[415,180],[180,180],[180,95]]);
  await click("Read equation");
  assert.equal(await editor.inputValue(), "xx+1=y");
  assert.equal(await page.getByRole("button", { name: "Solve" }).count(), 0);
  await click("Keep xx");
  assert.equal(await editor.inputValue(), "xx+1=y");
  await click("Read again");
  await click("Use x+1=y");
  assert.equal(await editor.inputValue(), "x+1=y");
  await click("Solve");
  await page.getByRole("button", { name: "Put answer on board" }).waitFor();
  await page.locator('.equation-panel mjx-container').nth(1).locator('[data-c="2212"]').waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem("board-samples")), saved);

  await click("Slides");
  await click("Collect handwriting");
  const practice = page.getByRole("dialog", { name: "Collect handwriting" });
  await practice.getByText("0/50 examples verified").waitFor();
  for (const [width, height] of [[844,390], [390,844], [1280,720]]) {
    await page.setViewportSize({ width, height });
    assert.ok(await practice.evaluate(el => el.scrollHeight <= el.clientHeight + 1));
    assert.ok(await page.locator(".board-tool").evaluateAll(buttons =>
      buttons.every(el => el.offsetHeight >= 44 && el.offsetWidth >= 44)));
  }
  const pad = practice.locator(".practice-pad");
  const box = await pad.boundingBox();
  const write = line => stroke(line.map(([x,y]) => [box.x + x * 3, box.y + y * 3]));
  await write(equation[0]);
  await click("Undo stroke");
  assert.ok(await practice.getByRole("button", { name: "Check writing" }).isDisabled());
  for (const line of equation) await write(line);
  await click("Check writing");
  await practice.getByText("Different reading").waitFor();
  assert.equal(await practice.locator("code").textContent(), "xx+1=y");
  assert.equal(await page.evaluate(() => localStorage.getItem("board-samples")), saved);
  await click("Save & next");
  await practice.getByText("1/50 examples verified").waitFor();
  const collection = await page.evaluate(() => JSON.parse(localStorage.getItem("board-samples")));
  assert.deepEqual(collection[0], JSON.parse(saved)[0]);
  assert.equal(collection[1].label, "x+1=y");
  assert.equal(collection[1].verified, true);
  assert.equal(collection[1].strokes.length, equation.length);
  await click("Skip");
  await click("Close");
  assert.equal(await editor.inputValue(), "x+1=y");
  await click("Slides");
  await click("Collect handwriting");
  await practice.getByText("1/50 examples verified").waitFor();
  await click("Close");
  await click("Slides");
  await click("Review handwriting");
  await click("Run check");
  await review.getByText("2/2 checked").waitFor();
  await review.getByLabel("Sample", { exact: true }).selectOption("1");
  assert.equal(await transcription.inputValue(), "x+1=y");
  assert.equal(await review.locator("code").first().textContent(), "xx+1=y");
  await review.getByLabel("Find differences").selectOption("repeated");
  await review.getByText("Repeated x", { exact: true }).waitFor();
  await review.locator("summary").click();
  await review.getByText(/Verified labels only/).waitFor();
  await click("Close");
  assert.deepEqual(external, []);
  assert.deepEqual(errors, []);
  console.log("Passed offline read, retry, math, recovery, export, replacement, correction and practice.");
} finally {
  await browser.close();
}
