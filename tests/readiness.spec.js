const { test, expect } = require('@playwright/test');

async function delayedPlayer(page, delayApi = false) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('https://www.youtube.com/oembed?*', route => route.fulfill({ json: { title: 'Saved video' } }));
  await page.route('https://www.youtube.com/iframe_api', route => route.fulfill({
    contentType: 'application/javascript',
    body: `window.__calls = []; window.__startApi = () => {
      window.YT = { PlayerState: { ENDED: 0 }, Player: class {
        constructor(id, options) {
          window.__constructed = true;
          window.__ready = () => {
            this.setVolume = () => {};
            this.pauseVideo = () => {};
            this.unMute = () => {};
            this.stopVideo = () => window.__calls.push('stop');
            this.playVideo = () => window.__calls.push('play');
            this.loadVideoById = id => window.__calls.push(id);
            options.events.onReady({ target: this });
          };
        }
      }};
      window.onYouTubeIframeAPIReady();
    }; ${delayApi ? '' : "document.addEventListener('DOMContentLoaded', window.__startApi);"}`,
  }));
  await page.goto('./');
  return errors;
}

async function configure(page, id = 'abcdefghijk', time = '07:30') {
  await page.locator('#videoInput').fill(id);
  await page.locator('#timeInput').fill(time);
  await page.locator('button[type=submit]').click();
  await expect(page.locator('#status')).toContainText(time);
  await expect(page.locator('.historyTitle')).toHaveCount(1);
}

test('setting before player readiness saves immediately and loads the latest selection when ready', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-05T06:00:00+09:00') });
  const errors = await delayedPlayer(page);
  await configure(page);
  await page.locator('#videoInput').fill('ZYXWVUTSRQP');
  await page.locator('button[type=submit]').click();
  await expect(page.locator('.historyTitle')).toHaveCount(2);
  await page.clock.runFor(1500);
  expect(await page.evaluate(() => window.__calls)).toEqual([]);
  await page.evaluate(() => window.__ready());
  await expect.poll(() => page.evaluate(() => window.__calls)).toEqual(['ZYXWVUTSRQP', 'play']);
  expect(errors).toEqual([]);
});

test('setting before the iframe API loads preserves alarm and input', async ({ page }) => {
  const errors = await delayedPlayer(page, true);
  await configure(page);
  await page.evaluate(() => window.__startApi());
  await expect(page.locator('#videoInput')).toHaveValue('abcdefghijk');
  await expect(page.locator('#status')).toContainText('07:30');
  await page.evaluate(() => window.__ready());
  await expect.poll(() => page.evaluate(() => window.__calls)).toEqual(['play']);
  expect(errors).toEqual([]);
});

for (const button of ['resetButton', 'stopButton']) {
  test(`${button} cancels playback queued before readiness`, async ({ page }) => {
    const errors = await delayedPlayer(page);
    await configure(page);
    await page.locator(`#${button}`).click();
    await page.evaluate(() => window.__ready());
    expect(await page.evaluate(() => window.__calls)).toEqual(['abcdefghijk']);
    if (button === 'resetButton') await expect(page.locator('#status')).toHaveText('アラームなし');
    expect(errors).toEqual([]);
  });
}

test('test playback waits for readiness without calling unavailable methods', async ({ page }) => {
  const errors = await delayedPlayer(page);
  await page.locator('#testButton').click();
  expect(await page.evaluate(() => window.__calls)).toEqual([]);
  await page.evaluate(() => window.__ready());
  expect(await page.evaluate(() => window.__calls)).toEqual(['play']);
  expect(errors).toEqual([]);
});

test('local app sets alarm and history with the real YouTube player', async ({ page }, testInfo) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto('./', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('iframe')).toBeVisible();
    await page.locator('#videoInput').fill('dQw4w9WgXcQ');
    await page.locator('#timeInput').fill('07:30');
    await page.locator('button[type=submit]').click();
    await expect(page.locator('#status')).toContainText('07:30');
    await expect(page.locator('.historyTitle')).toHaveCount(1);
    await expect(page.locator('.historyTitle')).not.toContainText('動画ID:', { timeout: 15000 });
    expect(errors).toEqual([]);
  } finally {
    await testInfo.attach('player-errors', { body: JSON.stringify(errors), contentType: 'application/json' });
  }
});
