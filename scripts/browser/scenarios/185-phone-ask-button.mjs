// In a fight on a phone Ask took a row of its own from the chronicle: 41 px
// of a pane that keeps 72. It is a 40x40 round button over the story's top
// right corner now, its name left to a screen reader, and an opaque panel
// below it inside the story column with the list scrolling and the question
// box in view. A table without a fight keeps the full row and its visible
// name. Measured at two phone sizes, by night and by day,
// clean under axe with the panel open and closed.
import { axeViolations, check, eventually, sleep, untilStill } from "../lib.mjs";

const SIZES = [
  { width: 412, height: 892, name: "412x892" },
  { width: 360, height: 640, name: "360x640" },
];
const FINGER = 40;
const TOLERANCE = 0.5;
const KEYBOARD_TOLERANCE = 1.5;

const round = (value) => Math.round(value * 10) / 10;

const scenario = {
  name: "phone-ask-button",
  viewports: ["phone"],
  async run(t) {
    const { page, root, ids } = t;
    const chat = page.locator(`${root}.cine-chat`).first();
    const log = page.locator(`${root}.cine-chat > .session-transcript`).first();
    const box = page.locator(`${root}[data-tour="composer-input"] textarea`).locator("visible=true").first();
    const dock = page.locator(`${root}[data-ask-dock]`).first();
    const askButton = dock.locator('button[data-tour="ask-dm"]').first();
    const askPanel = dock.locator("div").first();
    const askField = dock.locator("textarea").first();
    const askSend = dock.getByRole("button", { name: "Ask", exact: true }).first();

    const boxOf = async (locator, label) => {
      const rect = await locator.boundingBox();
      check(rect, `${label} is on the screen`);
      return {
        left: rect.x,
        top: rect.y,
        right: rect.x + rect.width,
        bottom: rect.y + rect.height,
        width: rect.width,
        height: rect.height,
      };
    };
    const onTop = (locator) =>
      locator.evaluate((node) => {
        const rect = node.getBoundingClientRect();
        if (
          rect.width <= 0 ||
          rect.height <= 0 ||
          rect.left < -1 ||
          rect.top < -1 ||
          rect.right > window.innerWidth + 1 ||
          rect.bottom > window.innerHeight + 1
        ) {
          return false;
        }
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        return Boolean(hit && (hit === node || node.contains(hit)));
      });
    const lastLine = () =>
      log.evaluate((node) => {
        node.scrollTop = node.scrollHeight;
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
        let last = null;
        for (let text = walker.nextNode(); text; text = walker.nextNode()) {
          if (text.nodeValue?.trim()) last = text;
        }
        if (!last) return null;
        const range = document.createRange();
        range.selectNodeContents(last);
        const rects = range.getClientRects();
        const rect = rects[rects.length - 1];
        return rect ? { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom } : null;
      });
    const overlaps = (a, b) => a && b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    const expanded = async () => (await askButton.getAttribute("aria-expanded")) === "true";
    const openTable = async (campaignId) => {
      await t.open(`/campaigns/${campaignId}`);
      const tab = page.locator(`${root}nav.cine-bottombar`).getByRole("button", { name: "Table", exact: true }).first();
      await eventually(() => tab.count(), { timeoutMs: 30_000, label: "the Table tab" });
      await t.tap(tab);
      await eventually(async () => (await tab.getAttribute("aria-current")) === "page", {
        timeoutMs: 30_000,
        label: "the Table view",
      });
      await eventually(async () => (await log.count()) > 0 && (await box.count()) > 0, {
        timeoutMs: 30_000,
        label: "the table's chronicle and box",
      });
      await untilStill(page);
    };

    try {
      await openTable(ids.campaignId);
      if (await expanded()) await t.tap(askButton);
      await eventually(async () => !(await askPanel.isVisible()), { timeoutMs: 10_000, label: "the Ask panel closed" });

      for (const size of SIZES) {
        await page.setViewportSize({ width: size.width, height: size.height });
        for (const theme of ["dark", "light"]) {
          const where = `${size.name} in the ${theme} theme`;
          await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), theme);
          await untilStill(page);

          const ask = await boxOf(askButton, `the Ask button at ${where}`);
          check(
            Math.abs(ask.width - FINGER) <= TOLERANCE && Math.abs(ask.height - FINGER) <= TOLERANCE,
            `the Ask button is ${round(ask.width)}x${round(ask.height)} px at ${where} (40x40)`,
          );
          const chatBox = await boxOf(chat, `the story column at ${where}`);
          check(
            ask.left >= chatBox.left - TOLERANCE &&
              ask.right <= chatBox.right + TOLERANCE &&
              ask.right >= chatBox.right - 16 - TOLERANCE &&
              ask.top >= chatBox.top - TOLERANCE &&
              ask.top <= chatBox.top + 16 + TOLERANCE,
            `the Ask button sits in the story's top right corner at ${where} (${round(ask.left)},${round(ask.top)} to ${round(ask.right)},${round(ask.bottom)} in ${round(chatBox.left)},${round(chatBox.top)} to ${round(chatBox.right)},${round(chatBox.bottom)})`,
          );
          check(await dock.evaluate((node) => getComputedStyle(node).position === "absolute"), `the Ask button takes no row at ${where}`);
          check(
            (await dock.getByRole("button", { name: "Ask the GM", exact: true }).count()) === 1,
            `the Ask button keeps its accessible name at ${where}`,
          );
          const line = await lastLine();
          check(line, `the chronicle has a last line at ${where}`);
          check(!overlaps(ask, line), `the Ask button hides no last line at ${where} (${JSON.stringify(line)})`);

          const closedProblems = await axeViolations(page, `${root}[data-ask-dock]`);
          check(closedProblems.length === 0, `axe on the closed Ask button at ${where}: ${closedProblems.map((problem) => problem.id).join(", ")}`);
          await t.shot(`${size.name}-${theme}`);

          await t.tap(askButton);
          await eventually(() => askField.isVisible(), { timeoutMs: 10_000, label: `the Ask panel open at ${where}` });
          await untilStill(page);
          check(await expanded(), `the Ask button says its panel is open at ${where}`);
          const panel = await boxOf(askPanel, `the Ask panel at ${where}`);
          check(
            panel.left >= chatBox.left - TOLERANCE &&
              panel.top >= chatBox.top - TOLERANCE &&
              panel.right <= chatBox.right + TOLERANCE &&
              panel.bottom <= chatBox.bottom + TOLERANCE,
            `the Ask panel stays in the story column at ${where} (${JSON.stringify(panel)} in ${JSON.stringify(chatBox)})`,
          );
          check(
            panel.left >= -TOLERANCE && panel.top >= -TOLERANCE && panel.right <= size.width + TOLERANCE && panel.bottom <= size.height + TOLERANCE,
            `the Ask panel stays on the screen at ${where} (${JSON.stringify(panel)})`,
          );
          check(
            await askPanel.evaluate((node) => {
              const list = node.firstElementChild;
              return Boolean(list && getComputedStyle(list).overflowY === "auto");
            }),
            `the Ask list scrolls inside the panel at ${where}`,
          );
          const question = await boxOf(askField, `the question box at ${where}`);
          const send = await boxOf(askSend, `the Ask send button at ${where}`);
          for (const [name, rect] of [["question box", question], ["send button", send]]) {
            check(
              rect.left >= chatBox.left - TOLERANCE &&
                rect.right <= chatBox.right + TOLERANCE &&
                rect.top >= chatBox.top - TOLERANCE &&
                rect.bottom <= chatBox.bottom + TOLERANCE,
              `the Ask ${name} is in view inside the story column at ${where} (${JSON.stringify(rect)} in ${JSON.stringify(chatBox)})`,
            );
            check(
              rect.left >= -TOLERANCE && rect.right <= size.width + TOLERANCE && rect.top >= -TOLERANCE && rect.bottom <= size.height + TOLERANCE,
              `the Ask ${name} is on the screen at ${where} (${JSON.stringify(rect)})`,
            );
          }
          const openProblems = await axeViolations(page, `${root}[data-ask-dock]`);
          check(openProblems.length === 0, `axe on the open Ask panel at ${where}: ${openProblems.map((problem) => problem.id).join(", ")}`);
          await t.shot(`${size.name}-${theme}-ask`);

          if (theme === "dark") {
            const keyboardHeight = size.height - 300;
            const keyboardWhere = `${size.width}x${keyboardHeight} with the keyboard up in the dark theme`;
            const keyboardBox = { width: size.width, height: keyboardHeight };
            await askField.focus();
            check(await askField.evaluate((node) => node === document.activeElement), `the Ask field takes the focus at ${keyboardWhere}`);
            await page.setViewportSize({ width: size.width, height: keyboardHeight });
            await untilStill(page);
            await sleep(600);
            const floating = await dock.evaluate((node) => getComputedStyle(node).position === "absolute");
            if (keyboardHeight > 500) {
              check(floating, `the Ask dock still floats with the keyboard up at ${keyboardWhere}`);
              const field = await boxOf(askField, `the question box at ${keyboardWhere}`);
              const send = await boxOf(askSend, `the Ask send button at ${keyboardWhere}`);
              for (const [name, rect] of [["question box", field], ["send button", send]]) {
                check(
                  rect.left >= -KEYBOARD_TOLERANCE &&
                    rect.top >= -KEYBOARD_TOLERANCE &&
                    rect.right <= keyboardBox.width + KEYBOARD_TOLERANCE &&
                    rect.bottom <= keyboardBox.height + KEYBOARD_TOLERANCE,
                  `the Ask ${name} is whole on the screen without scrolling at ${keyboardWhere} (${JSON.stringify(rect)})`,
                );
              }
              check(await onTop(askField), `the question box is on top at ${keyboardWhere}`);
              check(await onTop(askSend), `the Ask send button is on top at ${keyboardWhere}`);
            } else {
              check(!floating, `the Ask dock returns to its row with the keyboard up at ${keyboardWhere}`);
              await askField.scrollIntoViewIfNeeded();
              await untilStill(page);
              const field = await boxOf(askField, `the question box at ${keyboardWhere}`);
              const send = await boxOf(askSend, `the Ask send button at ${keyboardWhere}`);
              for (const [name, rect] of [["question box", field], ["send button", send]]) {
                check(
                  rect.left >= -KEYBOARD_TOLERANCE &&
                    rect.top >= -KEYBOARD_TOLERANCE &&
                    rect.right <= keyboardBox.width + KEYBOARD_TOLERANCE &&
                    rect.bottom <= keyboardBox.height + KEYBOARD_TOLERANCE,
                  `the Ask ${name} is on the screen after scrolling at ${keyboardWhere} (${JSON.stringify(rect)})`,
                );
              }
              check(await onTop(askField), `the question box is on top after scrolling at ${keyboardWhere}`);
              check(await onTop(askSend), `the Ask send button is on top after scrolling at ${keyboardWhere}`);
              const scroller = await askField.evaluate((node) => {
                for (let at = node.parentElement; at; at = at.parentElement) {
                  const style = getComputedStyle(at);
                  if (style.overflowY === "auto" && at.scrollHeight > at.clientHeight + 1) {
                    return { name: at.className || at.tagName, scrollHeight: at.scrollHeight, clientHeight: at.clientHeight };
                  }
                }
                return null;
              });
              check(Boolean(scroller), `an ancestor with overflow-y auto scrolls the Ask box at ${keyboardWhere} (${JSON.stringify(scroller)})`);
            }
            check(await askField.evaluate((node) => node === document.activeElement), `the Ask field keeps the focus at ${keyboardWhere}`);
            await page.setViewportSize({ width: size.width, height: size.height });
            await untilStill(page);
          }

          await t.tap(askButton);
          await eventually(async () => !(await askPanel.isVisible()), { timeoutMs: 10_000, label: `the Ask panel closed at ${where}` });
          await untilStill(page);
          check(!(await expanded()), `the Ask button says its panel is closed at ${where}`);
          check(await log.isVisible(), `the chronicle is back at ${where}`);
          const closingLine = await lastLine();
          check(closingLine, `the chronicle has a last line after closing at ${where}`);
          check(
            !overlaps(await boxOf(askButton, `the closed Ask button at ${where}`), closingLine),
            `the closed Ask button leaves the last line in view at ${where} (${JSON.stringify(closingLine)})`,
          );
          const closedAgain = await axeViolations(page, `${root}[data-ask-dock]`);
          check(closedAgain.length === 0, `axe on the Ask button closed again at ${where}: ${closedAgain.map((problem) => problem.id).join(", ")}`);
        }
      }
      await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));

      // A table without a fight keeps the strip: a full row over the box, its
      // name in view, at both phones and in both themes.
      await openTable(ids.quietId);
      if (await expanded()) await t.tap(askButton);
      await eventually(async () => !(await askPanel.isVisible()), { timeoutMs: 10_000, label: "the quiet table's Ask panel closed" });
      for (const size of SIZES) {
        await page.setViewportSize({ width: size.width, height: size.height });
        for (const theme of ["dark", "light"]) {
          const where = `the quiet table at ${size.name} in the ${theme} theme`;
          await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), theme);
          await untilStill(page);
          const quietDock = await boxOf(dock, `the Ask strip at ${where}`);
          const quietChat = await boxOf(chat, `the story column at ${where}`);
          const quietButton = await boxOf(askButton, `the Ask button at ${where}`);
          check(await dock.evaluate((node) => getComputedStyle(node).position !== "absolute"), `the Ask strip keeps its row at ${where}`);
          check(
            quietButton.width >= quietChat.width - 30 && quietDock.height > 30,
            `the Ask strip is a full row at ${where} (${round(quietButton.width)} of ${round(quietChat.width)} px wide, ${round(quietDock.height)} px tall)`,
          );
          check(
            (await dock.getByRole("button", { name: "Ask the GM", exact: true }).count()) === 1,
            `the Ask row keeps its accessible name at ${where}`,
          );
          const eyebrow = dock.locator("button .eyebrow").first();
          check(
            (await eyebrow.isVisible()) && Boolean((await eyebrow.textContent())?.trim()),
            `the Ask row still shows its name at ${where}`,
          );
          await t.shot(`quiet-${size.name}-${theme}`);
        }
      }
    } finally {
      await page.setViewportSize({ width: 412, height: 892 }).catch(() => {});
      await page.evaluate(() => (document.documentElement.dataset.theme = "dark")).catch(() => {});
    }
  },
};

export default scenario;
