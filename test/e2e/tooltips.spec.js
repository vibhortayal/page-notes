// Toolbar tooltips: custom, after about 400 ms, only on icon-only buttons, same text as the aria-label,
// and never while drawing or presenting.
const { test, expect, openOverlay, overlay, site } = require('./fixtures');
const URL_ARTICLE = site.ORIGIN + '/article';

const bar = (page, sel) => overlay(page).locator('#bar ' + sel);
const tip = (page) => overlay(page).locator('#tip');
const startOverlay = async (page, sw) => { await page.goto(URL_ARTICLE); await openOverlay(page, sw); };

test.describe('toolbar tooltips', () => {
  test('hover shows "Name (key)" after about 400 ms, matching the aria-label, and leaving hides it', async ({ page, sw }) => {
    await startOverlay(page, sw);
    const pen = bar(page, '[data-tool="pen"]');
    await pen.hover();
    await page.waitForTimeout(150);
    await expect(tip(page)).not.toHaveClass(/show/);
    await expect(tip(page)).toHaveClass(/show/, { timeout: 2000 });
    await expect(tip(page)).toHaveText('Pen (P)');
    await expect(pen).toHaveAttribute('aria-label', 'Pen (P)');
    const box = await tip(page).boundingBox();
    const btn = await pen.boundingBox();
    expect(box.y).toBeGreaterThanOrEqual(btn.y + btn.height);
    await page.mouse.move(400, 500);
    await expect(tip(page)).not.toHaveClass(/show/);
  });

  test('the laser button reads "Laser (L)"', async ({ page, sw }) => {
    await startOverlay(page, sw);
    await bar(page, '[data-tool="laser"]').hover();
    await expect(tip(page)).toHaveText('Laser (L)', { timeout: 2000 });
  });

  test('every icon-only button has a tooltip equal to its aria-label and no native title; buttons with words keep theirs', async ({ page, sw }) => {
    await startOverlay(page, sw);
    const info = await overlay(page).locator('#bar button').evaluateAll((bs) => bs.map((b) => ({
      tip: b.getAttribute('data-tip'), label: b.getAttribute('aria-label'), title: b.getAttribute('title'), text: b.textContent.trim(),
      icon: !!b.querySelector('svg') || b.textContent.trim() === 'T' || b.classList.contains('sw')
    })));
    const tipped = info.filter((i) => i.tip);
    expect(tipped.length).toBeGreaterThan(15);
    for (const i of tipped) { expect(i.tip).toBe(i.label); expect(i.title).toBeNull(); }
    for (const i of info.filter((x) => x.icon)) expect(i.tip, 'icon button without tooltip: ' + i.label).toBeTruthy();
    for (const i of info.filter((x) => !x.icon)) expect(i.tip).toBeNull();
  });

  test('no tooltip while the laser or the spotlight is on', async ({ page, sw }) => {
    await startOverlay(page, sw);
    await page.keyboard.press('l');
    await bar(page, '[data-tool="pen"]').hover();
    await page.waitForTimeout(700);
    await expect(tip(page)).not.toHaveClass(/show/);
    await page.keyboard.press('p');
    await page.keyboard.press('f');
    await page.mouse.move(400, 500);
    await bar(page, '[data-tool="rect"]').hover();
    await page.waitForTimeout(700);
    await expect(tip(page)).not.toHaveClass(/show/);
    await page.keyboard.press('f');
    await page.mouse.move(400, 500);
    await bar(page, '[data-tool="rect"]').hover();
    await expect(tip(page)).toHaveClass(/show/, { timeout: 2000 });
  });

  test('no tooltip while drawing, and a shown tooltip goes away when you start to draw', async ({ page, sw }) => {
    await startOverlay(page, sw);
    const pen = bar(page, '[data-tool="pen"]');
    await pen.hover();
    await expect(tip(page)).toHaveClass(/show/, { timeout: 2000 });
    await page.mouse.move(300, 400);
    await page.mouse.down();
    await expect(tip(page)).not.toHaveClass(/show/);
    await pen.hover();
    await page.waitForTimeout(700);
    await expect(tip(page)).not.toHaveClass(/show/);
    await page.mouse.up();
  });

  test('keyboard focus shows the tooltip too, and Esc closes the toolbar and the tooltip', async ({ page, sw }) => {
    await startOverlay(page, sw);
    await page.keyboard.press('Shift');
    await bar(page, '[data-act="undo"]').focus();
    await expect(tip(page)).toHaveText('Undo (Ctrl+Z)', { timeout: 2000 });
    await page.keyboard.press('Escape');
    await expect(bar(page, '').first()).not.toHaveClass(/open/);
    await expect(tip(page)).not.toHaveClass(/show/);
  });

  test('colour dots have names, not hex codes', async ({ page, sw }) => {
    await startOverlay(page, sw);
    await bar(page, '[data-color="#e5484d"]').hover();
    await expect(tip(page)).toHaveText('Red', { timeout: 2000 });
  });
});
