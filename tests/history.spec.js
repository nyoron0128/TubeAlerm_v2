const { test, expect } = require('@playwright/test');
const key = 'tubeAlerm.videoHistory.v1';
const first = 'dQw4w9WgXcQ';
const second = 'abcdefghijk';
const url = id => `https://www.youtube.com/watch?v=${id}`;

test.beforeEach(async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.__errors = errors;
  // Simulate the external player while exercising the real HTML, JS and browser storage.
  await page.route('https://www.youtube.com/iframe_api', route => route.fulfill({
    contentType: 'application/javascript',
    body: `window.YT = { PlayerState: { ENDED: 0 }, Player: class {
      constructor(id, options) { this.volume = 50; window.__player = this; setTimeout(() => options.events.onReady(), 0); }
      loadVideoById(id) { this.videoId = id; } pauseVideo() {} stopVideo() {} unMute() {}
      setVolume(value) { this.volume = value; } getVolume() { return this.volume; } playVideo() {}
    }}; document.addEventListener('DOMContentLoaded', () => window.onYouTubeIframeAPIReady());`,
  }));
  await page.route('https://www.youtube.com/oembed?*', route => {
    const id = new URL(new URL(route.request().url()).searchParams.get('url')).searchParams.get('v');
    return route.fulfill({ json: { title: `Test video ${id}` } });
  });
});

test.afterEach(async ({ page }) => { expect(page.__errors).toEqual([]); });

async function open(page) {
  await page.goto('./');
  await expect(page.locator('#historyHeading')).toBeVisible();
  await page.waitForFunction(() => !!window.__player);
}
async function setAlarm(page, id = first, time = '07:30') {
  await page.locator('#videoInput').fill(url(id));
  await page.locator('#timeInput').fill(time);
  await page.locator('button[type=submit]').click();
  await expect(page.locator('#status')).toContainText(time);
}

test('accepts full-width and half-width times and saves normalized values', async ({ page }) => {
  await open(page);
  await page.locator('#videoInput').fill(url(first));
  const timeInput = page.locator('#timeInput');
  for (const [input, display, savedTime] of [
    ['０７３０', '07:30', '0730'],
    ['２３：５９', '23:59', '2359'],
    ['0000', '00:00', '0000'],
    ['08:15', '08:15', '0815'],
    ['7:30', '07:30', '0730'],
    ['７：３０', '07:30', '0730'],
    ['０7：３0', '07:30', '0730'],
    [' 7:30メモ', '07:30', '0730'],
    ['07:30メモ', '07:30', '0730'],
    ['０７３０abc', '07:30', '0730'],
    ['07309', '07:30', '0730'],
    ['073099', '07:30', '0730'],
  ]) {
    await timeInput.fill(input);
    await page.locator('button[type=submit]').click();
    await expect(timeInput).toHaveValue(display);
    await expect(page.locator('#status')).toContainText(display);
    expect(new URL(page.url()).searchParams.get('time')).toBe(savedTime);
    const saved = await page.evaluate(k => JSON.parse(localStorage.getItem(k)), key);
    expect(saved[0]).toMatchObject({ videoId: first, time: savedTime });
  }
});

test('rejects invalid times without changing the alarm, URL or history', async ({ page }) => {
  await open(page);
  await setAlarm(page);
  await expect(page.locator('.historyTitle')).toHaveText(`Test video ${first}`);
  const alarmURL = page.url();
  const readSaved = () => page.evaluate(k => localStorage.getItem(k), key);
  const history = await readSaved();
  const timeInput = page.locator('#timeInput');
  await page.locator('#videoInput').fill(url(second));

  for (const input of [
    '', '   ', '073', '730', '7:3', '7::30', '07::30', '07時30分',
    'メモ07:30', '24:00', '24000730', '7:60', '23:60', '０７：６０',
  ]) {
    await timeInput.fill(input);
    await timeInput.press('Enter');
    if (input) await expect(page.locator('#permissionStatus')).toContainText('00:00〜23:59');
    await expect(page.locator('#status')).toContainText('07:30');
    await expect(timeInput).toHaveValue(input);
    await expect(timeInput).toBeFocused();
    await expect(page).toHaveURL(alarmURL);
    expect(await readSaved()).toBe(history);
  }
});

test('selects the time on click and Tab, and blurs after confirmation', async ({ page }) => {
  await open(page);
  await setAlarm(page);
  const timeInput = page.locator('#timeInput');
  const selection = () => timeInput.evaluate(input => [input.selectionStart, input.selectionEnd]);

  await timeInput.click();
  expect(await selection()).toEqual([0, 5]);
  await page.keyboard.type('7:45');
  await expect(timeInput).toHaveValue('7:45');
  await timeInput.press('Enter');
  await expect(timeInput).toHaveValue('07:45');
  await expect(timeInput).not.toBeFocused();

  await page.locator('#videoInput').press('Tab');
  await expect(timeInput).toBeFocused();
  expect(await selection()).toEqual([0, 5]);
  await page.keyboard.type('0815');
  await page.locator('button[type=submit]').click();
  await expect(timeInput).toHaveValue('08:15');
  await expect(timeInput).not.toBeFocused();
});

test('leaves IME composition intact and waits for explicit confirmation', async ({ page }) => {
  await open(page);
  await page.locator('#videoInput').fill(url(first));
  const timeInput = page.locator('#timeInput');
  await timeInput.focus();
  await timeInput.dispatchEvent('compositionstart');
  await timeInput.fill('７：３０メモ');
  await timeInput.press('Enter');
  await expect(timeInput).toHaveValue('７：３０メモ');
  await expect(timeInput).toBeFocused();
  await expect(page.locator('#status')).toHaveText('アラームなし');
  await timeInput.dispatchEvent('compositionend', { data: '７：３０メモ' });
  await expect(timeInput).toHaveValue('７：３０メモ');
  await expect(page.locator('#status')).toHaveText('アラームなし');
  await timeInput.press('Enter');
  await expect(timeInput).toHaveValue('07:30');
  await expect(timeInput).not.toBeFocused();
});

test('history is between the player and notes, including on narrow screens', async ({ page }) => {
  await open(page);
  await expect(page.locator('#historyEmpty')).toBeVisible();
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const player = await page.locator('.playerPanel').boundingBox();
    const history = await page.locator('.historyPanel').boundingBox();
    const notes = await page.locator('.notes').boundingBox();
    expect(history.y).toBeGreaterThanOrEqual(player.y + player.height);
    expect(notes.y).toBeGreaterThanOrEqual(history.y + history.height);
  }
});

test('save titles, deduplicate, order newest first and restore after reload', async ({ page }) => {
  await open(page);
  await setAlarm(page);
  await expect(page.locator('.historyTitle')).toHaveText(`Test video ${first}`);
  await setAlarm(page, second);
  await setAlarm(page, first, '08:15');
  await expect(page.locator('.historyTitle')).toHaveText([`Test video ${first}`, `Test video ${second}`]);
  await page.reload();
  await expect(page.locator('.historyTitle')).toHaveText([`Test video ${first}`, `Test video ${second}`]);
  const saved = await page.evaluate(k => JSON.parse(localStorage.getItem(k)), key);
  expect(saved[0]).toMatchObject({ videoId: first, time: '0815' });
});

test('select history using entered time or the previous time when empty', async ({ page }) => {
  await open(page);
  await setAlarm(page);
  await setAlarm(page, second, '08:00');
  await page.locator('#timeInput').fill('09:15');
  await page.locator('.historyTitle').filter({ hasText: first }).click();
  await expect(page.locator('#videoInput')).toHaveValue(url(first));
  await expect(page.locator('#status')).toContainText('09:15');
  await page.locator('#resetButton').click();
  await page.locator('.historyTitle').filter({ hasText: second }).click();
  await expect(page.locator('#timeInput')).toHaveValue('08:00');
  await expect(page.locator('#status')).toContainText('08:00');
  await expect(page).toHaveURL(/vid=abcdefghijk&time=0800/);
});

test('external icon opens the video in a new tab without changing the alarm', async ({ page, context }) => {
  await open(page);
  await setAlarm(page);
  await context.route('https://www.youtube.com/watch?*', route => route.fulfill({ contentType: 'text/html', body: '<title>YouTube test destination</title>' }));
  const popupPromise = page.waitForEvent('popup');
  await page.locator('.historyExternal').click();
  const popup = await popupPromise;
  await popup.waitForLoadState();
  expect(popup.url()).toBe(url(first));
  await expect(page.locator('#status')).toContainText('07:30');
  expect(await popup.evaluate(() => window.opener === null)).toBe(true);
  await popup.close();
});

test('failed title lookup still saves a selectable video ID', async ({ page }) => {
  await page.route('https://www.youtube.com/oembed?*', route => route.fulfill({ status: 404, body: 'Unavailable' }));
  await open(page);
  await setAlarm(page);
  await expect(page.locator('.historyTitle')).toContainText(first);
  await page.locator('#resetButton').click();
  await page.locator('.historyTitle').click();
  await expect(page.locator('#status')).toContainText('07:30');
});

test('malformed storage and unavailable storage do not break alarm setup', async ({ page }) => {
  await page.addInitScript(k => {
    localStorage.setItem(k, '{broken');
    Storage.prototype.setItem = () => { throw new Error('Storage unavailable'); };
  }, key);
  await open(page);
  await expect(page.locator('#historyNotice')).not.toBeEmpty();
  await setAlarm(page);
  await expect(page.locator('.historyTitle')).toHaveCount(1);
  await expect(page.locator('#historyNotice')).toContainText('保存できません');
});

test('title markup is rendered as text', async ({ page }) => {
  await page.route('https://www.youtube.com/oembed?*', route => route.fulfill({ json: { title: '<img src=x onerror=alert(1)>' } }));
  await open(page);
  await setAlarm(page);
  await expect(page.locator('.historyTitle')).toHaveText('<img src=x onerror=alert(1)>');
  await expect(page.locator('#historyList img')).toHaveCount(0);
});
