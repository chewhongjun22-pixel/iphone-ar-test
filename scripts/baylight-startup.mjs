// Encode the first-frame textures from the game's own terrain and turntable.
// Run after regenerating Kestrel Reach or the ten Baylight pieces.
import {execFileSync} from 'node:child_process';
import {statSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const dir=fileURLToPath(new URL('../web/baylight/',import.meta.url));
for(const [input,filter,name,quality] of [
  ['pieces.webp','crop=1120:112:0:0','hand.webp',93],
  ['reach.webp','scale=896:896:flags=lanczos','reach-nav.webp',78]
]){
  execFileSync(process.env.FFMPEG||'ffmpeg',['-v','error','-y','-i',input,'-frames:v','1',
    '-vf',filter,'-c:v','libwebp','-q:v',String(quality),'-compression_level','6',name],{cwd:dir,stdio:'inherit'});
  console.log(name,statSync(dir+name).size,'bytes');
}
