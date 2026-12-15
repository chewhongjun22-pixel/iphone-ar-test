import {BufferGeometry,BufferAttribute,Matrix4} from '../vendor/three.module.js';

// Reject only triangles whose entire bounding rectangle misses the table.
// Testing the vertices alone cuts holes in long bridges crossing the rim.
// Keep material batches and draw ranges, including the economy tree index.
export function diskGeometry(source,center,radius){
  const a=source.index.array,p=source.attributes.position.array;
  const output=new a.constructor(a.length),groups=[];
  const {start,count}=source.drawRange,limit=Math.min(start+count,a.length);
  let n=0;
  const parts=source.groups.length?source.groups:[{start,count:limit-start}];
  for(const group of parts){
    const offset=n,end=Math.min(limit,group.start+group.count);
    for(let i=Math.max(start,group.start);i+2<end;i+=3){
      const u=a[i]*3,v=a[i+1]*3,w=a[i+2]*3;
      const x=Math.max(0,Math.min(p[u],p[v],p[w])-center.x,center.x-Math.max(p[u],p[v],p[w]));
      const z=Math.max(0,Math.min(p[u+2],p[v+2],p[w+2])-center.z,center.z-Math.max(p[u+2],p[v+2],p[w+2]));
      if(x*x+z*z>radius*radius)continue;
      output[n++]=a[i];output[n++]=a[i+1];output[n++]=a[i+2];
    }
    if(n>offset&&source.groups.length)groups.push({start:offset,count:n-offset,materialIndex:group.materialIndex});
  }
  if(n>=(limit-start)*.93)return;
  const table=new BufferGeometry();
  table.attributes={...source.attributes};
  table.setIndex(new BufferAttribute(output.slice(0,n),1));
  table.groups=groups;
  table.boundingSphere=source.boundingSphere;
  table.boundingBox=source.boundingBox;
  return table;
}

export function tableMeshes(group,center,radius){
  const identity=new Matrix4(),meshes=[];
  group.updateMatrixWorld(true);
  group.traverse(o=>{
    const source=o.geometry;
    if(!o.isMesh||o.isInstancedMesh||!o.matrixWorld.equals(identity)||
      !source.index||source.index.count<6000||source.attributes.position.itemSize!==3||
      source.attributes.position.isInterleavedBufferAttribute)return;
    // Leave a lip outside the shader crop for animated leaves and glazing.
    const cut=diskGeometry(source,center,radius+24);
    if(cut)meshes.push({o,source,cut});
  });
  let active=false;
  function select(table){
    if(table===active)return;
    active=table;
    for(const {o,source,cut} of meshes)o.geometry=table?cut:source;
  }
  return {select,dispose(){
    select(false);
    for(const {cut} of meshes)cut.dispose();
  }};
}
