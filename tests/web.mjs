import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const site = new URL('../web/', import.meta.url);
const read = path => readFileSync(new URL(path, site), 'utf8').replaceAll('\r\n', '\n');
const scope = 'https://example.test/ar/';

test('the standalone pilot matches the shared game and excludes the event relay', () => {
  execFileSync(process.execPath, ['--experimental-vm-modules', 'scripts/web.mjs', '--check'], {
    cwd: new URL('../', import.meta.url), windowsHide: true, stdio: 'pipe',
  });
  assert.doesNotMatch(read('skyport/fly.js'), /new WebSocket|['"]\/live['"]/);
  assert.doesNotMatch(read('index.html'), /id="(?:room|callsign|command)"/);
});

test('both launch pages use the same CSP import map and resolve assets within /ar/', () => {
  const maps = ['index.html', 'classic.html'].map(page => {
    const html = read(page);
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
    const inline = scripts.filter(([, attrs]) => !/\bsrc=/.test(attrs));
    assert.equal(inline.length, 1);
    assert.match(inline[0][1], /type="importmap"/);
    const map = inline[0][2];
    const urls = [...html.matchAll(/\b(?:href|src)="([^"#]+)"/g)].map(m => m[1]);
    for (const path of [...urls, ...Object.values(JSON.parse(map).imports)]) {
      if (path.startsWith('https://www.openstreetmap.org/')) continue;
      if (page === 'classic.html' && path.startsWith('https://cdn.jsdelivr.net/npm/@ionic/')) continue;
      assert.ok(new URL(path, scope).href.startsWith(scope), page + ' points outside /ar/ at ' + path);
      readFileSync(new URL(path === './' ? 'index.html' : path, site));
    }
    return map;
  });
  assert.equal(maps[0], maps[1], 'the portfolio Worker authorizes a single inline script hash');
});

test('classic bookmarks preserve the scenario, style and fragment at any mount point', () => {
  for (const scenario of ['pilot', 'delivery', 'intercept']) {
    const search = '?scenario=' + scenario + '&style=day';
    let next;
    vm.runInNewContext(read('js/home.js'), { URLSearchParams,
      location: { search, hash: '#here', replace: path => { next = path; } },
    });
    assert.equal(next, 'classic.html' + search + '#here');
  }
});

test('offline paths work under /ar/ without claiming other portfolio requests or caches', async () => {
  const handlers = {}, removed = [], cached = new Set();
  const self = {
    registration: { scope }, skipWaiting() {}, clients: { claim() {} },
    addEventListener(type, callback) { handlers[type] = callback; },
  };
  const cache = {
    async addAll(urls) {
      for (const url of urls) {
        assert.ok(url.startsWith(scope));
        readFileSync(new URL(url.slice(scope.length), site));
        cached.add(url);
      }
    },
    async match(url) { return cached.has(url) && url; },
  };
  const context = vm.createContext({ self, URL, Response,
    importScripts(path) { vm.runInContext(read(path), context); },
    fetch: async () => { throw Error('offline'); },
    caches: {
      open: async () => cache,
      keys: async () => ['portfolio', 'bay-ar-v15', self.skyportCache.name],
      delete: async key => removed.push(key),
    },
  });
  vm.runInContext(read('sw.js'), context);
  let pending;
  const waitUntil = value => { pending = value; };
  handlers.install({ waitUntil }); await pending;
  handlers.activate({ waitUntil }); await pending;
  assert.deepEqual(removed, ['bay-ar-v15']);
  function resolve(path, method = 'GET') {
    let response;
    handlers.fetch({ request: { method, url: new URL(path, scope).href }, respondWith: r => { response = r; } });
    return response;
  }
  assert.equal(await resolve('?mission=sprint'), scope + 'index.html');
  assert.equal(await resolve('?mission=race'), scope + 'index.html');
  assert.equal(await resolve('classic.html?scenario=pilot'), scope + 'classic.html');
  assert.equal(await resolve('skyport/fly.js'), scope + 'skyport/fly.js');
  assert.equal(resolve('index.html', 'POST'), undefined);
  for (const path of ['/','/design/', '/live', 'unknown.json', '/_portfolio/style.css']) {
    assert.equal(resolve(path), undefined, path);
  }
});
