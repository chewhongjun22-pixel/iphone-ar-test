// Compare the actual route with the local Sims build, including nested assets.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
const root=new URL('/sims/',process.argv[2]||'http://127.0.0.1:8857');
const dir=new URL('./.build/sims/',import.meta.url);
const local=name=>readFileSync(new URL(name,dir));
const {release}=JSON.parse(local('version.json'));
const prefix='v-'+release+'/';
const status=await (await fetch(new URL('status',root))).json();
assert.equal(status.release,release);assert.equal(status.protocol,5);assert.equal(status.players,5);
const get=async name=>fetch(new URL(name,root),{redirect:'manual'});
// The bare Worker route is exact. Deep links use the /sims/ route below.
const redirect=await get('/sims');
assert.equal(redirect.status,308);
assert.equal(redirect.headers.get('location'),root.href);
const files=readdirSync(dir,{withFileTypes:true}).filter(d=>d.isFile()).map(d=>d.name)
  .concat(readdirSync(new URL(prefix,dir)).map(name=>prefix+name));
for(const name of files){
  const response=await get(name==='index.html'?'?town=quay':name);
  assert.equal(response.status,200,name);
  if(name==='index.html'){
    assert.equal(response.headers.get('x-sims-release'),release);
    assert.ok(response.headers.get('content-security-policy').includes("script-src 'self'"));
    assert.match(response.headers.get('cache-control'),/no-store/);
    assert.ok(local(name).includes('data-entry="./'+prefix+'app.js"'));
  }
  if(name.startsWith(prefix))assert.match(response.headers.get('cache-control')||'',/immutable/,name);
  assert.ok(Buffer.from(await response.arrayBuffer()).equals(local(name)),name+' differs');
}
for(const name of ['app.js','city.js','style.css','Geist-Regular.woff2']){
  const old=await get(name);
  assert.equal(old.status,302,name);
  assert.equal(old.headers.get('location'),new URL(prefix+name,root).href);
}
console.log('PASS ·',release,files.length,'matching files, versioned cache, town link and older entry points.');
