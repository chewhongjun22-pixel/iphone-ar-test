import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, webcrypto } from 'node:crypto';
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
  for (const path of ['/','/design/', '/live', 'unknown.json', '/_portfolio/style.css',
      'https://cdn.jsdelivr.net/npm/@ionic/core@8.4.1/dist/ionic/ionic.esm.js']) {
    assert.equal(resolve(path), undefined, path);
  }
});

test('an offline install prioritizes the selected map and never activates a partial pack',async()=>{
  const paths=['baylight/reach.webp','baylight/marina-table.bin','skyport/fly.js','index.html',
    'baylight.html','baylight/floor.webp','vendor/three.module.js',...Array.from({length:25},(_,i)=>'baylight/'+i+'.js')];
  for(const [url,first,last] of [
    ['baylight.html?map=marina',1,0],['baylight.html?map=reach',0,1],
    ['baylight.html?room=BAY123',0,1],['?mission=sprint',2,1]
  ]){
    let install,active=false,fail=true;
    const downloads=[];
    const self={registration:{scope},skyportCache:{name:'bay-ar-test',paths},
      clients:{matchAll:async()=>[{url:'https://portfolio.test/'},{url:scope+url}]},
      addEventListener(type,fn){if(type==='install')install=fn},skipWaiting(){active=true}};
    const caches={open:async()=>({async addAll(group){
      assert.ok(group.length<=12);
      if(fail&&downloads.length)throw Error('Later download failed');
      downloads.push(...group);
    }})};
    vm.runInNewContext(read('sw.js'),{self,URL,caches,importScripts(){}});
    const run=()=>{let done;install({waitUntil:p=>done=p});return done};
    await assert.rejects(run(),/Later download failed/);
    assert.equal(active,false);
    downloads.length=0;fail=false;
    await run();
    assert.equal(active,true);
    assert.ok(downloads.indexOf(scope+paths[first])<downloads.indexOf(scope+paths[last]));
    assert.deepEqual(downloads.sort(),paths.map(p=>scope+p).sort());
  }
});

test('only a confirmed same-release tab can reuse its offline modules without a round trip',async()=>{
  let handler,failCache=false;
  const self={registration:{scope},addEventListener(type,fn){if(type==='fetch')handler=fn}};
  let network=0,opens=0,offline=false,version='old';
  const context=vm.createContext({self,URL,Response,
    importScripts(path){vm.runInContext(read(path),context)},
    fetch:async()=>{
      network++;
      if(offline)throw Error('Offline');
      return new Response('online',{headers:{'X-Skyport-Shell':version}});
    },
    caches:{open:async()=>{
      opens++;
      if(failCache)throw Error('No storage');
      return {match:async key=>{
        if(failCache)throw Error('Evicted');
        if(key.endsWith('index.html'))return new Response('offline page',{headers:{'X-Skyport-Shell':self.skyportCache.name}});
        if(key.endsWith('fly.js')||key.endsWith('city-bake.js'))return new Response('local');
      }};
    }}
  });
  vm.runInContext(read('sw.js'),context);
  const get=async(path,clientId,resultingClientId,destination='')=>{
    let result;
    const request={url:new URL(path,scope).href,method:'GET',destination,mode:resultingClientId&&!destination?'navigate':'cors'};
    handler({request,clientId,resultingClientId,respondWith:r=>result=r});
    const response=await result;
    return response.type==='error'?'network error':response.text();
  };
  assert.equal(await get('','', 'old'),'online');
  assert.equal(await get('skyport/fly.js','old'),'online');
  version=self.skyportCache.name;
  assert.equal(await get('?room=ABCDE2','','current'),'online');
  assert.equal(await get('skyport/fly.js','current'),'local');
  assert.equal(network,3);
  assert.equal(await get('skyport/fly.js','old'),'online');
  assert.equal(await get('skyport/fly.js?check=1','current'),'online');
  assert.equal(await get('skyport/city.js','current'),'online','evicted asset refetches');
  version='new';
  assert.equal(await get('','current','upgrade'),'online');
  assert.equal(await get('skyport/fly.js','upgrade'),'online');
  offline=true;
  assert.equal(await get('skyport/fly.js','upgrade'),'network error','never mix two confirmed versions');
  assert.equal(await get('?tour=skyline','upgrade','offline'),'offline page');
  const atNavigation=network;
  assert.equal(await get('skyport/city-bake.js','offline','baker','worker'),'local');
  assert.equal(await get('skyport/fly.js','baker'),'local');
  assert.equal(await get('skyport/fly.js','offline'),'local');
  assert.equal(network,atNavigation,'no per-file connection attempts once the offline page is known');
  assert.equal(opens,1,'share the cache handle across modules');
  offline=false;
  failCache=true;
  assert.equal(await get('skyport/fly.js','current'),'online','storage failure permits online play');
  failCache=false;
  assert.equal(await get('skyport/fly.js','current'),'local','reopen storage after eviction');
  assert.equal(opens,2);
});

test('offline upgrades copy matching assets, refetch changes and keep the old release on failure',async()=>{
  const old='bay-ar-0123456789abcdef',name=old+'-111111111111';
  const paths=['index.html','match.bin','changed.js','unavailable.webp','missing.png','tiny.css'];
  const hash=createHash('sha256').update('identical').digest('base64');
  const fingerprints=Object.fromEntries([...paths.slice(0,5),'../other'].map(path=>[path,hash]));
  const copied=[],fetched=[];
  let install,waiting=false,fail=true;
  const self={registration:{scope},skyportCache:{name,paths,fingerprints},crypto:webcrypto,
    addEventListener(type,fn){if(type==='install')install=fn},
    skipWaiting(){waiting=true}};
  const before={async match(key){
    assert.ok(key.startsWith(scope));
    if(key.endsWith('.webp'))throw Error('Unreadable');
    if(key.endsWith('.png'))return;
    return new Response(key.endsWith('.js')?'different':'identical');
  }};
  const next={
    async put(key,copy){copied.push([key,await copy.text()])},
    async addAll(urls){if(fail)throw Error('Network interrupted');fetched.push(...urls)}
  };
  const caches={keys:async()=>[old,'portfolio',name],open:async key=>{
    assert.ok(key===old||key===name);return key===old?before:next;
  }};
  vm.runInNewContext(read('sw.js'),{self,URL,caches,btoa,importScripts(){}});
  const run=()=>{let pending;install({waitUntil:p=>pending=p});return pending};
  await assert.rejects(run(),/Network interrupted/);
  assert.equal(waiting,false,'a partial install cannot activate');
  fail=false;copied.length=0;
  await run();
  assert.equal(waiting,true);
  assert.deepEqual(copied,[[scope+'match.bin','identical']]);
  assert.deepEqual(fetched,paths.filter(path=>path!=='match.bin').map(path=>scope+path));
});
