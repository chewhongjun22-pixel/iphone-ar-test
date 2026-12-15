// CPU renderer for a lost or unavailable WebGL context. Project columns of
// the height field front to back using the same camera and site coordinates.
// Costs are bounded by the output resolution. No flat board or substitute map.
import {readImage,clamp,lerp} from './reach.js';
export function relief(canvas,land,map=readImage(land.map,1024)){
  const ctx=canvas.getContext('2d');
  let w,h,pixels,scale,detail,lastWidth,lastHeight;
  function resize(width,height){
    scale=Math.min(1,780/width,660/height);
    w=canvas.width=Math.round(width*scale);h=canvas.height=Math.round(height*scale);
    pixels=ctx.createImageData(w,h);
  }
  // The SkyPark spans three separate towers. A single height field
  // would project the whole roof down to the ground, hiding both gaps.
  const {levels,heightUnit:unit}=land;
  function render(rig,game,inset){
    // C3 keeps both perspectives during a graphics reset. Reuse the map in
    // memory and rasterize the small preview only when its view changes.
    if(inset){
      detail??=relief(inset,land,map);
      if(lastWidth!==inset.width||lastHeight!==inset.height){
        detail.resize(inset.width,inset.height);
        lastWidth=inset.width;lastHeight=inset.height;
      }
      return detail.render(rig,game);
    }
    rig.solidRide=0;
    const {camera,blend}=rig,eye=camera.position;
    const f=h/(2*Math.tan(camera.fov*Math.PI/360));
    const sin=Math.sin(-camera.rotation.y),cos=Math.cos(-camera.rotation.y);
    const cp=Math.cos(camera.rotation.x),sp=Math.sin(camera.rotation.x);
    const data=pixels.data,far=Math.hypot(eye.x,eye.z)+1.1,near=Math.max(.0007,far-2.12);
    data.fill(0);
    const sky=blend>.7;
    if(sky){
      for(let y=0;y<h;y++){
        const a=clamp(.9+(y-h/2)/f-sp,0,1);
        const r=69+136*a,g=122+90*a,b=174+43*a;
        for(let i=y*w*4;i<(y+1)*w*4;i+=4){
          data[i]=r;data[i+1]=g;data[i+2]=b;data[i+3]=255;
        }
      }
    }
    for(let i=0;i<w;i++){
      const dx=(i-w*.5)/f;
      let limit=h,deckTop=h,deckFoot=0,water=h;
      const sample=sky&&levels;
      // Each vertical screen column lies on a plane through the eye.
      for(let depth=near;depth<far&&limit>0;depth+=clamp(depth/f*1.1,.00029,.004)){
        const across=dx*depth,dx2=cp>.2?(depth+sp*eye.y)/cp:0;
        let a=eye.x+sin*dx2+cos*across,b=eye.z-cos*dx2+sin*across;
        if(!sky){
          // On a steep table orbit, stepping by projected depth would skip
          // near-vertical slopes. Walk along the ground axis instead.
          const run=depth;
          const span=dx*(run*cp-eye.y*sp);
          a=eye.x+sin*run+cos*span;b=eye.z-cos*run+sin*span;
        }
        if(a*a+b*b>1)continue;
        const src=4*(Math.min(1023,Math.floor((a+1)*512))+1024*Math.min(1023,Math.floor((b+1)*512)));
        const elevation=levels?Math.max(.00038,(levels[src+1]-1)*unit):land.height(a,b);
        const run=(a-eye.x)*sin-(b-eye.z)*cos;
        const dist=cp*run+sp*(elevation-eye.y);
        if(dist<=.0002)continue;
        if(levels?.[src+2]){
          // Preserve the visible span above any nearer, shorter buildings.
          const y=(levels[src]-1)*unit-eye.y,base=(levels[src+2]-1)*unit-eye.y;
          const edge=h*.5-f*(cp*y-sp*run)/(cp*run+sp*y);
          if(edge<limit){
            deckTop=Math.min(deckTop,Math.max(0,Math.floor(edge)));
            deckFoot=Math.max(deckFoot,Math.min(limit,Math.ceil(h*.5-f*(cp*base-sp*run)/(cp*run+sp*base))));
          }
        }
        const top=Math.max(0,Math.floor(h*.5-f*(cp*(elevation-eye.y)-sp*run)/dist));
        if(top>=limit)continue;
        if(sample&&levels[src]===0&&limit===water)water=top;
        const haze=sky?clamp(dist*(levels?.33:1.1),0,.86):0;
        const r=lerp(map[src],184,haze),g=lerp(map[src+1],201,haze),blue=lerp(map[src+2],209,haze);
        let end=limit;
        if(limit===h&&!sky){
          const base=-.05-eye.y;
          end=Math.min(h,Math.ceil(h*.5-f*(cp*base-sp*run)/(cp*run+sp*base)));
        }
        for(let j=top;j<end;j++){
          const ptr=(j*w+i)*4;
          if(levels&&elevation>.036&&j>top){
            const glass=levels[src+2],v=(j-top)/Math.max(1,end-top);
            const line=j%4===0?.89:1;
            const light=line*(.92-v*.31+.14*Math.cos(4.5*run+12*i/w));
            data[ptr]=(glass?62:r*.41+36)*light;data[ptr+1]=(glass?117:g*.48+46)*light;
            data[ptr+2]=(glass?149:blue*.49+61)*light;data[ptr+3]=255;
            continue;
          }
          const shade=limit===h&&!sky?.43:1;
          data[ptr]=r*shade;data[ptr+1]=g*shade;data[ptr+2]=blue*shade;data[ptr+3]=255;
        }
        limit=top;
      }
      for(let j=deckTop;j<deckFoot;j++){
        const k=(j*w+i)*4,lit=(j-deckTop)/Math.max(1,deckFoot-deckTop);
        const value=lit>.6?116:lit<.24?226:180;
        data[k]=value;data[k+1]=value+4;data[k+2]=value+6;data[k+3]=255;
      }
      if(sample&&sp>-.6&&sp<.55){
        // A still reflection on the foreground water, bounded by the quay.
        for(let j=water;j<h;j++){
          const y=2*water-j-1+Math.round(Math.sin(j*.75+i*.04)*2);
          if(y<0||y>=water)continue;
          const src=(y*w+i)*4,dest=(j*w+i)*4;
          const weight=.47-.27*(j-water)/h;
          for(let k=0;k<3;k++)data[dest+k]=lerp(data[dest+k],data[src+k],weight);
        }
      }
    }
    ctx.putImageData(pixels,0,0);
    for(const [i,[x,z]] of land.sites.entries()){
      const [a,b,visible]=rig.project(x,z),[,top]=rig.project(x,z,.027);
      if(!visible)continue;
      const size=clamp((b-top)*.22,2,34);
      ctx.fillStyle='#d1cdb9';ctx.fillRect(scale*(a-size*.5),scale*top,scale*size,scale*(b-top));
      ctx.fillStyle=game.lanes[i].hp?'#71faff':land.marina?'#28414c':'#ff8563';
      ctx.fillRect(scale*(a-size*.7),scale*top,scale*size*1.4,scale*size*.54);
    }
  }
  return {render,resize};
}
