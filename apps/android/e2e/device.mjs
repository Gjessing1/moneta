import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { clearTimeout, setTimeout } from 'node:timers';
import { setTimeout as delay } from 'node:timers/promises';

const { fetch, WebSocket } = globalThis;

export const appId = 'io.gjessing.moneta';
const adbPath = process.env.ADB ?? join(homedir(), 'android-sdk/platform-tools/adb');
const serial = process.argv[2] ?? '';
if (!/^emulator-\d+$/.test(serial)) throw new Error('Pass the read-only emulator serial.');

export function adb(...args) {
  return execFileSync(adbPath, ['-s', serial, ...args], { encoding: 'utf8', timeout: 15_000 }).trim();
}

export async function waitFor(description, check) {
  const deadline = Date.now() + 35_000;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const result = await check();
      if (result) return result;
    } catch (error) {
      lastError = error;
    }
    await delay(350);
  }
  throw new Error(`Timed out waiting for ${description}`, { cause: lastError });
}

export async function nativeTap(attribute, value, hold = false) {
  const point = await waitFor(`Android ${value}`, function findNode() {
    const path = '/sdcard/moneta-window.xml';
    adb('shell', 'uiautomator', 'dump', path);
    const xml = adb('shell', 'cat', path);
    for (const node of xml.matchAll(/<node [^>]+>/g)) {
      if (!node[0].includes(`${attribute}="${value}"`)) continue;
      const bounds = node[0].match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
      if (bounds) {
        return [String((+bounds[1] + +bounds[3]) >> 1), String((+bounds[2] + +bounds[4]) >> 1)];
      }
    }
  });
  if (hold) adb('shell', 'input', 'swipe', ...point, ...point, '750');
  else adb('shell', 'input', 'tap', ...point);
}

export async function webView() {
  const pid = await waitFor('the Moneta process', function findProcess() {
    return adb('shell', 'pidof', appId);
  });
  const port = adb('forward', 'tcp:0', `localabstract:webview_devtools_remote_${pid}`);
  const target = await waitFor('the WebView debugger', async function findPage() {
    const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    return pages.find(function isPage(page) {
      return page.type === 'page' && page.webSocketDebuggerUrl;
    });
  });
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise(function connect(resolve, reject) {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  let sequence = 0;

  function evaluate(expression) {
    const id = ++sequence;
    return new Promise(function send(resolve, reject) {
      const timer = setTimeout(function expired() {
        socket.removeEventListener('message', receive);
        reject(new Error(`No WebView response for ${expression}`));
      }, 5000);
      function receive(event) {
        const message = JSON.parse(event.data);
        if (message.id !== id) return;
        clearTimeout(timer);
        socket.removeEventListener('message', receive);
        if (message.error || message.result?.exceptionDetails) {
          reject(new Error(JSON.stringify(message.error ?? message.result.exceptionDetails)));
        } else {
          resolve(message.result.result.value);
        }
      }
      socket.addEventListener('message', receive);
      socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }));
    });
  }

  return {
    evaluate,
    async text(value) {
      await waitFor(`WebView text ${value}`, function check() {
        return evaluate(`document.body?.innerText.includes(${JSON.stringify(value)})`);
      });
    },
    async click(selector, text) {
      await waitFor(`WebView ${text}`, function click() {
        return evaluate(`(() => {
          const node = Array.from(document.querySelectorAll(${JSON.stringify(selector)}))
            .find(node => node.textContent.trim() === ${JSON.stringify(text)} && !node.disabled);
          if (!node) return null;
          node.click();
          return true;
        })()`);
      });
    },
    close() {
      socket.close();
      adb('forward', '--remove', `tcp:${port}`);
    },
  };
}
