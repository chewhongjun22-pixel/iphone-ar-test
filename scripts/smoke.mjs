// Headless smoke test: opens the app in Chrome, collects console errors, saves screenshots.
// Usage: node scripts/smoke.mjs <outDir> [query ...]   (expects a static server on :8123 serving web/)
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';

const out = process.argv[2] || 'smoke-out';
const queries = process.argv.slice(3).length ? process.argv.slice(3) : [''];
mkdirSync(out, { recursive: true });
const chrome = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const port = 9300 + Math.floor(Math.random() * 600); // a fresh port each run: a previous Chrome may still be shutting down
const proc = spawn(chrome, [
  '--headless=new', `--remote-debugging-port=${port}`, '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  '--ignore-gpu-blocklist', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--window-size=430,932', '--hide-scrollbars', `--user-data-dir=${out}/profile-${port}`, 'about:blank',
], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
for (let i = 0; i < 150; i++) {
  try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); break; } catch { await sleep(200); }
}
const page = targets.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0;
const pending = new Map();
const logs = [];
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.consoleAPICalled') logs.push(`[${m.params.type}] ${m.params.args.map((a) => a.value ?? a.description ?? '').join(' ')}`);
  if (m.method === 'Runtime.exceptionThrown') logs.push(`[exception] ${m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text}`);
  if (m.method === 'Log.entryAdded') logs.push(`[log:${m.params.entry.level}] ${m.params.entry.text} ${m.params.entry.url || ''}`);
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable'); await send('Network.enable'); await send('Network.setCacheDisabled', { cacheDisabled: true });
await send('Emulation.setDeviceMetricsOverride', { width: 430, height: 932, deviceScaleFactor: Number(process.env.DPR || 1), mobile: true });
for (const q of queries) {
  let [query, wait = '9000', evalJs] = q.split('|');
  if (evalJs && evalJs.startsWith('@')) evalJs = (await import('node:fs')).readFileSync(evalJs.slice(1), 'utf8');
  await send('Page.navigate', { url: `${process.env.BASE || 'http://localhost:8123/'}${query}` });
  await sleep(Number(wait));
  if (evalJs) {
    const r = await send('Runtime.evaluate', { expression: evalJs, awaitPromise: true, returnByValue: true });
    logs.push(`[eval] ${JSON.stringify(r.result?.result?.value ?? r.result?.exceptionDetails?.exception?.description ?? r.result?.exceptionDetails?.text)}`);
    await sleep(2500);
  }
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  const name = (query + (evalJs ? '-eval' : '')).replace(/[^a-z0-9]+/gi, '_') || 'home';
  writeFileSync(`${out}/${name}.png`, Buffer.from(shot.result.data, 'base64'));
  logs.push(`--- ${name} done`);
}
console.log(logs.join('\n'));
ws.close();
// kill the whole Chrome process tree, not just the launcher
if (process.platform === 'win32') spawn('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore' });
else proc.kill();
await sleep(400);
process.exit(0);
