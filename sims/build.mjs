// node sims/build.mjs. Publish only the game and the existing licensed browser assets.
import {fileURLToPath} from 'node:url';
import {readFileSync,writeFileSync,mkdirSync,rmSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {createHash} from 'node:crypto';
const here=dirname(fileURLToPath(import.meta.url)),out=join(here,'.build');
const files=new Map();
for(const name of ['index.html','style.css','builder.css','builder.js','app.js','planner.js','sheet.js','room.js','city.js','engine.js','courses.js','flags.js','flags-ui.js','flags.css','crossing.js','crossing-ui.js','crossing.css','pieces.js','model.js','town.js','quay.js','scene.js','icons.js','audio.js']){
  files.set(name,'client/'+name);
}
for(const name of ['three.module.js','three-LICENSE.txt'])files.set(name,'../web/vendor/'+name);
for(const name of ['Geist-Regular.woff2','Geist-SemiBold.woff2','GeistMono-Medium.woff2','OFL.txt'])
  files.set(name,'../web/baylight/fonts/'+name);
for(const name of ['orbit.js','invite.js'])files.set(name,'../public/js/'+name);
// Shared licenses can come from a CRLF checkout. Keep the release hash
// stable across machines and leave binary font files byte-for-byte intact.
const assets=[...files].map(([name,path])=>{
  const data=readFileSync(join(here,path));
  return [name,name.endsWith('.txt')?Buffer.from(data.toString('utf8').replaceAll('\r\n','\n')):data];
});
const hash=createHash('sha256');
for(const [name,data] of assets)hash.update(name).update(data);
hash.update(readFileSync(join(here,'worker.mjs')));
const release=hash.digest('hex').slice(0,12);
rmSync(out,{recursive:true,force:true});
mkdirSync(join(out,'sims'),{recursive:true});
for(const [name,data] of assets)writeFileSync(join(out,'sims',name),data);
writeFileSync(join(out,'_headers'),`/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Cache-Control: public, max-age=0, must-revalidate
`);
writeFileSync(join(out,'sims/version.json'),JSON.stringify({release}));
console.log('Skyport Sims',release,assets.length,'assets',assets.reduce((v,[,b])=>v+b.length,0),'bytes');
