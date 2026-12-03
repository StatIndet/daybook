import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = process.env.DAYBOOK_TEST_URL || 'http://localhost:1313';
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({
  viewport: { width: 1440, height: 960 },
  timezoneId: 'America/Los_Angeles',
  reducedMotion: 'reduce',
});
const errors = [];
page.on('pageerror', error => errors.push(error.message));

const calendar = page.locator('[data-calendar-ready]');
const nav = page.locator('.calendar-nav-link');
const picker = calendar.locator('[data-calendar-month]');
const pickerLabel = picker.locator('[data-calendar-month-label]');
const pickerPopover = calendar.locator('[data-calendar-picker-popover]');
const pickerYear = pickerPopover.locator('[data-calendar-picker-year]');
const panel = calendar.locator('#calendar-day-panel');
const publishedDay = calendar.locator('[data-calendar-day="2026-12-02"]');
const updatedDay = calendar.locator('[data-calendar-day="2026-12-03"]');
const readings = calendar.locator('[data-calendar-tag="books-reading"]');
const allArticles = calendar.locator('[data-calendar-tag=""]');
const titles = () => publishedDay.locator('.calendar-day-article').allTextContents();
const panelTitles = () => panel.getByRole('link').allTextContents();
const expected = ['calendar-reading', 'calendar-walk'];

try {
  await page.clock.setFixedTime(new Date('2026-12-02T20:00:00Z'));
  await page.goto(base);
  assert.equal(await nav.locator('.material-symbol').textContent(), 'calendar_month');
  await nav.click();
  await calendar.waitFor({ state: 'visible' });
  assert.equal(await nav.getAttribute('aria-current'), 'page');
  assert.equal(await pickerLabel.textContent(), '2026年12月');
  assert.equal(await publishedDay.getAttribute('aria-current'), 'date');
  assert.deepEqual((await titles()).sort(), expected, 'Publication day contains both language versions of the collection');
  assert.equal(await updatedDay.locator('.calendar-day-article').count(), 0, 'Update date does not move the article');
  assert.equal(await calendar.locator('[data-calendar-articles]').evaluate(script => JSON.parse(script.textContent).length), 3,
    'The calendar lists articles from notes, with memos excluded');

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const pickerMotion = await picker.evaluate(async trigger => {
    const popover = document.getElementById(trigger.getAttribute('aria-controls'));
    async function toggle() {
      trigger.click();
      const animations = popover.getAnimations();
      const sliding = animations.some(animation => animation.transitionProperty === 'transform');
      await Promise.all(animations.map(animation => animation.finished));
      return { sliding, opacity: getComputedStyle(popover).opacity };
    }
    return [await toggle(), await toggle()];
  });
  assert.deepEqual(pickerMotion, [{ sliding: true, opacity: '1' }, { sliding: true, opacity: '0' }]);
  const lift = await publishedDay.evaluate(async day => {
    const rise = () => day.parentElement.getBoundingClientRect().top - day.getBoundingClientRect().top;
    const restingRise = rise();
    day.click();
    const transition = day.getAnimations().find(animation => animation.transitionProperty === 'transform');
    await transition?.finished;
    const style = getComputedStyle(day);
    return { animated: Boolean(transition), rise: rise() - restingRise, easing: style.transitionTimingFunction, shadow: style.boxShadow };
  });
  assert.ok(lift.animated && lift.rise > 0, 'Selecting a date animates the cell upward');
  assert.match(lift.easing, /cubic-bezier/);
  assert.notEqual(lift.shadow, 'none');
  assert.doesNotMatch(lift.shadow, /inset/);
  await panel.waitFor({ state: 'visible' });
  assert.deepEqual((await panelTitles()).sort(), expected);
  assert.match(await panel.textContent(), /A walk along the river\./);
  assert.match(await panel.textContent(), /Read three chapters in the morning\./);
  assert.equal(await panel.getByText('The walk began at the old bridge.', { exact: true }).count(), 0);
  const panelLink = panel.getByRole('link', { name: 'calendar-reading' });
  const restingColor = await panelLink.evaluate(link => getComputedStyle(link).color);
  await panelLink.hover();
  const hover = await panelLink.evaluate(async link => {
    await Promise.all(link.getAnimations().map(animation => animation.finished));
    const style = getComputedStyle(link);
    return { color: style.color, marker: style.backgroundSize };
  });
  assert.notEqual(hover.color, restingColor);
  assert.match(hover.marker, /^100% /);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const bounds = await panel.boundingBox();
  const grid = await calendar.locator('[data-calendar-grid]').boundingBox();
  assert.ok(bounds.x > grid.x + grid.width && bounds.x + bounds.width <= 1440);

  assert.equal(await readings.locator('[data-calendar-tag-count]').textContent(), '1', 'Canonical tag aliases count once');
  await readings.click();
  assert.equal(await readings.getAttribute('aria-pressed'), 'true');
  assert.deepEqual(await titles(), ['calendar-reading']);
  assert.deepEqual(await panelTitles(), ['calendar-reading'], 'The open panel follows the tag filter');
  const filteredURL = page.url();
  await panel.getByRole('link', { name: 'calendar-reading' }).click();
  await page.waitForURL('**/notes/calendar-reading/');
  await page.waitForSelector('body[data-page-kind="note"]');
  await page.evaluate(() => history.back());
  await page.waitForURL(filteredURL);
  await calendar.waitFor({ state: 'visible' });
  assert.deepEqual(await panelTitles(), ['calendar-reading'], 'Returning from the article restores the date and filter');

  await panel.getByRole('button', { name: '关闭' }).click();
  await panel.waitFor({ state: 'hidden' });
  assert.equal(await publishedDay.evaluate(day => document.activeElement === day), true);
  await page.keyboard.press('ArrowRight');
  assert.equal(await updatedDay.evaluate(day => document.activeElement === day), true);
  await page.keyboard.press('Enter');
  assert.equal(await panel.locator('[data-calendar-empty-day]').isVisible(), true);
  await page.keyboard.press('Escape');
  await panel.waitFor({ state: 'hidden' });
  await allArticles.click();
  await calendar.getByRole('button', { name: '上个月' }).click();
  assert.equal(await pickerLabel.textContent(), '2026年11月');
  assert.equal(await calendar.getByText('本月没有符合筛选条件的文章。', { exact: true }).count(), 0);
  await picker.press('Enter');
  await pickerPopover.waitFor({ state: 'visible' });
  assert.equal(await pickerPopover.locator('[data-calendar-pick-month]').count(), 12);
  assert.equal(await pickerPopover.getByRole('button', { name: '2026年11月', pressed: true }).evaluate(button => document.activeElement === button), true);
  assert.equal(await pickerPopover.getByRole('button', { name: '2026年12月' }).getAttribute('aria-current'), 'date');
  await page.keyboard.press('ArrowUp');
  assert.equal(await pickerPopover.getByRole('button', { name: '2026年8月' }).evaluate(button => document.activeElement === button), true);
  await page.keyboard.press('Escape');
  await pickerPopover.waitFor({ state: 'hidden' });
  assert.equal(await picker.evaluate(button => document.activeElement === button), true);
  await picker.click();
  await pickerPopover.getByRole('button', { name: '上一年' }).click();
  assert.equal(await pickerYear.textContent(), '2025');
  assert.equal(await pickerLabel.textContent(), '2026年11月', 'Browsing years does not change the calendar');
  await pickerPopover.getByRole('button', { name: '下一年' }).click();
  assert.equal(await pickerYear.textContent(), '2026');
  await pickerPopover.getByRole('button', { name: '2026年8月' }).click();
  await pickerPopover.waitFor({ state: 'hidden' });
  assert.equal(await pickerLabel.textContent(), '2026年8月');
  assert.equal(await calendar.locator('[data-calendar-day="2026-08-24"] .calendar-day-article').textContent(), 'smoke-test');
  await calendar.getByRole('button', { name: '今天' }).click();
  assert.equal(await pickerLabel.textContent(), '2026年12月');

  await page.locator('.site-tools .lang-toggle').click();
  await page.waitForURL('**/en_US/calendar/');
  await calendar.waitFor({ state: 'visible' });
  assert.equal(await nav.getAttribute('aria-label'), 'Calendar');
  assert.deepEqual((await titles()).sort(), expected);
  await picker.click();
  await pickerPopover.getByRole('button', { name: 'Next year' }).click();
  await pickerPopover.getByRole('button', { name: 'February 2027' }).click();
  assert.equal(await pickerLabel.textContent(), 'February 2027');
  await pickerPopover.waitFor({ state: 'hidden' });
  await picker.click();
  await calendar.locator('.calendar-weekdays span').last().click();
  await pickerPopover.waitFor({ state: 'hidden' });
  await page.setViewportSize({ width: 1100, height: 960 });
  assert.equal(await nav.isHidden(), true);
  assert.equal(await calendar.isHidden(), true);
  assert.equal(await page.locator('.calendar-desktop-message').isVisible(), true);
  assert.deepEqual(errors, []);
  console.log('Calendar regression passed (desktop, publication dates, tags, daily summaries, navigation and locale).');
} finally {
  await browser.close();
}
