import * as T from 'three';

// The scene is rendered to the normal browser MSAA canvas. Copy its resolved
// display colours, filter highlights at low resolution, then composite once.
// This avoids a second full-size multisampled colour/depth attachment.
export function createFilm(renderer) {
  const scene=new T.Scene(),cam=new T.OrthographicCamera(-1,1,1,-1,0,1);
  const geometry=new T.PlaneGeometry(2,2);
  const lamps=new T.WebGLRenderTarget(1,1,{depthBuffer:false});
  const halo=new T.WebGLRenderTarget(1,1,{depthBuffer:false});
  const uniforms={
    plate:{value:null},lightMap:{value:lamps.texture},softMap:{value:halo.texture},
    delta:{value:new T.Vector2()},night:{value:1},focus:{value:0}
  };
  const make=shader=>new T.ShaderMaterial({
    uniforms,depthTest:false,depthWrite:false,toneMapped:false,blending:T.NoBlending,
    vertexShader:`
      varying vec2 st;
      void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}
    `,
    fragmentShader:`
      uniform sampler2D plate,lightMap,softMap;
      uniform vec2 delta;
      uniform float night,focus;
      varying vec2 st;
      ${shader}
    `
  });
  const extract=make(`
    vec3 threshold(vec2 p) {
      vec3 c=texture2D(plate,p).rgb;
      float l=dot(c,vec3(.272,.63,.098));
      return c*c*smoothstep(.52,.95,l);
    }
    void main() {
      vec2 d=delta*1.04;
      vec3 glow=threshold(st+d.xy)+threshold(st-d.xy)+threshold(st+vec2(d.x,-d.y))+threshold(st+vec2(-d.x,d.y));
      gl_FragColor=vec4(glow*.25,1.);
    }
  `);
  const spread=make(`
    void main(){
      vec2 d=delta*6.7;
      vec3 c=texture2D(lightMap,st).rgb*4.;
      c+=2.*(texture2D(lightMap,st+vec2(d.x,0.)).rgb+texture2D(lightMap,st-vec2(d.x,0.)).rgb
        +texture2D(lightMap,st+vec2(0.,d.y)).rgb+texture2D(lightMap,st-vec2(0.,d.y)).rgb);
      c+=texture2D(lightMap,st+d).rgb+texture2D(lightMap,st-d).rgb+
        texture2D(lightMap,st+vec2(d.x,-d.y)).rgb+texture2D(lightMap,st+vec2(-d.x,d.y)).rgb;
      gl_FragColor=vec4(.0625*c,1.);
    }
  `);
  const grade=make(`
    void main(){
      vec3 rgb=texture2D(plate,st).rgb;
      vec3 nearGlow=texture2D(lightMap,st).rgb;
      vec2 d=delta*9.5;
      vec3 wide=(texture2D(softMap,st+d).rgb+texture2D(softMap,st-d).rgb+
        texture2D(softMap,st+vec2(d.x,-d.y)).rgb+texture2D(softMap,st+vec2(-d.x,d.y)).rgb)*.25;
      vec3 glow=.46*wide+.54*nearGlow;
      // Roll off the brightest sky instead of whitening the entire sunset.
      float sun=smoothstep(.23,.86,wide.r);
      rgb+=glow*(1.-sun*.89)*(1.-rgb)*mix(.52,1.12,night);
      float luma=dot(rgb,vec3(.269,.613,.118));
      rgb=mix(vec3(luma),rgb,1.063);
      rgb=mix(rgb,rgb*rgb*(3.-2.*rgb),.185);
      rgb+=night*vec3(-.007,.006,.022)*(1.-smoothstep(.065,.52,luma));
      rgb+=vec3(.025,.012,-.006)*smoothstep(.42,.95,luma)*(1.-luma);
      vec2 axis=st-.5;
      float edge=smoothstep(.066,.55,dot(axis,axis));
      rgb*=1.-(.085+focus*.123)*edge;
      gl_FragColor=vec4(clamp(rgb,0.,1.),1.);
    }
  `);
  const card=new T.Mesh(geometry,extract);
  card.frustumCulled=false;scene.add(card);
  const pass=(material,target)=>{
    card.material=material;
    renderer.setRenderTarget(target);
    renderer.render(scene,cam);
  };
  let plate=null;
  function apply(dark,closeup=false){
    const {width:w,height:h}=renderer.domElement;
    if(!w||!h)return;
    if(!plate||plate.image.width!==w||plate.image.height!==h){
      plate?.dispose();
      plate=new T.FramebufferTexture(w,h);
      plate.magFilter=plate.minFilter=T.LinearFilter;
      uniforms.plate.value=plate;
      uniforms.delta.value.set(1/w,1/h);
      lamps.setSize(Math.ceil(w/4),Math.ceil(h/4));
      halo.setSize(Math.ceil(w/10),Math.ceil(h/10));
    }
    uniforms.night.value=+dark;
    uniforms.focus.value=+closeup;
    renderer.copyFramebufferToTexture(plate);
    const clear=renderer.autoClear;
    try{
      renderer.autoClear=false;
      pass(extract,lamps);pass(spread,halo);pass(grade,null);
    }finally{
      renderer.setRenderTarget(null);renderer.autoClear=clear;
    }
  }
  function dispose(){
    for(const item of [plate,lamps,halo,extract,spread,grade,geometry])item?.dispose();
  }
  return {apply,dispose};
}
