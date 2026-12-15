// Encode the first-frame textures from the game's own terrain and turntable.
// Run after regenerating Kestrel Reach or the ten Baylight pieces.
// Use --marina for just the Singapore height field after a city bake.
import {execFileSync} from 'node:child_process';
import {readFileSync,statSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const dir=fileURLToPath(new URL('../web/baylight/',import.meta.url));
const ffmpeg=process.env.FFMPEG||'ffmpeg';
// Each opaque texel stores three exact levels (including the SkyPark
// opening). Flat runs compress better here without PNG scanline filters.
// Reject even one changed sample, including alpha, before replacing it.
const name='marina-relief.png',source=readFileSync(dir+name);
const convert=(input,...flags)=>execFileSync(ffmpeg,['-v','error','-i','pipe:0','-frames:v','1',
  ...flags,'pipe:1'],{input,maxBuffer:8*1024*1024});
const decoded=bytes=>convert(bytes,'-pix_fmt','rgba','-f','rawvideo');
const packed=convert(source,'-c:v','png','-compression_level','9','-pred','none','-pix_fmt','rgb24','-f','image2pipe');
if(!decoded(packed).equals(decoded(source)))throw Error('Height data changed');
if(packed.length<source.length)writeFileSync(dir+name,packed);
console.log(name,statSync(dir+name).size,'bytes, identical samples');
if(process.argv.includes('--marina'))process.exit(0);
for(const [input,filter,name,quality] of [
  ['pieces.webp','crop=1120:112:0:0','hand.webp',93],
  ['reach.webp','scale=896:896:flags=lanczos','reach-nav.webp',78]
]){
  execFileSync(ffmpeg,['-v','error','-y','-i',input,'-frames:v','1',
    '-vf',filter,'-c:v','libwebp','-q:v',String(quality),'-compression_level','6',name],{cwd:dir,stdio:'inherit'});
  console.log(name,statSync(dir+name).size,'bytes');
}
