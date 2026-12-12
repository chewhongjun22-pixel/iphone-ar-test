// node scripts/render-score.mjs Marina-Bay.wav
// A fresh 44.1 kHz, stereo, signed 16-bit PCM file, exactly one flyover.
import {openSync,closeSync,writeSync} from 'node:fs';
import {resolve} from 'node:path';
import {scoreRenderer} from '../public/js/score.js';

const file=resolve(process.argv[2]||'Marina-Bay.wav');
if(!/\.wav$/i.test(file))throw Error('Choose a new .wav filename.');
const rate=44100,engine=scoreRenderer(rate),bytes=engine.total*4;
const header=Buffer.alloc(44);
header.write('RIFF');header.writeUInt32LE(36+bytes,4);header.write('WAVEfmt ',8);
header.writeUInt32LE(16,16);header.writeUInt16LE(1,20);header.writeUInt16LE(2,22);
header.writeUInt32LE(rate,24);header.writeUInt32LE(4*rate,28);
header.writeUInt16LE(4,32);header.writeUInt16LE(16,34);
header.write('data',36);header.writeUInt32LE(bytes,40);
const channel=new Float32Array(16384),other=new Float32Array(channel.length);
const audio=Buffer.alloc(channel.length*4);
const out=openSync(file,'wx');
function write(data){
  for(let i=0;i<data.length;)i+=writeSync(out,data,i,data.length-i);
}
let peak=0,power=0;
try{
  write(header);
  for(let i=0;i<engine.total;i+=channel.length){
    const n=Math.min(channel.length,engine.total-i);
    engine.render(channel.subarray(0,n),other.subarray(0,n));
    for(let j=0;j<n;j++){
      const a=channel[j],b=other[j];
      if(!Number.isFinite(a+b))throw Error('Non-finite sample at frame '+(i+j));
      peak=Math.max(peak,Math.abs(a),Math.abs(b));power+=a*a+b*b;
      audio.writeInt16LE(Math.round(a*32767),4*j);
      audio.writeInt16LE(Math.round(b*32767),4*j+2);
    }
    write(audio.subarray(0,n*4));
  }
}finally{closeSync(out)}
console.log(file,engine.total+' frames at '+rate+' Hz, '+engine.total/rate+' s stereo');
console.log('Peak '+(20*Math.log10(peak)).toFixed(2)+' dBFS, RMS '+(10*Math.log10(power/(2*engine.total))).toFixed(2)+' dBFS');
