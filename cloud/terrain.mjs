// Bake repeated spans, not a second low-resolution guess at the skyline.
export function encodeField({x0,y0,cell,w,h,data,hiBottom,hiTop}){
  function pack(values){
    const runs=[];
    for(let i=0;i<values.length;){
      const start=i,value=values[i++];
      while(i<values.length&&values[i]===value)i++;
      if(value)runs.push(start,i,value);
    }
    return runs;
  }
  return {x0,y0,cell,w,h,bands:[data,hiBottom,hiTop].map(pack)};
}
export function decodeField({x0,y0,cell,w,h,bands}){
  const [floor,bottom,top]=bands.map(runs=>{
    const buf=new Float32Array(w*h);
    for(let k=0;k<runs.length;k+=3)buf.fill(runs[k+2],runs[k],runs[k+1]);
    return buf;
  });
  return {
    around(x,z,y,out={}){
      const i=Math.floor((x-x0)/cell),j=Math.floor((-z-y0)/cell);
      out.floor=0;out.ceiling=Infinity;
      if(i<0||j<0||i>=w||j>=h)return out;
      const k=j*w+i;
      if(top[k]>0&&y<(bottom[k]+top[k])/2&&bottom[k]>floor[k]+8){
        out.floor=floor[k];out.ceiling=bottom[k];
      }else out.floor=Math.max(floor[k],top[k]);
      return out;
    }
  };
}
