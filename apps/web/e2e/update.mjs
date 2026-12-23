import assert from 'node:assert/strict';
import console from 'node:console';
import process from 'node:process';
import { chromium } from 'playwright';

const base = process.env.MONETA_E2E_URL ?? 'http://127.0.0.1:3048';
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.goto(`${base}/settings`);
  const reload = page.getByRole('button', { name: 'Reload Moneta' });
  const downloadLink = page.getByRole('link', { name: 'Download APK' });
  assert.equal(await downloadLink.getAttribute('href'), '/api/app/download');
  assert.equal(await page.getByText('Installed version').count(), 0);
  const health = await (await page.request.get(`${base}/api/health`)).json();
  assert.equal(health.gitSha, 'moneta-harness-a');
  assert.equal(await reload.count(), 0);

  const download = page.waitForEvent('download');
  await page.route('**/api/app/download', function apk(route) {
    return route.fulfill({
      headers: { 'Content-Disposition': 'attachment; filename="moneta-test.apk"' },
      contentType: 'application/vnd.android.package-archive',
      body: 'Synthetic browser download',
    });
  });
  await downloadLink.click();
  assert.equal((await download).suggestedFilename(), 'moneta-test.apk');

  await page.route('**/api/health', function deploy(route) {
    return route.fulfill({ json: { ...health, gitSha: 'moneta-harness-b' } });
  });
  await page.evaluate(function focus() {
    globalThis.dispatchEvent(new globalThis.Event('focus'));
  });
  await reload.waitFor();
  await page.unroute('**/api/health');
  const reloaded = page.waitForEvent('load');
  await reload.click();
  await reloaded;
  await downloadLink.waitFor();
  assert.equal(await reload.count(), 0);
  console.log('Browser update check passed: APK download and reload after a changed deployment.');
} finally {
  await browser.close();
}
