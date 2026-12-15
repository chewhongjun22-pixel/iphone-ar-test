import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
// Pass the original 16:9 reference photograph and one or more
// directories captured with the wide option of civic-check.mjs.
const [photo,...file]=process.argv.slice(2),size=720;
if(!photo||!file.length)throw Error('Supply the reference photo and capture directories');
// Manually paired material patches in the photograph (720x405) and in
// the fixed lens view (720x468). No registration or correspondence claim.
const pairs=[
 ['Bay', [342,253,475,274],[377,275,488,301]],
 ['Horizon', [165,182,248,193],[133,230,204,240]],
 ['ParkRoyal', [126,277,167,312],[123,304,183,352]],
 ['Link', [60,375,162,390],[74,434,170,456]],
 ['Ritz', [134,202,145,247],[92,234,110,285]],
 ['Esplanade', [327,316,362,345],[330,341,370,367]],
 ['Bridge', [497,321,512,337],[531,338,549,350]],
 ['Trees', [457,378,511,397],[495,426,550,449]],
 ['MBS', [342,180,350,216],[337,211,348,248]],
 ['Office', [549,176,573,217],[573,210,591,247]]
];
function img(path) {
 return execFileSync(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-i',path,'-vf','scale='+size+':-1:flags=area','-frames:v','1','-pixel_format','rgb24','-pix_fmt','rgb24','-f','rawvideo','-'],{maxBuffer:1200000});
}
function sample(a,r){
 let c=[0,0,0],n=0;
 for(let y=r[1];y<r[3];y++)for(let x=r[0];x<r[2];x++){
   for(let i=0;i<3;i++)c[i]+=a[(x+y*size)*3+i];
   n++;
 }
 return c.map(a=>Math.round(a/n));
}
function lab(c){
 const [r,g,b]=c.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
 const f=x=>x>.008856?Math.cbrt(x):7.787*x+16/116;
 const x=f((.412456*r+.357576*g+.180437*b)/.95047),y=f(.212673*r+.715152*g+.072175*b),z=f((.019334*r+.119192*g+.950304*b)/1.08883);
 return [116*y-16,500*(x-y),200*(y-z)];
}
const ref=img(photo);
if(ref.length!==720*405*3)throw Error('Expected the 16:9 waterfront photograph');
const source=pairs.map(p=>sample(ref,p[1]));
const readings=file.map(f=>{const a=img(join(f,'stamford.png'));
 if(a.length!==720*468*3)throw Error('Unexpected capture proportions');
 return pairs.map(p=>sample(a,p[2]))});
const result=readings.map(list=>list.map((v,i)=>Math.hypot(...lab(v).map((x,j)=>x-lab(source[i])[j]))));
console.log('Material, source RGB, '+file.join(', ')+' RGB, '+file.join(', ')+' CIE76');
for (let i=0;i<pairs.length;i++)console.log([pairs[i][0],source[i].join('/'), ...readings.map(l=>l[i].join('/')),...result.map(l=>l[i].toFixed(1))].join(' '));
console.log('Unweighted mean difference',result.map(l=>(l.reduce((s,a)=>s+a,0)/l.length).toFixed(1)).join(' '));
