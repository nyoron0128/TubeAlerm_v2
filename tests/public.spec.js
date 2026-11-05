const { test, expect } = require('@playwright/test');
const fs = require('node:fs/promises');
const path = require('node:path');

test('published assets match the local application', async ({ request }) => {
  for (const file of ['index.html', 'app.js', 'style.css']) {
    const response = await request.get(file, { headers: { 'Cache-Control': 'no-cache' } });
    expect(response.ok(), `${file}: HTTP ${response.status()}`).toBe(true);
    const local = await fs.readFile(path.join(__dirname, '..', file), 'utf8');
    expect((await response.text()).replace(/\r\n/g, '\n'), file).toBe(local.replace(/\r\n/g, '\n'));
  }
});

test('real YouTube title lookup works independently of player readiness', async ({ page }, testInfo) => {
  await page.route('https://www.youtube.com/iframe_api', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.goto('./');
  const result = await page.evaluate(async () => {
    try {
      const params = new URLSearchParams({ url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', format: 'json' });
      const response = await fetch(`https://www.youtube.com/oembed?${params}`, { signal: AbortSignal.timeout(10000) });
      return { status: response.status, data: response.ok ? await response.json() : await response.text() };
    } catch (error) { return { error: error.message }; }
  });
  await testInfo.attach('title-lookup', { body: JSON.stringify(result, null, 2), contentType: 'application/json' });
  expect(result.status, JSON.stringify(result)).toBe(200);
  expect(result.data.title).toEqual(expect.any(String));
  expect(result.data.title.trim()).not.toBe('');
});

test('real YouTube player and title lookup work on the public site', async ({ page }, testInfo) => {
  const diagnostics = { errors: [], failedRequests: [], youtubeResponses: [] };
  page.on('pageerror', error => diagnostics.errors.push(error.message));
  page.on('requestfailed', req => diagnostics.failedRequests.push({ url: req.url(), error: req.failure()?.errorText }));
  page.on('response', res => {
    if (/youtube.com\/(oembed|iframe_api)/.test(res.url())) diagnostics.youtubeResponses.push({ url: res.url(), status: res.status() });
  });
  try {
    await page.goto('./', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#historyHeading')).toBeVisible();
    await page.waitForFunction(() => typeof window.YT?.Player === 'function');
    await expect(page.locator('iframe')).toBeVisible();
    await page.locator('#videoInput').fill('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    await page.locator('#timeInput').fill('07:30');
    await page.locator('button[type=submit]').click();
    await expect(page.locator('#status')).toContainText('07:30');
    await expect(page.locator('.historyTitle')).toHaveCount(1);
    await expect(page.locator('.historyTitle')).not.toContainText('動画ID:', { timeout: 15000 });
    expect(diagnostics.errors).toEqual([]);
  } finally {
    await testInfo.attach('network-diagnostics', { body: JSON.stringify(diagnostics, null, 2), contentType: 'application/json' });
  }
});
