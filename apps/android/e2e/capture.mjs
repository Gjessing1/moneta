import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import console from 'node:console';
import { createHash, randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { URL } from 'node:url';
import { buildApp } from '../../../backend/dist/app.js';
import { loadConfig } from '../../../backend/dist/config.js';
import { migrate, openDatabase } from '../../../backend/dist/db/database.js';
import { adb, appId, nativeTap, waitFor, webView } from './device.mjs';

const apk = 'android/app/build/outputs/apk/debug/app-debug.apk';
const { fetch } = globalThis;
const activity = `${appId}/.MainActivity`;
const build = await readFile('android/app/build.gradle', 'utf8');
const versionName = build.match(/versionName "([^"]+)"/)[1];
const versionCode = Number(build.match(/versionCode (\d+)/)[1]);

assert.match(adb('emu', 'avd', 'name'), /^atlas_test\r?\n/);
await waitFor('Android to boot', function booted() {
  return adb('shell', 'getprop', 'sys.boot_completed') === '1';
});

const scratch = await mkdtemp(join(tmpdir(), 'moneta-android-'));
const config = loadConfig({
  MONETA_DATA_DIR: scratch,
  MONETA_WEB_ROOT: resolve('apps/web/dist'),
  LOG_LEVEL: 'warn',
  GIT_SHA: 'moneta-harness-a',
});
const db = openDatabase(join(scratch, 'moneta.sqlite'));
migrate(db);
const app = await buildApp(config, db);
const session = randomUUID();
const html = '<!doctype html><meta name="viewport" content="width=device-width">';
app.addHook('onRequest', async function testSignIn(request, reply) {
  if (request.url === '/__test_login' && request.method === 'POST') {
    return reply
      .header('Set-Cookie', `moneta_test=${session}; Path=/; Max-Age=3600; HttpOnly; SameSite=Lax`)
      .redirect('/');
  }
  if (request.headers.cookie?.includes(`moneta_test=${session}`)) return;
  return reply
    .type('text/html')
    .header('Cache-Control', 'no-store')
    .send(`${html}<form action="/__test_login" method="post"><button>Test sign in</button></form>`);
});

const address = await app.listen({ host: '127.0.0.1', port: 0 });
const port = new URL(address).port;
let page;
const downloads = [];
try {
  await mkdir(join(scratch, 'app'));
  const file = 'moneta-harness.apk';
  const apkBytes = await readFile(apk);
  await copyFile(apk, join(scratch, 'app', file));
  await writeFile(
    join(scratch, 'app/version.json'),
    JSON.stringify({ versionCode, versionName, file, sha256: createHash('sha256').update(apkBytes).digest('hex') }),
  );
  adb('install', '-r', '-g', apk);
  adb('reverse', `tcp:${port}`, `tcp:${port}`);
  adb('shell', 'am', 'force-stop', appId);
  adb(
    'shell',
    `run-as ${appId} sh -c 'mkdir -p shared_prefs && printf "%s" "$1" > shared_prefs/moneta_native.xml' sh '<map><string name="server_url">${address}</string></map>'`,
  );
  const shortcuts = adb('shell', 'dumpsys', 'shortcut');
  assert.match(shortcuts, /id=capture_receipt,[\s\S]*?packageName=io\.gjessing\.moneta/);

  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9q3AAAAABJRU5ErkJggg==',
    'base64',
  );
  const pdf = fixturePdf();
  const label = `Moneta-${randomUUID().slice(0, 6)}`;
  const first = await putDownload(`${label}-a.pdf`, pdf);
  const second = await putDownload(`${label}-b.pdf`, pdf);
  const third = await putDownload(`${label}-c.png`, png);

  // Cold delivery launches Moneta behind sign-in and keeps the staged file until the page opens.
  await share([first]);
  page = await webView();
  await page.click('button', 'Test sign in');
  await page.text(first);
  await page.click('button', 'File document');
  await waitFor('the filed PDF', function filed() {
    return page.evaluate("location.pathname.startsWith('/d/')");
  });
  console.log('Cold share survived sign-in and filed the original PDF.');

  page.close();
  page = undefined;
  adb('shell', 'input', 'keyevent', 'KEYCODE_HOME');
  await waitFor('Moneta to stop and flush its cookies', function stopped() {
    const activities = adb('shell', 'dumpsys', 'activity', 'activities');
    return activities.split(/\bHist\s+#/).some(function isStopped(activityDump) {
      return activityDump.split('\n', 1)[0].includes(`${appId}/.MainActivity`) && /\bstate=STOPPED\b/.test(activityDump);
    });
  });
  adb('shell', 'am', 'force-stop', appId);
  adb('shell', 'am', 'start', '-n', activity);
  page = await webView();
  await page.text('Archive');
  await page.click('a', 'Settings');
  await page.text(`${versionName} (build ${versionCode})`);
  await page.click('button', 'Check for updates');
  await page.text('up to date');
  console.log('Session survived restart and Settings read the installed APK version.');

  config.gitSha = 'moneta-harness-b';
  await page.evaluate("window.dispatchEvent(new Event('focus'))");
  const pageLoadedAt = await page.evaluate('performance.timeOrigin');
  await page.click('button', 'Reload Moneta');
  await waitFor('a reloaded Settings page', async function reloaded() {
    return (await page.evaluate('performance.timeOrigin')) !== pageLoadedAt;
  });
  config.gitSha = 'moneta-harness-a';
  await page.evaluate('location.reload()');

  // A running app also receives a mixed MIME batch, preserving both names and bytes.
  await share([second, third]);
  await page.text(second);
  await page.text(third);
  await page.click('button', 'File 2 documents');
  await page.text('Filed 2 documents.');
  console.log('Warm multi-share filed separate PDF and image documents.');

  adb('shell', 'am', 'start', '-a', `${appId}.CAPTURE_RECEIPT`, '-n', activity);
  await nativeTap('content-desc', 'Shutter');
  await nativeTap('content-desc', 'Done');
  await page.text('Receipt photo');
  await page.click('button', 'File document');
  await page.text('Original stored in Moneta');

  const response = await fetch(`${address}/api/documents`, { headers: { Cookie: `moneta_test=${session}` } });
  const { items } = await response.json();
  assert.equal(items.filter((item) => item.source === 'share').length, 3);
  assert.equal(items.filter((item) => item.source === 'camera').length, 1);
  const expected = new Map([[first, pdf], [second, pdf], [third, png]]);
  for (const item of items.filter((item) => item.source === 'share')) {
    const headers = { Cookie: `moneta_test=${session}` };
    const detail = await (await fetch(`${address}/api/documents/${item.id}`, { headers })).json();
    const [original] = detail.files;
    const saved = await fetch(`${address}/api/documents/${item.id}/file/${original.position}`, { headers });
    assert.deepEqual(Buffer.from(await saved.arrayBuffer()), expected.get(original.fileName));
    expected.delete(original.fileName);
  }
  assert.equal(expected.size, 0);
  // The document detail hides the bottom tabs on phones. Open the archive at its normal URL.
  await page.evaluate("location.assign('/')");
  await waitFor('four documents in the archive view', function archiveLoaded() {
    return page.evaluate('document.querySelectorAll(".doc-list a.doc-row").length === 4');
  });
  console.log('Android capture check passed. Camera and shared files are present in the archive.');
} finally {
  page?.close();
  adb('reverse', '--remove', `tcp:${port}`);
  if (downloads.length > 0) adb('shell', 'rm', '-f', ...downloads);
  await app.close();
  db.close();
  await rm(scratch, { recursive: true, force: true });
}

async function putDownload(name, bytes) {
  const file = join(scratch, name);
  const destination = `/sdcard/Download/${basename(file)}`;
  await writeFile(file, bytes);
  adb('push', file, destination);
  downloads.push(destination);
  adb('shell', 'am', 'broadcast', '-a', 'android.intent.action.MEDIA_SCANNER_SCAN_FILE', '-d', `file://${destination}`);
  return name;
}

async function share(names) {
  adb('shell', 'am', 'force-stop', 'com.google.android.documentsui');
  adb('shell', 'am', 'start', '-a', 'android.intent.action.VIEW_DOWNLOADS');
  await nativeTap('text', names[0], true);
  for (const name of names.slice(1)) await nativeTap('text', name);
  await nativeTap('content-desc', 'Share');
  await waitFor('the Android share sheet', function chooser() {
    return adb('shell', 'dumpsys', 'activity', 'activities').includes('com.android.intentresolver/.ChooserActivityLauncher');
  });
  const [, width, height] = adb('shell', 'wm', 'size').match(/(\d+)x(\d+)$/);
  const x = String(Math.round(Number(width) / 2));
  adb('shell', 'input', 'swipe', x, String(Math.round(Number(height) * 0.84)), x, String(Math.round(Number(height) * 0.22)), '450');
  await nativeTap('text', 'Moneta');
}

function fixturePdf() {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 72 72] >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = ['0000000000 65535 f \n'];
  for (const [index, object] of objects.entries()) {
    offsets.push(`${String(pdf.length).padStart(10, '0')} 00000 n \n`);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  return Buffer.from(`${pdf}xref\n0 ${offsets.length}\n${offsets.join('')}trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF\n`);
}
