import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {at,radius,unpackTable} from '../web/baylight/marina.js';

const packed=readFileSync(new URL('../web/baylight/marina-table.bin',import.meta.url));
const raw=gunzipSync(packed);
const bytes=()=>raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength);
const model=unpackTable(bytes());

test('the shipped Marina model fits the mobile download and geometry budgets',()=>{
  const {position,paint,index,board,close,eye,glass,width,height}=model;
  assert.ok(packed.byteLength<450*1024);
  assert.ok(model.mirror>0&&model.mirror<board*.55,'lightweight reflection pass');
  assert.ok(board/3<105000&&board<close&&close<eye&&eye/3<145000);
  assert.ok(eye<index.length&&index.length-eye<3500);
  const count=position.length/3;
  assert.equal(paint.length,4*count);
  assert.ok(index.every(id=>id<count));
  assert.equal(glass.length,width*height*4);
  assert.ok(height>20);
  let maxY=0,sands=0;
  const probes=new Set();
  for(let i=0;i<count;i++){
    const finish=paint[i*4+3],y=position[i*3+1]/8;
    maxY=Math.max(maxY,y);
    if(finish===6)sands=Math.max(sands,y);
    if(finish>10){
      assert.ok(paint[i*4]<height);
      assert.ok(paint[i*4+1]>=20&&paint[i*4+2]>=50);
      probes.add(paint[i*4]);
    }
  }
  assert.ok(probes.size>20,'individual glass elevations');
  assert.ok(maxY>=280&&maxY<=320);
  assert.ok(sands>175&&sands<211,'hotel glazing in metres');
});

test('the ride carries the waterfront planting without adding geometry to the overview',()=>{
  const {close,eye,paint,index,position}=model;
  let crowns=0;
  for(let i=0;i<eye;i++){
    const v=index[i];
    if(paint[4*v+3]!==7)continue;
    assert.ok(i>=close,'billboard in table or reflection mesh');
    assert.ok((paint[4*v]&127)>0&&paint[4*v+2]<4,'invalid crown width or atlas row');
    assert.ok(position[3*v+1]>=0&&position[3*v+1]<24*8);
    crowns++;
  }
  assert.ok(crowns>=6000&&crowns%6===0,'waterfront trees are two triangles per crown');
  const atlas=readFileSync(new URL('../web/baylight/marina-crowns.webp',import.meta.url));
  assert.ok(atlas.byteLength<10000&&atlas.toString('ascii',8,12)==='WEBP');
});

test('the whole Singapore run, including its passing width, lies on rendered water',()=>{
  const {position,index,eye}=model;
  const wet=[];
  const point=i=>[position[3*i]/(8*radius),position[3*i+2]/(8*radius)];
  const cross=([x,y],[u,v],[a,b])=>(u-x)*(b-y)-(v-y)*(a-x);
  for(let i=eye;i<index.length;i+=3){
    const a=point(index[i]),b=point(index[i+1]),c=point(index[i+2]);
    const sign=Math.sign(cross(a,b,c));
    if(sign)wet.push(p=>sign*cross(a,b,p)>=0&&sign*cross(b,c,p)>=0&&sign*cross(c,a,p)>=0);
  }
  for(let i=0;i<=200;i++)for(const dx of [0,-.018,.018]){
    const [x,z]=at(0,i/200);
    assert.ok(wet.some(contains=>contains([x+dx,z])),`sample ${i}, offset ${dx}`);
  }
});

test('a partial download or corrupt draw range fails before WebGL buffer creation',()=>{
  assert.throws(()=>unpackTable(new ArrayBuffer(12)),/header/);
  assert.throws(()=>unpackTable(bytes().slice(0,-4)),/Invalid table/);
  const bad=bytes(),header=new Uint32Array(bad,0,9);
  header[3]=header[5]+3;
  assert.throws(()=>unpackTable(bad),/Invalid table/);
  const overflow=bytes(),words=new Uint32Array(overflow);
  words[words.length-words[2]]=words[1];
  assert.throws(()=>unpackTable(overflow),/Invalid table index/);
});
