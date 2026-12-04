import type { Locator, Page } from "@playwright/test";

/** The centre of an element's box on the page, in CSS pixels. */
async function centreOf(target: Locator): Promise<{ x: number; y: number }> {
  const box = await target.boundingBox();
  if (!box) {
    throw new Error("the element has no box: it is not shown");
  }
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/**
 * Whether a pointer at the centre of `target` reaches it: the topmost element there is `target` or one of its
 * descendants. False when something is drawn over it (an overlay, a mask). A scrolled-out element has no pointer target.
 */
export async function receivesPointer(target: Locator): Promise<boolean> {
  return target.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const topmost = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return topmost !== null && element.contains(topmost);
  });
}

/**
 * A mouse click at the centre of `target`, as a user's click: unlike `locator.click()` it does not wait for the element to
 * be free of overlays, so a click that lands on an overlay just does what the overlay does.
 */
export async function clickAtCentre(page: Page, target: Locator): Promise<void> {
  const { x, y } = await centreOf(target);
  await page.mouse.click(x, y);
}
