import { chromium } from "playwright";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  p.setDefaultTimeout(4500);
  p.on("pageerror", console.error);
  p.on("console", (m) => {
    if (m.type() === "error") console.log(m.text());
  });
  await p.goto(process.env.TEST_URL || "http://127.0.0.1:8766");
  await p.waitForTimeout(1000);
  await p.screenshot({ path: process.env.PREVIEW || "../preview.png" });
  const click = (text) => p.getByText(text, { exact: true }).first().click();
  await click("Запустить");
  await p.waitForTimeout(500);
  console.log(await p.locator(".clock").innerText());
  console.log(
    "pause ms",
    await p.evaluate(async () => {
      let start = performance.now();
      document.querySelector("header .primary").click();
      await new Promise(requestAnimationFrame);
      return [
        performance.now() - start,
        document.querySelector("header .primary").innerText,
      ];
    }),
  );
  for (const mode of ["3D", "План"]) {
    await click(mode);
    for (const target of [".tag.blue", ".tag:not(.blue)"]) {
      const label = p.locator(target);
      const b = await label.boundingBox();
      await p.mouse.move(b.x + 20, b.y + 12);
      await p.mouse.down();
      await p.mouse.move(b.x + 45, b.y + 12, { steps: 5 });
      await p.mouse.up();
      await p.waitForTimeout(300);
      if (Math.abs((await label.boundingBox()).x - b.x) < 5)
        throw Error("Drag failed " + target);
    }
  }
  await click("3D");
  await click("Поле");
  await click("Сброс");
  await p.getByLabel("Контроль").fill("10");
  await click("Новый опыт");
  await p.getByText(/Вне допуска/).waitFor();
  await click("Запустить");
  if(await p.getByText(/Похолодание/).count()) throw Error("Unexpected weather control");
  await click("Пауза");
  console.log(await p.locator("footer").innerText());
  console.log("ok");
} finally {
  await browser.close();
}
