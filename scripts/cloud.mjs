// Prepare an isolated deploy tree. Private event tools, local experiments and
// native assets are deliberately outside the production file allowlist.
import {registerHooks} from 'node:module';
import {readFileSync,writeFileSync,mkdirSync,copyFileSync,rmSync,existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join,dirname,resolve,sep} from 'node:path';
import {createHash} from 'node:crypto';
import {SourceTextModule} from 'node:vm';
import assert from 'node:assert/strict';
import {encodeField,decodeField} from '../cloud/terrain.mjs';
import {raceGates,raceStart,raceColors,raceLanes,raceBots,raceProtocol} from '../public/js/race.js';
import {chapters} from '../public/js/cinema.js';

const root=fileURLToPath(new URL('../',import.meta.url));
const out=join(root,'cloud/generated'),assets=join(out,'assets');
const site=join(root,'web');
const read=path=>readFileSync(path,'utf8').replaceAll('\r\n','\n');
const manifest=JSON.parse(read(join(site,'skyport/precache.js')).split('self.skyportCache = ')[1].trim().slice(0,-1));
const files=new Map();
for(const path of [...manifest.paths,'sw.js','skyport/precache.js'])files.set('ar/'+path,join(site,path));
for(const file of ['index.html','board.css','board.js','map.js','scene.js','render-worker.js',
  'timeline.css','timeline.js','history.js','strip.js','results.js'])files.set('c3/'+file,join(root,'c3',file));
files.set('c3/baylight.html',join(site,'baylight.html'));
const imports=JSON.parse(read(join(site,'index.html')).match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]).imports;

// Follow only static imports with Node's module parser. Module workers
// and map-specific dynamic imports stay out of the initial download.
function preload(name,html){
  const rootURL='https://skyport.invalid/';
  const base=new URL(html.match(/<base href="([^"]+)"/)?.[1]??'',rootURL+name);
  const map=JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)?.[1]??'{}').imports??{};
  const known=new Set(),links=[];
  const visit=url=>{
    const path=url.pathname.slice(1);
    assert(url.origin===base.origin&&files.has(path),'Unknown public module '+url);
    if(known.has(path))return;
    known.add(path);
    const module=new SourceTextModule(read(join(assets,path)),{identifier:path});
    for(const spec of module.dependencySpecifiers){
      assert(spec.startsWith('.')||spec.startsWith('/')||Object.hasOwn(map,spec),'Unmapped import '+spec);
      visit(Object.hasOwn(map,spec)?new URL(map[spec],base):new URL(spec,url));
    }
  };
  const entries=new Set();
  for(const [,href] of html.matchAll(/<(?:link rel="modulepreload" href|script type="module" src)="([^"]+)"/g)){
    const url=new URL(href,base);
    if(url.origin!==base.origin)continue;
    entries.add(url.pathname.slice(1));
    visit(url);
  }
  for(const path of known)if(!entries.has(path))links.push('  <link rel="modulepreload" href="/'+path+'">');
  return html.replace('</head>',links.join('\n')+'\n</head>');
}
if(!process.argv.includes('--terrain')){
  for(const [name,source] of files){
    assert(resolve(assets,name).startsWith(assets+sep)&&existsSync(source),'Missing public asset '+name);
  }
  rmSync(assets,{recursive:true,force:true});
  const hashes=new Set();
  for(const [name,source] of files){
    const dest=join(assets,name);mkdirSync(dirname(dest),{recursive:true});
    if(name.endsWith('.html')){
      const html=name==='c3/baylight.html'?read(source).replace('<head>','<head><base href="/ar/">')
        .replace('</head>','  <link rel="stylesheet" href="/c3/timeline.css">\n</head>'):read(source);
      for(const [,code] of html.matchAll(/<script type="importmap">([\s\S]*?)<\/script>/g)){
        hashes.add("'sha256-"+createHash('sha256').update(code).digest('base64')+"'");
      }
      writeFileSync(dest,html);
    }else if(name.endsWith('.js')&&(name.startsWith('ar/skyport/')||name.startsWith('ar/vendor/'))){
      // Module workers have no HTML import map. Resolve the two shared
      // Three.js aliases at packaging time without a second library copy.
      const code=read(source).replace(/\bfrom\s*(['"])(three(?:\/[^'"]+)?)\1/g,(_,quote,key)=>{
        assert(Object.hasOwn(imports,key),'Unknown worker module '+key);
        return 'from '+quote+'/ar/'+imports[key].replace(/^\.\//,'')+quote;
      });
      writeFileSync(dest,code);
    }else if(/\.(?:js|css|svg|txt|json|webmanifest)$/.test(name)){
      // Match the offline fingerprint on Windows and Unix checkouts.
      // A CRLF-only change need not invalidate an installed game asset.
      writeFileSync(dest,read(source));
    }else copyFileSync(source,dest);
  }
  assert(hashes.size>0);
  for(const name of ['ar/index.html','ar/baylight.html','c3/index.html','c3/baylight.html']){
    const dest=join(assets,name);
    writeFileSync(dest,preload(name,read(dest)));
  }
  const headers=`/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
/ar/skyport/city-bake.js
  Content-Security-Policy: default-src 'none'; script-src 'self'; frame-ancestors 'none'
`;
  writeFileSync(join(assets,'_headers'),headers);
  const hash=createHash('sha256');
  hash.update(headers);
  for(const name of files.keys())hash.update(name).update(readFileSync(join(assets,name)));
  for(const path of ['cloud/worker.mjs','cloud/room.mjs','cloud/baylight.mjs','cloud/guard.mjs','cloud/terrain.mjs','wrangler.jsonc'])hash.update(read(join(root,path)));
  const release=manifest.name+'-'+hash.digest('hex').slice(0,12);
  // Cloud pages and modules differ from the standalone web export. Give
  // this exact deployment a matching service worker and navigation token.
  const cacheScript=join(assets,'ar/skyport/precache.js');
  // Compare the final bytes, including the import aliases rewritten above.
  // Only large files justify reading and hashing the previous offline copy.
  const fingerprints={};
  for(const path of manifest.paths){
    if(path.endsWith('.html'))continue;
    const contents=readFileSync(join(assets,'ar',path));
    if(contents.length>=32768)fingerprints[path]=createHash('sha256').update(contents).digest('base64');
  }
  writeFileSync(cacheScript,'self.skyportCache = '+JSON.stringify({...manifest,name:release,fingerprints})+';\n');
  writeFileSync(join(out,'build.json'),JSON.stringify({hashes:[...hashes].join(' '),release}));
  console.log(files.size+' public assets · '+release);
}
mkdirSync(out,{recursive:true});
const hooks=registerHooks({resolve(name,context,next){
  if(Object.hasOwn(imports,name))return {shortCircuit:true,url:new URL('../public/'+imports[name],import.meta.url).href};
  return next(name,context);
}});
const ctx=new Proxy({},{get:(obj,key)=>obj[key]??(()=>ctx)});
globalThis.document={createElement:()=>({getContext:()=>ctx})};
const {buildCity}=await import('../public/js/city.js');
const {buildLandmarks}=await import('../public/js/landmarks.js');
const data=JSON.parse(read(join(site,'data/marina.json')));
const city=buildCity(data);
buildLandmarks(data,city.field);
const field=encodeField(city.field);
// A browser player, native player and the room have to share the course.
// Fail a release if course edits haven't reached the bundled iPhone data.
const native=JSON.parse(read(join(root,'ios/Skyport/Circuit.json')));
const stale='iPhone course is out of date. Run npm run ios:assets.';
assert.deepEqual(native.gates,raceGates,stale);
assert.deepEqual(native.start,raceStart,stale);
assert.deepEqual(native.colors,raceColors.map(color=>parseInt(color.slice(1),16)),stale);
assert.deepEqual(native.lanes,raceLanes,stale);
assert.deepEqual(native.bots,raceBots,stale);
assert.equal(native.protocolVersion,raceProtocol,stale);
assert.deepEqual(native.stops.map(stop=>stop.name),chapters.slice(1,-1).map(([name])=>name),stale);
assert.deepEqual(native.field,field,stale);
const check=decodeField(field);
for(let k=0;k<city.field.data.length;k++){
  const x=field.x0+(k%field.w+.5)*field.cell,z=-field.y0-(Math.floor(k/field.w)+.5)*field.cell;
  for(const y of city.field.hiTop[k]?[10,120,340]:[112]){
    const a=city.field.around(x,z,y),b=check.around(x,z,y);
    assert(a.floor===b.floor&&a.ceiling===b.ceiling,'Collision mismatch at '+x+', '+z);
  }
}
writeFileSync(join(out,'field.json'),JSON.stringify(field));
console.log('Matched '+field.w*field.h+' collision cells, including elevated decks.');
hooks.deregister();
