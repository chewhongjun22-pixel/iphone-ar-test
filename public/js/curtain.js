// Day and dusk share the same surveyed buildings, grid of glazing units,
// partition blinds and office leases. Fine lines converge to their area
// coverage at a distance. No line primitives or transparent window layers.
export const curtain = /* glsl */ `
  uniform sampler2D uGlazing;
  varying vec4 vFrontage;

  // Box-filter a periodic strip over the pixel footprint. Very narrow
  // mullions must not grow to a full pixel when viewed from the far bank.
  float paneStrip(float t,float width,float dx) {
    dx=max(dx,.0001);
    float d=abs(fract(t+.5)-.5);
    float span=.5*(width+dx);
    float a=clamp(span-d,0.,min(dx,width));
    a+=clamp(span+d-1.,0.,min(dx,width));
    return mix(a/dx,width,smoothstep(.52,1.,dx));
  }

  vec3 curtainWall(vec3 n, vec3 eye, float rim, float sun, float exposure) {
    int type=int(vFrontage.x+.5);
    float row=(vFrontage.w+.5)/float(textureSize(uGlazing,0).y);
    vec3 tint=texture2D(uGlazing,vec2(.5/514.,row)).rgb;
    float x=vEdge.x, w=vEdge.y, y=vPos.y;
    float ledge=vEdge.w-vEdge.z, edgeDist=min(x,w-x);
    vec2 metres=max(fwidth(vEdge.xz),vec2(.0001));
    float dy=metres.y, dx=metres.x;
    float pitch=vFrontage.y*.05, floorH=vFrontage.z*.05;
    float bays=max(1.,floor(w/pitch+.5));
    float along=mix(vBuilding.y/pitch,x*bays/max(w,.1),smoothstep(3.,7.,w));
    vec2 grid=vec2(along,y/floorH);
    vec2 px=max(fwidth(grid),vec2(.0001));
    float pixel=max(px.x,px.y);
    float closeUp=1.-smoothstep(.115,.57,pixel);
    float nearPane=1.-smoothstep(.34,1.3,pixel);
    float high=smoothstep(7.,245.,y);
    float face=floor(dot(n.xz,vec2(19.,-33.))+.5);
    vec2 cell=floor(grid)+floor(vec2(53.,173.)*vBuilding.x)+vec2(face,0.);
    vec2 inset=mix(vec2(.5),fract(grid),smoothstep(.09,.69,pixel));
    vec4 unit=textureGrad(uOffice,(cell+inset)/256.,dFdx(grid)/208.,dFdy(grid)/208.);
    vec4 office=textureGrad(uOffice,(grid*vec2(.24,.8)+vec2(face,91.*vBuilding.x))/256.,
                            dFdx(grid)*vec2(.28,1.)/256.,dFdy(grid)*vec2(.28,1.)/256.);
    // Leases span several panes and floors. This low frequency term
    // survives in the tabletop view when single blinds have disappeared.
    vec2 tenancy=vec2(.105,.39);
    vec4 lease=textureGrad(uOffice,(grid*tenancy+vec2(107.*vBuilding.x,face))/256.,
                           dFdx(grid)*tenancy/256.,dFdy(grid)*tenancy/256.);
    // Broad curtain-wall waves are fixed to the building. Deviations of
    // individual panels fade at distance so highlights do not twinkle.
    vec2 ripple=vec2(sin(x*.27+y*.018),cos(y*.135+vBuilding.y*.055))*.006;
    ripple+=(unit.ga-.5)*.031*nearPane+vec2(lease.a-.5,office.b-.27)*.025;
    vec3 r=reflect(-eye,n);
    r=normalize(r+vec3(n.z*ripple.x,ripple.y,-n.x*ripple.x));
    float azimuth=fract(atan(r.z,r.x)*.159154943);
    vec4 skyline=texture2D(uGlazing,vec2((1.5+512.*azimuth)/514.,row));
    vec2 distanceToWall=skyline.ga*1530.;
    vec2 floorAtRay=y+distanceToWall*r.y/max(.16,length(r.xz));
    vec2 skylineEdge=skyline.rb*318.75-floorAtRay;
    vec2 feather=vec2(2.+dy)+.007*distanceToWall;
    vec2 hit=smoothstep(-feather,feather,skylineEdge)*smoothstep(vec2(0.),vec2(.06),skyline.rb);
    hit*=smoothstep(-feather,feather,floorAtRay);
    float reflectedWall=max(hit.x,hit.y);
    float neighbour=mix(distanceToWall.y,distanceToWall.x,hit.x);
    float reflectedY=mix(floorAtRay.y,floorAtRay.x,hit.x);
    float stripeWidth=max(.001,max(dy*.34,.195*fwidth(reflectedY)));
    float opposingFloors=paneStrip(reflectedY*.235,.19,stripeWidth);
    float level=smoothstep(0.,24.,y);
    float edge=lineAA(edgeDist,.74,dx)*smoothstep(2.,6.,w);
    float crown=lineAA(ledge,.78,max(dy,fwidth(ledge)));
    float cap=0.,piers=0.,screen=0.,dark=0.,planted=0.;
    float jamb=.055,slab=.115;
    vec3 metal=vec3(.38,.43,.46);
    float brightness=1.;

    if(type==1){ // MBFC, overlapping indigo fins and recessed spandrels
      jamb=.032;slab=.095;
      metal=vec3(.074,.145,.205);
      dark=.56*paneStrip((y-11.)/46.,.063,dy/46.);
      screen=.84*lineAA(ledge,11.,dy);
      piers=.6*edge;
    }else if(type==2){ // The Sail, pale silver mullions and split sheer walls
      brightness=.955;jamb=.088;slab=.097;
      metal=vec3(.48,.59,.565);
      float seam=lineAA(abs(vPos.x+732.),1.1,max(fwidth(vPos.x),.01));
      piers=max(seam,.56*paneStrip(along/4.,.061,px.x*.25));
      screen=lineAA(ledge,19.,dy);
      dark=.31*paneStrip((y-27.)/49.,.037,dy/49.);
      float spine=lineAA(abs(vPos.x+740.),.74,max(fwidth(vPos.x),.01));
      piers=max(piers,spine*.76);
    }else if(type==3 || type==6){ // One Raffles Quay and the darker NTUC Centre
      jamb=.071;slab=.051;
      metal=type==6?vec3(.18,.25,.235):vec3(.241,.538,.504);
      piers=max(.66*paneStrip(along*.5,.042,px.x*.5),edge);
      dark=.37*paneStrip((y-5.)/54.,.066,dy/54.);
      if(type==3)piers=max(piers,.85*paneStrip((x-2.2)/5.03,.056,dx/5.03));
      if(type==6){
        float terrace=lineAA(abs(y-56.),8.,dy)*lineAA(abs(x-w*.5),w*.29,dx);
        dark=max(dark,.84*terrace);
        piers=max(piers,terrace*paneStrip(along/4.,.065,px.x/4.));
      }
    }else if(type==4){ // Ocean Financial Centre's overlapping glass fins
      slab=.15;jamb=.036;brightness=.87;
      metal=vec3(.46,.56,.55);
      piers=.5*paneStrip(along/3.,.057,px.x/3.);
      screen=lineAA(ledge,9.7,dy);
      dark=.5*paneStrip((y-6.)/49.4,.04,dy/49.4);
      piers=max(piers,.69*paneStrip((y-18.)/19.76,.034,dy/19.76));
    }else if(type==5){ // OUE Bayfront, deep notches in a black glass box
      slab=.041;jamb=.021;brightness=.3;
      metal=vec3(.197,.233,.242);
      float opening=max(lineAA(abs(y-30.),8.5,dy)*lineAA(abs(x-w*.25),w*.23,dx),
        lineAA(abs(y-94.),4.6,dy)*lineAA(abs(x-w*.66),w*.32,dx));
      dark=max(.96*opening,lineAA(y,12.,dy)*.64);
      piers=opening*paneStrip((x-.83)/6.,.071,dx/6.);
      metal=mix(metal,vec3(.75,.72,.64),opening);
    }else if(type==7){ // Republic Plaza, dark chamfered shaft with bronze reveals
      slab=.051;jamb=.052;brightness=1.11;
      metal=vec3(.246,.18,.161);
      piers=lineAA(edgeDist,1.26,dx);
      dark=.58*paneStrip((y-4.)/52.,.061,dy/52.);
      cap=.92*lineAA(ledge,3.,dy);
    }else if(type==8 || type==19){ // Raffles Place stone frame, Bank of China
      metal=vec3(.44,.451,.442);slab=.32;jamb=.32;
      piers=max(lineAA(edgeDist,min(6.,w*.24),dx),.87*paneStrip(grid.y/10.,.13,px.y/10.));
      cap=lineAA(ledge,8.,dy);
      brightness=.69;
    }else if(type==9 || type==10 || type==16 || type==17){
      // Maybank's alternating blue and aluminium, the whiter ribbed
      // Singapore Land Tower and the stepped Hitachi and HSBC blocks.
      slab=type==10?.39:type==9?.34:type==17?.36:.19;
      jamb=type==9?.046:.026;
      metal=type==17?vec3(.661,.845,.812):vec3(.65,.677,.703);
      piers=type==10?.12*edge:type==16?0.:lineAA(edgeDist,type==9?1.62:.44,dx);
      cap=lineAA(ledge,type==10?18.:type==9?6.:1.56,dy);
      if(type==9)piers=max(piers,lineAA(abs(x-.54*w),.9,dx));
      if(type==16)dark=.7*paneStrip((y-12.)/31.,.083,dy/31.);
    }else if(type==11 || type==13){
      // UOB Plaza's granite corners and CapitaSpring's louvred veil.
      jamb=type==11?.24:.146;slab=type==11?.23:.045;
      metal=type==11?vec3(.6,.58,.535):vec3(.49,.48,.45);
      piers=max(.81*edge,.65*paneStrip(along/4.,.088,px.x*.25));
      if(type==13){
        // The silver fins open around the 35 m Green Oasis and again
        // at the garden on top. Integrate the gaps into the glass surface
        // so a rake of narrow fins never breaks up the outer silhouette.
        float atrium=smoothstep(77.,111.,y)*(1.-smoothstep(126.,161.,y));
        float garden=smoothstep(249.,278.,y);
        float t=clamp(x/max(w,.001),0.,1.);
        float shift=sin(t*6.283185)*(.161*atrium+.083*garden)*w;
        float branch=(x+shift)/3.31;
        float band=1.-smoothstep(.0,.29,abs(t-.5));
        float gap=max(0.,(atrium+garden)*band);
        float pitchWidth=max(.001,fwidth(branch));
        float fins=paneStrip(branch,.176,pitchWidth);
        float shadows=paneStrip(branch-.09,.24,pitchWidth);
        piers=max(edge*.5,fins*(1.-.96*gap));
        jamb=.034;slab=.069;
        dark=max(max(gap,.48*shadows),.54*lineAA(abs(y-117.5),17.5,dy));
        planted=max(lineAA(abs(y-117.5),16.1,dy),lineAA(ledge,5.,dy));
        planted*=mix(.14,.87,office.g)*(1.-piers)*(.72+.28*band);
      }
    }else if(type==12){
      planted=max(max(lineAA(abs(y-73.),5.,dy),lineAA(abs(y-134.),5.,dy)),lineAA(ledge,8.,dy));
      planted=max(planted,.65*paneStrip(grid.y/3.,.25,px.y/3.)*office.a);
      piers=.86*paneStrip((x-1.82)/3.31,.103,dx/3.31);
      metal=vec3(.6,.68,.65);
    }else if(type==14){
      jamb=.14;slab=.31;metal=vec3(.25,.27,.29);
      float stack=paneStrip((grid.x+floor(y/34.))/4.,.46,px.x/4.);
      dark=.63*stack;
      piers=max(.51*edge,.45*(1.-stack));
    }else if(type==15){
      slab=.093;jamb=.032;metal=vec3(.285,.396,.384);
      screen=.65*lineAA(ledge,11.,dy);
      float opening=max(lineAA(abs(y-91.),4.,dy),lineAA(abs(y-69.),3.,dy));
      dark=max(.82*opening,.29*paneStrip(grid.y*.33,.27,px.y*.33));
      piers=opening*paneStrip((x-.9)/5.96,.193,dx/5.96);
      metal=mix(metal,vec3(.71,.73,.68),opening);
    }else if(type==20){
      metal=vec3(.71,.585,.429);slab=.53;jamb=.019;
      cap=lineAA(ledge,5.8,dy);
      brightness=.68;
    }else if(type==21){
      metal=vec3(.052,.097,.121);slab=.09;jamb=.028;
      dark=.45*lineAA(y,19.,dy);
      brightness=.48;
    }else if(type==22){ // Capital Tower, steel shoulder and green lantern
      float top=smoothstep(231.,234.,y);
      metal=mix(vec3(.173,.204,.233),vec3(.29,.421,.377),top);
      slab=.053+.12*top;jamb=.043;
      piers=max(edge*.97,paneStrip(along*.25,.065,px.x*.25)*top);
      cap=max(lineAA(abs(y-228.),2.65,dy),lineAA(abs(y-252.),1.1,dy));
      dark=max(.63*lineAA(abs(y-234.),1.34,dy),.62*lineAA(abs(y-248.),.87,dy));
    }else if(type==23){ // Rounded balcony stack of The Stamford
      jamb=.174;slab=.317;metal=vec3(.84,.818,.744);
      piers=.92*paneStrip(along*.5,.096,px.x*.5);
      dark=.57*paneStrip(grid.y-.51,.47,px.y);
      cap=lineAA(ledge,2.33,dy);
    }else if(type==24){ // Deep horizontal sunshades, Raffles City and the Link
      float podium=1.-smoothstep(46.,58.,vEdge.w);
      jamb=.068+.054*podium;slab=.387+.139*podium;
      metal=vec3(.778,.796,.799)+vec3(.12,.141,.156)*podium;
      piers=max(edge,lineAA(edgeDist,1.22,dx));
      cap=lineAA(ledge,1.56,dy);
      dark=.36*paneStrip(grid.y-.31,.18,px.y);
    }else if(type==25){ // Staggered fingers of Suntec City
      jamb=.047;slab=.163;metal=vec3(.375,.408,.436);
      piers=max(edge,.53*paneStrip(along/6.,.093,px.x/6.));
      cap=lineAA(ledge,1.66,dy);
      dark=.68*paneStrip((y-3.)/30.,.062,dy/30.);
    }else if(type==26){ // Millenia and Centennial, silver piers in blue glass
      jamb=.043;slab=.123;metal=vec3(.388,.411,.439);
      piers=max(lineAA(edgeDist,1.36,dx)*smoothstep(9.,21.,w),
                .8*paneStrip(along*.25,.084,px.x*.25));
      dark=.45*paneStrip(y/45.,.067,dy/45.);
      cap=lineAA(ledge,2.2,dy);
    }else if(type==27){ // Setback hotel wings with recessed terraces
      jamb=.085;slab=.294;metal=vec3(.538,.581,.638);
      piers=max(.86*edge,.89*paneStrip(along*.5,.126,px.x*.5));
      dark=.3*lineAA(ledge,1.85,dy);
      cap=lineAA(ledge,.78,dy);
    }else if(type==28){ // Sea-green glazing and fine stepped fins, South Beach
      jamb=.056;slab=.078;metal=vec3(.361,.526,.565);
      piers=max(.68*edge,.81*paneStrip((x+floor(y*.041)*.32)/3.44,.114,dx/3.44));
      screen=.58*lineAA(ledge,6.6,dy);
    }else if(type==29){ // Plaster piers and recessed windows of the civic buildings
      jamb=.465;slab=.456;metal=vec3(.846,.787,.69);
      cap=lineAA(ledge,1.83,dy);
      piers=max(.94*edge,.84*paneStrip(along*.25,.146,px.x*.25));
    }else if(type==30){ // The Ritz-Carlton has pale, nearly solid end walls
      jamb=.265;slab=.39;metal=vec3(.753,.69,.554);
      float endWall=1.-smoothstep(22.,43.,w);
      float returnWindows=paneStrip((x-w*.5)/7.1,.23,dx/7.1)*
                          paneStrip(grid.y-.53,.42,px.y)*smoothstep(12.,18.,w);
      piers=max(lineAA(edgeDist,2.5,dx),endWall*(1.-.88*returnWindows));
      cap=lineAA(ledge,6.72,dy);
      dark=.36*lineAA(y,37.,dy);
    }else{
      piers=.72*edge;slab=.16;
    }

    if(type==1 || type==2 || type==4){
      float pitchFin=type==2?2.:3.4;
      float fin=paneStrip(x/pitchFin,.208/pitchFin,dx/pitchFin);
      piers=max(piers,fin*screen);
    }
    float mullion=paneStrip(grid.x,jamb,px.x);
    float transom=paneStrip(grid.y,slab,px.y);
    float frame=max(max(mullion,transom),max(piers,max(crown,cap)));
    float blinds=nearPane*smoothstep(.48-.5*unit.b-.47*px.y,.48-.5*unit.b+.47*px.y,fract(grid.y)-.5+.5*unit.b);
    float reveal=paneStrip(grid.x-jamb*.52-.025,.079,px.x);
    float underside=paneStrip(grid.y+slab*.6+.061,.133,px.y);
    float secondary=paneStrip(grid.x*2.,.052,px.x*2.);
    float shelf=paneStrip(grid.y-.316,.152,px.y);
    float veil=1.-.44*reveal-.31*underside-.22*secondary-.32*shelf;
    float insetFrame=max(paneStrip(grid.x+jamb*.43,.041,px.x),paneStrip(grid.y-.52*slab,.05,px.y));
    float sill=paneStrip(grid.y+slab*.5,.034,px.y);
    float shade=paneStrip(grid.y-.056,slab+.085,px.y);
    float occupancy=(.027+.87*unit.r)*(.41+.87*office.r);
    vec3 interior=mix(vec3(1.,.466,.214),vec3(.61,.846,1.),smoothstep(.30,.83,unit.g));
    vec3 reflected,trim;
    #ifdef SUNLIT
      float direct=pow(clamp(dot(r,normalize(vec3(-1.,.65,-.62))),0.,1.),12.);
      vec3 weatherLight=reflectedSky(r);
      vec3 sky=mix(vec3(.49,.69,.71),weatherLight,.91);
      float sheen=pow(max(0.,dot(r,normalize(vec3(.89,.27,-.48)))),24.);
      sky+=vec3(1.,.926,.777)*sheen*(.065+.33*lease.b);
      sky+=vec3(1.2,.83,.56)*direct+vec3(2.15,1.6,1.)*pow(direct,19.);
      vec3 ground=mix(vec3(.038,.065,.063),vec3(.14,.232,.264),smoothstep(.04,.94,abs(r.x)));
      sky=mix(ground,sky,smoothstep(-.315,.107,r.y+.12*high));
      vec3 neighbourGlass=mix(vec3(.026,.056,.072),vec3(.261,.338,.376),clamp(neighbour/670.,0.,1.));
      neighbourGlass*=(.54+.76*office.a+.41*opposingFloors);
      sky=mix(sky,neighbourGlass,.87*reflectedWall);
      float light=.51+.24*high+.35*sun+.24*rim;
      float temper=.26+.65*unit.a+.24*office.b+.26*office.a+.37*lease.g+.18*lease.a;
      reflected=sky*tint*brightness*light*temper*(.49+.49*rim)+vec3(.004,.007,.012);
      reflected+=vec3(.083,.103,.086)*screen*(.41+.58*unit.g);
      float fabric=mix(.021,.145,smoothstep(.14,.94,unit.g));
      float coating=(type==5||type==21)?.24:type==7?.47:1.;
      reflected+=vec3(.94,.98,.893)*fabric*blinds*(.59+.57*unit.a)*coating;
      reflected+=vec3(.12,.122,.097)*smoothstep(.71,.94,unit.r)*nearPane*coating;
      float bank=mix(.48,1.34,smoothstep(.05,.96,office.g));
      reflected*=mix(.63+.37*bank,bank,nearPane);
      reflected*=veil;
      if(type==2)reflected+=vec3(.169,.191,.164)*max(0.,lease.b-.47)*(.51+unit.g);
      if(type==4)reflected*=vec3(.72,.972,.864);
      if(type==7)reflected*=vec3(.74,1.06,1.25);
      if(type==15)reflected*=vec3(.61,1.29,1.41);
      if(type==17)reflected*=vec3(1.18,1.42,1.53);
      if(type==21||type==5)reflected*=vec3(.58,.82,1.);
      if(type==22)reflected*=mix(vec3(.78,.95,1.21),vec3(1.,1.42,1.09),smoothstep(228.,234.,y));
      reflected+=interior*.051*occupancy*coating;
      trim=metal*(.43+.22*high+.57*sun+.22*rim)*(.76+.34*lease.a+.18*unit.g);
      reflected*=1.-.5*shade;
      if(type>=23) {
        trim*=mix(.84,.928,level);
        trim+=vec3(.029,.031,.034)*smoothstep(.1,.51,metal.g);
        if(type==24&&vEdge.w<47.){
          trim*=1.17;
          reflected+=vec3(.061,.091,.106);
        }
        reflected*=type==28?vec3(.59,.845,.87):vec3(.54,.63,.68);
      }
      reflected*=mix(vec3(1.),vec3(.52,.67,.8),occlusion(vPos+n*.91)*.62);
    #else
      float bright=pow(clamp(dot(r,normalize(vec3(-1.,.071,-.62))),0.,1.),7.);
      vec3 sky=mix(vec3(.019,.036,.13),vec3(.69,.217,.147),bright*exp(-abs(r.y)*3.7));
      sky*=1.-.59*reflectedWall;
      reflected=sky*tint*(.31+.34*high+.18*rim)+vec3(.003,.008,.018);
      float ceiling=paneStrip(grid.y-.746,.172,px.y)*(.44+.56*closeUp);
      float perimeter=paneStrip(grid.x-.48,.67,px.x);
      float ceilingGlow=(.54+1.09*ceiling)*(.65+.39*perimeter);
      float zone=mix(.48,1.43,smoothstep(.22,.8,lease.a));
      reflected+=interior*occupancy*zone*ceilingGlow*(.94-.75*blinds)*(1.-.41*screen)*veil;
      reflected+=interior*vec3(.18,.23,.28)*ceiling*office.r;
      reflected+=vec3(.31,.189,.127)*screen*(.34+.72*unit.a);
      trim=metal*(.09+.12*sun+.024*high);
      trim+=crown*mix(vec3(.24,.53,.83),vec3(.92,.56,.22),step(.5,fract(vBuilding.x*4.)));
    #endif
    vec3 glass=mix(reflected*(1.-.78*dark),trim,frame);
    glass+=trim*(sill*.37+insetFrame*.36);
    glass=mix(glass,vec3(.022,.068,.039)*(.4+office.a+unit.b),planted*.85);
    return glass*(.58+.42*exposure)*(.62+.38*level);
  }
`;
