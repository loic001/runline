// A headless Chrome for the tests of the page, without any dependency.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PLACES = [process.env.CHROME_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
export const chromePath = PLACES.find((p) => p && existsSync(p));

export async function chrome() {
  const profile = mkdtempSync(join(tmpdir(), 'runline-chrome-'));
  const child = spawn(chromePath, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--disable-extensions', '--disable-background-networking', '--disable-component-update', '--renderer-process-limit=1', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const address = await new Promise((resolve, reject) => {
    let text = '';
    child.stderr.on('data', (d) => {
      text += d;
      const found = text.match(/ws:\/\/\S+/);
      if (found) resolve(found[0]);
    });
    child.on('exit', () => reject(new Error('Chrome did not start')));
  });
  const socket = new WebSocket(address);
  await new Promise((resolve) => socket.addEventListener('open', resolve));
  const waiting = new Map(), listeners = new Set();
  let last = 0;
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) {
      const { resolve, reject } = waiting.get(message.id);
      waiting.delete(message.id);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
    } else for (const listener of listeners) listener(message);
  });
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    last += 1;
    waiting.set(last, { resolve, reject });
    socket.send(JSON.stringify({ id: last, method, params, sessionId }));
  });

  return {
    async page({ width = 1440, height = 900, theme = 'light', touch = false, reduced = true } = {}) {
      const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
      const on = (method, params) => send(method, params, sessionId);
      const problems = [];
      listeners.add(({ method, params, sessionId: from }) => {
        if (from !== sessionId) return;
        if (method === 'Runtime.exceptionThrown') problems.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
        if (method === 'Log.entryAdded' && params.entry.level === 'error') problems.push(`${params.entry.text} ${params.entry.url ?? ''}`);
      });
      for (const domain of ['Page', 'Runtime', 'Log']) await on(`${domain}.enable`);
      await on('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: touch });
      await on('Emulation.setTouchEmulationEnabled', { enabled: touch });
      await on('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }, { name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' }] });
      const run = async (expression) => {
        const { result, exceptionDetails } = await on('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
        return result.value;
      };
      const until = async (expression, ms = 8000) => {
        for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 40))) {
          const value = await run(expression);
          if (value) return value;
        }
        throw new Error(`never true: ${expression}\n${await run('document.body.innerText.slice(0, 400)')}`);
      };
      const KEYS = { Enter: 13, Escape: 27, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Tab: 9 };
      return {
        on, run, until, problems,
        go: (url) => on('Page.navigate', { url }),
        async key(key) {
          const text = key.length === 1 ? key : key === 'Enter' ? '\r' : undefined;
          const more = { key, code: key, windowsVirtualKeyCode: KEYS[key] ?? key.charCodeAt(0) };
          await on('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', text, ...more });
          await on('Input.dispatchKeyEvent', { type: 'keyUp', ...more });
        },
        async mouse(...steps) {
          for (const [type, x, y, more] of steps) await on('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' && !more?.buttons ? 'none' : 'left', clickCount: type === 'mouseWheel' || type === 'mouseMoved' ? 0 : 1, deltaX: 0, deltaY: 0, ...more });
        },
        async click(selector) {
          const { x, y } = await run(`(() => { const n = document.querySelector(${JSON.stringify(selector)}); n.scrollIntoView({block:'nearest'}); const b = n.getBoundingClientRect(); return { x: b.left + Math.min(b.width / 2, 20), y: b.top + b.height / 2 }; })()`);
          await this.mouse(['mouseMoved', x, y], ['mousePressed', x, y], ['mouseReleased', x, y]);
        },
        async shot(full = false) {
          let clip;
          if (full) {
            const { cssContentSize: c } = await on('Page.getLayoutMetrics');
            clip = { x: 0, y: 0, width: c.width, height: Math.min(c.height, 6000), scale: 1 };
          }
          const { data } = await on('Page.captureScreenshot', { format: 'png', captureBeyondViewport: full, ...(clip && { clip }) });
          return Buffer.from(data, 'base64');
        },
        close: () => send('Target.closeTarget', { targetId }),
      };
    },
    async close() {
      const ended = new Promise((resolve) => child.on('exit', resolve));
      child.kill();
      await ended;
      rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
    },
  };
}
