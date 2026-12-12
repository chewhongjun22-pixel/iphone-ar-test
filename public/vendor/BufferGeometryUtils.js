// Skyport's small static geometry batching helper. Only matching attributes
// are meaningful when combining dissimilar primitives.
import {BufferGeometry,BufferAttribute} from 'three';
export function mergeGeometries(parts, groups=false) {
  const result = new BufferGeometry();
  if(!parts.length) return result;
  const counts=parts.map(p=>p.getAttribute('position').count);
  const total=counts.reduce((a,b)=>a+b,0);
  for(const name in parts[0].attributes) {
    const a=parts[0].attributes[name];
    if(!parts.every(p=>p.attributes[name]?.itemSize===a.itemSize)) continue;
    let buffer=new a.array.constructor(total*a.itemSize),i=0;
    for(const p of parts){let attr=p.attributes[name];buffer.set(attr.array,i);i+=attr.array.length}
    result.setAttribute(name,new BufferAttribute(buffer,a.itemSize,a.normalized));
  }
  const indexed=parts.some(p=>p.index);
  let start=0,v=0;
  const idx=indexed?new (total>65535?Uint32Array:Uint16Array)(parts.reduce((n,p,i)=>n+(p.index?.count??counts[i]),0)):null;
  parts.forEach((p,i)=>{
    const n=p.index?.count??counts[i];
    if(groups)result.addGroup(start,n,i);
    if(indexed)for(let j=0;j<n;j++) idx[start+j]=v+(p.index?p.index.getX(j):j);
    start+=n;v+=counts[i];
  });
  if(indexed) result.setIndex(new BufferAttribute(idx,1));
  return result;
}
