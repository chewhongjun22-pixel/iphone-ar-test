// The craft uses a small analytic environment instead of a per-pilot cube
// camera. Normals and the reflected view share world coordinates so dusk
// highlights travel over the shell as the pilot rolls and turns.
export const bodyVertex = /* glsl */ `
  attribute float glow;
  attribute float finish;
  varying vec3 vN;
  varying vec3 vV;
  varying vec3 vC;
  varying vec2 vUv;
  varying vec2 vPaint;
  varying float vCavity;
  void main(){
    vec4 p=modelMatrix*vec4(position,1.);
    vN=normalize(mat3(modelMatrix)*normal);
    vV=cameraPosition-p.xyz;
    vC=color;
    vUv=uv;
    vPaint=vec2(glow,finish);
    float under=1.-smoothstep(.5,2.1,position.y);
    float central=1.-smoothstep(1.4,2.7,abs(position.x));
    vCavity=1.-.24*under*central;
    gl_Position=projectionMatrix*viewMatrix*p;
  }
`;

export const bodyFragment = /* glsl */ `
  uniform bool uTablePilot;
  uniform vec3 uAccent;
  uniform float uTime;
  uniform float uPower;
  uniform sampler2D uCarbon;
  uniform sampler2D uBadge;
  varying vec3 vN;
  varying vec3 vV;
  varying vec3 vC;
  varying vec2 vUv;
  varying vec2 vPaint;
  varying float vCavity;

  vec3 bayReflection(vec3 r,float metal){
    float sky=smoothstep(-.15,.13,r.y);
    float horizon=1.-smoothstep(.0,.34,abs(r.y));
    vec3 light=mix(vec3(.028,.055,.105),vec3(.34,.51,.77),sky);
    light=mix(light,vec3(.12,.24,.52),smoothstep(.18,.92,r.y));
    light+=vec3(.85,.44,.27)*horizon*(.5-.36*r.x);
    // Long cool highlights along the milled edges and the recording lens.
    float strip=1.-smoothstep(.02,.11+.09*(1.-metal),abs(r.y-.51+.24*r.z));
    light+=vec3(.61,.81,1.)*strip;
    light+=vec3(.54,.76,.96)*pow(max(0.,dot(r,normalize(vec3(.68,.21,.8)))),18.);
    return light;
  }

  void main(){
    vec3 N=normalize(vN),V=normalize(vV);
    vec3 L=normalize(vec3(-1.,.055,-.62));
    float kind=vPaint.y;
    float metal=1.-step(.35,abs(kind-2.));
    float rubber=1.-step(.35,abs(kind-3.));
    float trim=step(.75,vPaint.x);
    vec3 base=mix(vC,uAccent,trim);
    float grain=1.;
    #ifndef FLEET
      if(kind<.5){
        vec3 fibre=texture2D(uCarbon,vUv).rgb;
        grain=.55+.93*fibre.b;
        base*=grain;
        vec3 side=normalize(cross(N,abs(N.y)>.85?vec3(0,0,1):vec3(0,1,0)));
        N=normalize(N+.095*((fibre.x-.5)*side+(fibre.y-.5)*cross(N,side)));
      }
      if(kind>6.5){
        vec4 badge=texture2D(uBadge,vUv);
        base=mix(base,badge.rgb,badge.a);
      }
    #endif
    vec3 R=reflect(-V,N);
    float facing=clamp(dot(N,V),0.,1.);
    float rim=pow(1.-facing,3.);
    float sky=N.y*.5+.5;
    float sun=max(dot(N,L),0.);
    float fill=max(dot(N,normalize(vec3(.55,.85,.58))),0.);
    vec3 ambient=mix(vec3(.18,.23,.31),vec3(.85,.96,1.16),sky);
    vec3 diffuse=ambient+sun*vec3(1.45,.83,.49)+fill*vec3(.15,.25,.37);
    vec3 shade=base*(diffuse+trim*vec3(.31,.23,.12))*vCavity;
    #ifdef FLEET
      shade+=vec3(.36,.5,.75)*rim*.26+metal*sky*.09;
    #else
      float satin=1.-step(.4,abs(kind-1.));
      float gloss=(.045+.23*metal+.015*trim+.052*satin)*(1.-.85*rubber);
      // Retain a cool shadow under the warm pearl shoulders.
      float shoulder=satin*smoothstep(.53,.91,vC.r);
      shade*=mix(vec3(1.),vec3(.81,.81,.77),shoulder);
      float strength=gloss*(.48+.52*grain)+rim*(.215+.24*metal-.17*rubber);
      vec3 reflected=bayReflection(R,metal);
      vec3 specColour=mix(vec3(1.),mix(vec3(.27),base, .78),metal);
      shade+=reflected*specColour*strength*vCavity;
      float spot=pow(max(0.,dot(R,L)),mix(28.,88.,metal));
      shade+=vec3(1.,.58,.29)*spot*(.25+.72*metal)*specColour;
      shade+=vec3(.36,.61,.96)*rim*max(0.,N.y)*.14;
      if(abs(kind-5.)<.3){
        // The lens face has its own polar UVs. Film coatings shift from
        // violet at the barrel to teal around the deep aperture.
        vec2 uv=vUv*2.-1.;
        float r=length(uv);
        vec3 tint=mix(vec3(.025,.18,.29),vec3(.095,.055,.19),smoothstep(.42,.96,r));
        float iris=smoothstep(.31,.36,r)*(1.-smoothstep(.76,.99,r));
        float grooves=(1.-smoothstep(.028,.114,fwidth(r)))*sin(r*82.);
        vec3 glass=vec3(.004,.009,.024)+tint*iris*(.49+.12*grooves);
        float glint=1.-smoothstep(.055,.11,length(uv-vec2(-.28,.31)));
        float softbox=1.-smoothstep(.014,.07,abs(r-.69));
        shade=glass+glint*vec3(.8,.93,1.)+softbox*max(0.,uv.y)*vec3(.27,.78,.9);
        vec3 bubble=reflect(-V,normalize(N+vec3(.33*uv,.0)));
        float skyLine=smoothstep(.06,.175,bubble.y);
        shade+=bayReflection(bubble,.91)*vec3(.055,.13,.2)*(.16+.41*skyLine+rim);
        float arc=(1.-smoothstep(.012,.053,abs(r-.85)))*max(0.,uv.x-uv.y);
        shade+=vec3(.07,.19,.47)*arc;
      }
    #endif
    shade*=mix(vec3(1.),vec3(1.08,.74,.52),trim*smoothstep(.25,.82,uAccent.r-uAccent.b));
    if(abs(kind-6.)<.3){
      float pulse=.5+.5*sin(uTime*3.2);
      shade=base*(1.+.35*uPower+.15*pulse)+vec3(.04,.035,.025);
    }
    // A coloured canopy and white shoulders keep the small model legible
    // against both a pale roof and a dark reflection in the bay.
    if(uTablePilot){
      float panel=(1.-step(1.5,kind))*smoothstep(.2,.8,N.y);
      vec3 livery=mix(uAccent*1.32,vec3(.88,.94,1.),step(.5,kind));
      shade=mix(shade*.63,livery,panel*.93);
      shade+=trim*uAccent*.9+rim*vec3(.14,.19,.23);
    }
    // Soft shoulder retains the colour of reflected light on hot metal.
    shade/=1.+max(shade-.65,vec3(0.))*.66;
    gl_FragColor=vec4(shade,1.);
    #include <colorspace_fragment>
  }
`;

// A single transparent batch on the player aircraft. The soft falloff
// around each real light fades as that side of the aircraft turns away.
export const beaconVertex = /* glsl */ `
  attribute float radius;
  varying vec2 pointUV;
  varying vec3 lightColour;
  varying float visibility;
  void main(){
    vec4 p=modelViewMatrix*vec4(position,1.);
    vec3 towards=normalize(-p.xyz);
    visibility=smoothstep(.05,.73,dot(towards,normalize(normalMatrix*normal)));
    pointUV=uv;
    lightColour=color;
    p.xy+=uv*vec2(1.,.72)*radius*4.;
    gl_Position=projectionMatrix*p;
  }
`;
export const beaconFragment = /* glsl */ `
  varying vec2 pointUV;
  varying vec3 lightColour;
  varying float visibility;
  void main(){
    float d=length(pointUV);
    float halo=pow(max(0.,1.-d),2.7);
    float core=1.-smoothstep(.025,.20,d);
    float strength=visibility*(.47*halo+.32*core);
    gl_FragColor=vec4(lightColour+.09*core,strength);
    #include <colorspace_fragment>
  }
`;

export const discVertex = /* glsl */ `
  uniform float uRadius;
  varying vec2 vDisc;
  void main(){
    vDisc=position.xz/uRadius;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
  }
`;
export const discFragment = /* glsl */ `
  uniform bool uTablePilot;
  uniform vec3 uAccent;
  uniform float uSpeed;
  uniform float uPhase;
  varying vec2 vDisc;
  void main(){
    float r=length(vDisc);
    float edge=max(.009,min(.085,fwidth(r)));
    float speed=smoothstep(.18,.84,uSpeed);
    float a=atan(vDisc.y,vDisc.x+.00001)+uPhase-.41*r*r;
    // Smooth the paired blades over the shutter angle. Tip paint is
    // strongest during a blade pass and fades as motor speed rises.
    float sweep=abs(sin(a));
    float arc=1.-smoothstep(.012,.31+.57*speed+edge,sweep);
    float body=smoothstep(.095,.21,r)*(1.-smoothstep(.86,1.,r));
    float tip=smoothstep(.826-edge,.887+edge,r)*(1.-smoothstep(.938-edge,.982+edge,r));
    float line=1.-smoothstep(.006,.018+edge,abs(r-.965));
    float glint=pow(.5+.5*cos(2.*a+.85),4.);
    vec3 blurred=mix(vec3(.013,.025,.053),vec3(.38,.52,.68),.08*speed+.21*glint);
    vec3 ink=mix(blurred,uAccent*vec3(.99,.86,.73),tip*(.63+.37*arc));
    ink+=line*vec3(.44,.49,.54)*(.4+.6*glint);
    float alpha=body*(.067+.066*speed+arc*(.42-.33*speed));
    alpha+=tip*(.068+arc*(.56-.38*speed))+.12*line*glint;
    if(uTablePilot){
      // Keep the motor and two moving tips readable at miniature scale.
      // The bay remains visible through most of the spinning disc.
      float band=smoothstep(.67-edge,.92+edge,r);
      vec3 rim=mix(uAccent,vec3(1.),.04+.61*glint*glint);
      ink=mix(vec3(.006,.015,.029),rim,band);
      alpha=mix(.28+.22*arc,.53+.31*glint,band);
    }
    gl_FragColor=vec4(ink,alpha*smoothstep(.09,.47,uSpeed));
    #include <colorspace_fragment>
  }
`;
