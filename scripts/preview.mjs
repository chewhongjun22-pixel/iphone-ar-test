// node scripts/preview.mjs [output-directory]
// Each HTML file runs without a server. The two starting screens share the
// same module bundle, so "#fly" or "#console" also works in a single copy.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve, posix, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';

const root = dirname(fileURLToPath(import.meta.url));
const source = resolve(root, '../public');
const out = process.argv[2] ? resolve(process.argv[2]) : resolve(root, '../preview');
const read = path => readFileSync(resolve(source, path.replace(/^\/+/, '')), 'utf8');
const asset = path => {
  const mime = { '.svg':'image/svg+xml', '.woff2':'font/woff2', '.png':'image/png', '.webp':'image/webp' }[extname(path)];
  assert(mime, 'Missing embedded file type for ' + path);
  return 'data:' + mime + ';base64,' + readFileSync(resolve(source, path.replace(/^\/+/, ''))).toString('base64');
};
const addAssets = text => text.replace(/\/assets\/[-a-zA-Z0-9_./]+\.(?:svg|woff2|png|webp)/g, asset);
const asJSON = value => JSON.stringify(value).replaceAll('<', '\\u003c');
const notices = ['/vendor/three-LICENSE.txt','/assets/fonts/dm-sans-OFL.txt','/assets/fonts/space-grotesk-OFL.txt'].map(read);
const lookup = JSON.parse(read('fly.html').match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]).imports;
const entries = {};
const visiting = new Set();
const key = name => 'skyport' + name;

function soloPilot(code) {
  // Do not offer operator actions or attempt a WebSocket handshake from disk.
  assert.match(code, /function connect\(\)/);
  return code.replace(/function connect\(\)\s*\{[\s\S]*?\n\}/,
    "function connect(){disconnect();put('signal','Solo practice')}")
    .replace(/byId\('command'\)\.href=[^;\n}]+/, "byId('command').href='#console'");
}
function demoConsole(code) {
  assert.match(code, /demo=qs\.has\('demo'\)/);
  return code.replace("demo=qs.has('demo')", "demo=true")
    .replace(/function connect\(key=''\)\s*\{[\s\S]*?\n\}/, 'function connect(){rehearse()}')
    .replace("const link='/fly?room='+room;", "const link='#fly';")
    .replace("action('live','Go to live room')", "action('challenge','Team challenge')")
    .replace(/function invite\(\)\s*\{[\s\S]*?\n\}/,
      "function invite(){modal('Offline rehearsal','<p>Four simulated pilots are flying around the bay. Select one and choose a destination to give it an assignment.</p><p>Choose Fly a drone to practise independently. For multiplayer, run the event relay from the project bundle and share its room code.</p><button class=\"primary\">Got it</button>')}")
    .replace(/demo:\(\)=>location\.assign\([^\n]+/, "challenge:()=>show('round'),")
    .replace("$('roomBtn').lastChild.textContent=room", "$('roomBtn').lastChild.textContent='Offline'")
    .replace("Roster remains live.", "The rehearsal continues in the roster.");
}

function bundle(name) {
  if (visiting.has(name)) return key(name);
  visiting.add(name);
  let code = read(name);
  if (name === '/js/fly.js') code = soloPilot(code);
  if (name === '/js/console.js') code = demoConsole(code);
  // Bare import names keep the encoded module graph flat and ensure every
  // consumer gets the same single Three.js instance.
  code = code.replace(/(\bfrom\s*|\bimport\s*(?:\(\s*)?)(['"])([./\w-]+)\2/g, (whole, prefix, quote, spec) => {
    const path = lookup[spec] || posix.resolve(posix.dirname(name), spec);
    return prefix + quote + bundle(path) + quote;
  });
  if (code.includes('fetch(')) {
    code = 'const fetch = globalThis.skyportPreviewFetch;\n' + code;
  }
  entries[key(name)] = 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
  return key(name);
}

function screen(file) {
  const html = read(file);
  const module = bundle(html.match(/<script type="module" src="([^"]+)"/)[1]);
  const css = addAssets(read(html.match(/<link rel="stylesheet" href="([^"]+)"/)[1]));
  const body = addAssets(html.match(/<body>([\s\S]*?)<\/body>/)[1].replace(/<script type="module"[^>]+><\/script>/, ''));
  return { title:html.match(/<title>(.*?)<\/title>/)[1], css, body, module };
}
const views = { fly:screen('fly.html'), console:screen('index.html') };
views.fly.css += '\n.fields{grid-template-columns:1fr}.fields label:has(#room),#assist{display:none!important}';
views.fly.body = views.fly.body.replace('PILOT SIMULATOR', 'SOLO PRACTICE')
  .replace('Chase friends or a practice drone.', 'Chase a practice drone.')
  .replace('href="/"', 'href="#console"')
  .replace('Command view', 'C3 demo');
views.console.body = views.console.body.replace('href="/fly" target="_blank" rel="noopener"', 'href="#fly"');

const resources = Object.fromEntries(['/data/marina.json','/data/missions.json'].map(name => [name, JSON.parse(read(name))]));
assert(resources['/data/marina.json'].buildings.length > 2000);
assert(resources['/data/missions.json'].delivery.length >= 2);
const graph = new Map();
for (const [name, url] of Object.entries(entries)) {
  const text = Buffer.from(url.split(',')[1], 'base64').toString('utf8');
  for (const [,spec] of text.matchAll(/\bfrom\s*['"]([./\w-]+)['"]/g)) {
    assert(spec in entries, name + ' has an unresolved module ' + spec);
  }
  if (name === key('/js/fly.js')) assert(!text.includes('new WebSocket('));
  if (name === key('/js/console.js')) {
    assert(!text.includes('new WebSocket('), 'A live connection remains in the rehearsal');
    assert(!text.includes('location.assign('), 'A live room link remains in the rehearsal');
  }
  if (vm.SourceTextModule) graph.set(name, new vm.SourceTextModule(text, { identifier:name }));
}
// Optional deep check via node --experimental-vm-modules scripts/preview.mjs
// checks exports and ESM linkage without executing the DOM or WebGL runtime.
if (graph.size) for (const screen of Object.values(views)) {
  await graph.get(screen.module).link(spec => graph.get(spec));
  console.log('Linked', screen.module);
}
const template = [
  '<!doctype html><html lang="en"><head><meta charset="utf-8">',
  '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,user-scalable=no">',
  '<meta name="theme-color" content="#0a1323"><title>Skyport · Marina Bay</title>',
  '<link rel="icon" href="' + asset('assets/mark.svg') + '">',
  '<style id="theme">body{background:#0a1323;color:white;font-family:system-ui}</style>',
  '<script type="application/json" id="licenses">' + asJSON(notices) + '</script>',
  '<script type="importmap">' + asJSON({imports:entries}) + '</script></head>',
  '<body>Preparing Marina Bay…<script type="module">',
  'const views=' + asJSON(views) + ';',
  'const data=' + asJSON(resources) + ';',
  'const fallback="__START__";',
  String.raw`
    const view = views[location.hash.slice(1)] || views[fallback];
    const css = document.getElementById('theme');
    css.textContent = view.css;
    document.title = view.title;
    document.body.innerHTML = view.body;
    window.skyportPreviewFetch = async name => {
      const path = new URL(name,'https://skyport.invalid/').pathname;
      if (!Object.hasOwn(data,path)) return new Response(null,{status:404});
      return new Response(JSON.stringify(data[path]),{headers:{'Content-Type':'application/json'}});
    };
    addEventListener('hashchange',() => location.reload());
    try {
      await import(view.module);
      const link = document.getElementById('fly');
      if (link) link.href='#fly';
    } catch(error) {
      console.error(error);
      const target=document.getElementById('progress') || document.getElementById('fault');
      target.hidden=false;
      target.textContent='This preview needs a modern browser with WebGL 2 enabled.';
    }
  `,
  '</script></body></html>'
].join('\n');
if (vm.SourceTextModule) new vm.SourceTextModule(template.split('<script type="module">')[1].split('</script>')[0]);
mkdirSync(out,{recursive:true});
for (const [start, filename] of [['fly','Skyport-Fly.html'],['console','Skyport-C3.html']]) {
  const html = template.replace('__START__',start);
  const path = resolve(out,filename);
  writeFileSync(path,html);
  console.log(path, Buffer.byteLength(html), 'bytes,', visiting.size, 'modules');
}
