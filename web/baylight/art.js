// Baylight's miniature is an original fictional archipelago. The islands,
// building faces and light sculptures are drawn at the target pixel density.
export const TAU=Math.PI*2,amber='#fd742c',ice='#1d72c7';
const {cos,sin,PI}=Math;
function random(seed){
  return ()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
}
export function pen(c){
  function finish(fill,line,width=1){
    if(fill){c.fillStyle=fill;c.fill()}
    if(line){c.strokeStyle=line;c.lineWidth=width;c.stroke()}
  }
  function oval(x,y,w,h,fill,line,width,rotation=0){
    c.beginPath();c.ellipse(x,y,w,h,rotation,0,TAU);finish(fill,line,width);
  }
  function path(points,fill,line,width=1){
    c.beginPath();c.moveTo(...points[0]);
    for(let i=1;i<points.length;i++)c.lineTo(...points[i]);
    if(fill)c.closePath();
    finish(fill,line,width);
  }
  function stops(g,colors){colors.forEach((color,i)=>g.addColorStop(i/(colors.length-1),color));return g}
  const linear=(x,y,u,v,...colors)=>stops(c.createLinearGradient(x,y,u,v),colors);
  const glow=(x,y,r,...colors)=>stops(c.createRadialGradient(x,y,0,x,y,r),colors);
  function at(x,y,s,draw){
    c.save();c.translate(x,y);c.scale(s,s);draw();c.restore();
  }
  // A stepped platform with visible vertical faces and a bevel.
  function deck(x,y,w,h,z,side,roof,edge='#ffffffb0',stroke=1){
    oval(x,y+z,w,h,side);
    c.fillStyle=side;c.fillRect(x-w,y,w*2,z);
    oval(x,y,w,h,roof,edge,stroke);
  }
  return {c,oval,path,linear,glow,finish,at,deck};
}
function block(p,x,y,s,h,v){
  const {path,linear}=p;
  const w=s*.65,d=s*.38;
  path([[x-w,y],[x-w,y-h],[x,y+d-h],[x,y+d]],linear(x-w,0,x,0,'#e9f1e9','#b3d1d5'));
  path([[x,y+d],[x,y+d-h],[x+w,y-h],[x+w,y]],linear(x,0,x+w,0,'#80aebb','#67929f'));
  for(let k=3;k<h;k+=3.5){
    path([[x-w*.88,y-k],[x,y-k+d*.87],[x+w*.86,y-k]],null,'#3f778aab',.85);
  }
  path([[x-w,y-h],[x,y-h-d],[x+w,y-h],[x,y+d-h]],v?'#fff9e8':'#d9eced','#ffffffe0',.65);
  if(h>15)path([[x-w*.51,y-h],[x,y-h-d*.5],[x+w*.52,y-h],[x,y+d*.52-h]],'#81afbc');
}
function tree(p,x,y,r,n){
  const {oval}=p;
  oval(x+1,y+r*.6,r*.92,r*.48,'#174a4760');
  oval(x,y,r,r*1.1,'#246250');
  oval(x-r*.12,y-r*.35,r*.94,r,n>.48?'#419563':'#68a73b');
  oval(x-r*.35,y-r*.86,r*.56,r*.48,n>.48?'#83c673':'#b1d065');
}
function cay(p,x,y,size,seed,city=false){
  const {c,at,path,oval}=p,rnd=random(seed);
  at(x,y,size/100,()=>{
    const land=[];
    for(let k=0;k<36;k++){
      const angle=k/36*TAU;
      const radius=100+6*sin(angle*7+seed)+7*sin(angle*3)+rnd()*3;
      land.push([cos(angle)*radius,sin(angle)*radius*.55]);
    }
    for(const [k,z,color,width] of [[1.48,0,'#91faff26',1.6],[1.32,0,'#a0eddb5c',1.7],[1.18,3,'#c4f7cd77',2],[1.045,7,'#68b5b5',0],[1,6,'#8e9186',0],[1,0,'#f5ebc4',2],[.94,0,'#bad98e',1]]){
      path(land.map(([a,b])=>[a*k,b*k+z]),color,width?'#eaffff8a':null,width);
    }
    oval(0,0,73,37,null,'#fff4d0',4);
    if(city){
      path([[-65,24],[-15,25],[35,8],[72,-27]],null,'#f8faf0',8);
      path([[-65,24],[-15,25],[35,8],[72,-27]],null,'#8da7a3',4.5);
    }
    const details=[];
    for(let i=0;i<(city?68:110);i++){
      const a=rnd()*TAU,r=Math.sqrt(rnd())*.88;
      const x=cos(a)*94*r,y=sin(a)*54*r;
      if(city&&Math.abs(x)<53&&Math.abs(y)<26)continue;
      details.push({y,draw:()=>tree(p,x,y,3+rnd()*4,rnd())});
    }
    if(city)for(let k=0;k<3;k++)for(let j=0;j<4;j++){
      const x=(j-1.55)*26+(k%2)*11,y=(k-1)*19;
      const s=14+rnd()*8,h=10+rnd()*47;
      details.push({y,draw:()=>block(p,x,y,s,h,rnd()>.5)});
    }
    details.sort((a,b)=>a.y-b.y).forEach(d=>d.draw());
    c.lineCap='round';
    path([[45,38],[64,58],[94,58]],null,'#77897a',6);
    path([[45,35],[64,55],[94,55]],null,'#eecb93',5);
  });
}

export function ocean(c,w,h){
  const p=pen(c),{path,oval,linear,glow}=p;
  const s=Math.min(w,h*1.54),rnd=random(527);
  c.fillStyle=linear(.1*w,0,w*.78,h,'#99ded6','#62c3c8','#549fb9','#438eac');c.fillRect(0,0,w,h);
  for(let i=0;i<18;i++){
    const x=w*rnd(),y=h*rnd(),r=s*(.09+rnd()*.25);
    oval(x,y,r,r,glow(x,y,r,i%2?'#f2ffe64a':'#06659031','#8feae900'));
  }
  // Depth contours, wind streaks and a survey grid live on the static layer.
  for(let i=0;i<26;i++){
    const row=[];
    for(let j=-1;j<=110;j++){
      const x=j*w/100,y=h*(.04*i+.026*sin(j*.17+i*.23)+.052*sin(j*.08+i*.16));
      row.push([x,y]);
    }
    path(row,null,'#def7ed27',1);
  }
  const gap=Math.max(42,s/12);
  for(let x=0;x<w+gap;x+=gap)path([[x,0],[x,h]],null,'#1166811e',.9);
  for(let y=0;y<h;y+=gap)path([[0,y],[w,y]],null,'#1166811e',.9);
  for(let x=gap;x<w;x+=gap)for(let y=gap;y<h;y+=gap){
    path([[x-2,y],[x+2,y]],null,'#e6ffff60',.85);
    path([[x,y-2],[x,y+2]],null,'#e6ffff60',.85);
  }
  for(let i=0;i<w*h/98;i++){
    const x=w*rnd(),y=h*rnd(),k=1+rnd()*5;
    path([[x,y],[x+k,y+k*.1],[x+1.6*k,y]],null,i%3?'#e4ffff38':'#0a658929',rnd()+.33);
  }
  // The city at the edges is decorative. No street, location or building
  // in this diagram represents a real address.
  for(const [x,y,r,m] of [[.03,.01,.15,1],[.32,-.015,.108,1],[.65,-.06,.155,0],[.98,.035,.157,1],
    [-.017,.35,.096,0],[1.022,.47,.104,0],[-.028,.70,.112,1],[.358,.688,.052,0],
    [.671,.575,.042,0],[1.012,.841,.132,1],[.075,1.033,.142,0],[.63,1.064,.17,1]]){
    cay(p,w*x,h*y,s*r,Math.round((x+y)*5261),!!m);
  }
  // Small sailing boats, in perspective.
  for(const [x,y,k] of [[.083,.55,1],[.356,.34,.68],[.881,.65,1],[.296,.89,.82],[.621,.905,.61],[.952,.207,.68]]){
    p.at(w*x,h*y,Math.max(.56,s/790)*k,()=>{
      oval(2,3,12,4,'#17547566');
      path([[-9,-1],[11,-2],[5,3],[-4,3]],'#edf7dc','#617b86',.7);
      path([[0,-17],[-7,-3],[0,-3]],'#fff4d2');
      path([[1,-16],[2,-3],[10,-4]],'#ffffff');
      path([[0,-17],[1,-1]],null,'#5e7182',.8);
    });
  }
}

function terrace(p){
  const {c,deck,linear,path,oval}=p;
  oval(13,16,99,52,'#12496f66');
  oval(0,11,105,56,'#a9fff342','#e9ffffad',1.6);
  deck(0,0,94,48,11,linear(-95,0,95,0,'#5a91a2','#98b6bd','#537f92','#36556e'),'#ebf3ed','#eaffff',2);
  deck(0,-2,90,45,2,'#98adb0','#bdd6cb','#669da1',1.2);
  for(let i=0;i<24;i++){
    const a=TAU*i/24;
    path([[cos(a)*69,sin(a)*34-3],[cos(a)*89,sin(a)*44-3]],null,'#f4f6db',2);
    if(i<12)path([[cos(a)*94,sin(a)*48+1],[cos(a)*94,sin(a)*48+9]],null,i%2?'#84f2f5':'#527389',2.5);
  }
  deck(0,-4,71,36,4,'#628391','#e9eee3','#fff',2);
  for(const a of [0,.22,.47,2.59,2.86,3.13,3.33,5.92]){
    const x=79*cos(a),y=39*sin(a)-3;
    tree(p,x,y-4,6,cos(5*a));tree(p,x+5,y-2,4,.8);
  }
  c.lineJoin='round';
}

function pearl(p,lit){
  const {c,oval,deck,linear,path,glow}=p;
  deck(0,-12,57,28,9,'#486479','#516f83','#fff',2);
  deck(0,-18,53,25,6,lit?'#ffae3a':'#2bbbe7','#c7e1e5','#fff',2);
  const hue=lit?['#fff7bc','#ffb434','#c25123','#833541']:['#defbff','#54d2ef','#2162a3','#1c446c'];
  oval(0,-47,46,46,glow(-15,-69,77,...hue),'#efffff',2);
  c.save();c.clip();
  for(let i=-2;i<3;i++){
    oval(0,-47,Math.abs(i)*19+6,47,null,'#eaffff9e',1.2,.29);
    oval(0,-50+i*18,52,28,null,'#dafaff8a',1.1);
  }
  c.restore();
  for(const [k,color] of [[6,'#527082'],[3,'#fff'],[1,lit?'#ffc764':'#93e7ff']]){
    c.beginPath();c.ellipse(0,-41,58,23,-.31,-.48,PI+.49);c.strokeStyle=color;c.lineWidth=k;c.stroke();
  }
  path([[-39,-63],[-22,-84],[-1,-88],[-27,-76]],'#ffffffad');
  oval(-26,-74,9,4,'#fff7dfad',null,0,-.55);
}

function bloom(p,lit){
  const {c,deck,oval,linear,finish,glow}=p;
  deck(0,-13,46,22,11,'#556979','#598194','#fff',2);
  const primary=lit?'#ff962c':'#35c8f4';
  function petal(k){
    const a=k/12*TAU,x=cos(a)*68,tip=-75+sin(a)*29;
    const q=linear(-23,-10,x+12,tip,'#386984',lit?'#f2ba73':'#95ccdc','#fffdf0','#fff');
    c.beginPath();c.moveTo(-18,-12);
    c.bezierCurveTo(-23+x*.67,-25,x-19,tip+8,x,tip);
    c.bezierCurveTo(x+11,tip+6,x*.46+24,-38,12,-12);
    c.quadraticCurveTo(0,-5,-18,-12);finish(q,'#507d91',1.2);
    c.beginPath();c.moveTo(-4,-11);c.quadraticCurveTo(x*.91,-37,x,tip);
    finish(null,primary,3);
    c.beginPath();c.moveTo(-4,-11);c.quadraticCurveTo(x*.80,-37,x,tip);
    finish(null,'#fff',1.5);
  }
  for(const k of [9,8,10,7,11,6,0])petal(k);
  oval(0,-65,30,26,glow(-5,-72,32,'#ffffd7',primary,lit?'#8d3918':'#1259a2'),'#fff',2);
  for(const k of [1,5,2,4,3])petal(k);
}

function crown(p,lit){
  const {path,deck,oval,linear}=p;
  deck(0,-11,56,27,7,'#587a8b','#deedf1','#ffffff',2);
  const blue=lit?'#da6524':'#25659e',lime=lit?'#ffd04c':'#43d3ff';
  for(const [x,y,h,w] of [[-35,-15,64,18],[32,-15,74,19],[-4,-4,103,23]]){
    path([[x-w,y-5],[x-w*.77,y-h+8],[x+2,y-h-7],[x+3,y+3]],linear(x-w,0,x,0,'#c8ecfd',blue));
    path([[x+3,y+3],[x+2,y-h-7],[x+w,y-h+8],[x+w,y-6]],linear(x,0,x+w,0,'#1b3553',blue));
    for(let j=1;j<6;j++){
      const k=y-h*j/6;
      path([[x-w*(1-j*.04),k-5],[x+2,k+3],[x+w,k-6]],null,'#c7e6ffee',1.2);
    }
    path([[x-w,y-5],[x-w*.77,y-h+8],[x+2,y-h-9],[x+w,y-h+8],[x+w,y-6]],null,'#fcffff',4);
    path([[x+2,y-h-9],[x+3,y+5]],null,lime,2.8);
    path([[x-10,y-h+3],[x+2,y-h-9],[x+11,y-h+2],[x+1,y-h+9]],'#e9ffff');
    path([[x+2,y-h-9],[x+2,y-h-18]],null,'#30455a',1.7);
    oval(x+2,y-h-18,3.2,3.2,lime,'#fff',1.1);
  }
}
export function island(p,x,y,r,i,flipped){
  p.at(x,y,r/100,()=>{
    terrace(p);
    const {oval,glow}=p;
    oval(0,-22,59,59,glow(0,-22,59,flipped?'#ff7c29cc':'#0961f6bb','#ffffff00'));
    [pearl,bloom,crown][i](p,flipped);
    const color=flipped?'#ff7e2e':'#27d6ff';
    oval(0,29,13,6,'#133955','#e6ffff',1.4);
    oval(0,29,8,3,color);
  });
}
export function dock(p,x,y,r){
  const {oval,linear,deck,path,c}=p;
  p.at(x,y,r/100,()=>{
    oval(9,17,78,38,'#0c426359');
    deck(0,0,77,37,10,linear(-76,0,77,0,'#b6d4dc','#43627a','#183751','#90b2be'),'#f3fff7','#eaffff',2);
    deck(0,-2,68,32,4,'#687891','#203956','#475f75',1.5);
    oval(0,-2,58,26,null,'#fea156',3.5);
    for(let i=0;i<18;i++){
      const a=i/18*TAU;
      path([[cos(a)*52,sin(a)*23-2],[cos(a)*41,sin(a)*18-2]],null,i%3?'#8facb9':'#ffab57',2);
    }
    path([[-22,5],[0,-16],[22,5],[0,-2]],'#ff9946');
    path([[-16,12],[0,2],[16,12],[0,8]],'#ffdb8d');
    c.lineCap='round';
    for(const k of [-1,1]){
      path([[k*66,8],[k*64,-16],[k*51,-24]],null,'#21354d',8);
      path([[k*66,3],[k*64,-16],[k*51,-24]],null,'#ffc077',3.6);
    }
  });
}
export function pad(p,x,y,r,key,tower,tick=0){
  const {c,path,deck,oval,linear,glow}=p;
  p.at(x,y,r/30,()=>{
    oval(2,6,29,16,'#1045664d');
    deck(0,0,27,14,5,'#315070','#d9f3f2','#fff',1);
    oval(0,0,22,11,tower?'#125494':'#779fae','#a2fcfb',1.1);
    if(!tower){
      path([[-7,0],[7,0]],null,'#e5f7fc',2);
      path([[0,-4],[0,4]],null,'#e5f7fc',2);
      return;
    }
    deck(0,-11,16,8,11,linear(-16,0,16,0,'#fff','#3a739e','#123864'),'#cafaff');
    const form=key==='pulse',blue=tower.level===2?'#57f7ff':'#a1faff';
    if(form){
      deck(0,-23,19,10,10,'#32628c','#174077','#fbffff',1.6);
      oval(0,-30,10,10,glow(-3,-34,12,'white',blue,'#258bfe'),'#fff',1.5);
      oval(0,-28,17,6,null,blue,2);
    }else{
      path([[0,-47],[-17,-27],[0,-14],[17,-27]],'#17489f','#fff',2);
      path([[0,-47],[-17,-27],[0,-25]],'#c6ffff');
      path([[0,-47],[0,-25],[17,-27]],'#48bbff');
      path([[0,-14],[-17,-27],[0,-25]],'#4fdbff');
    }
    if(tower.level===2)oval(0,-13,19,9,null,'#8fffff',2.7);
    c.beginPath();c.ellipse(0,1,27,15,0,-PI/2,TAU*((tower.until-tick)/(form?80:110))-PI/2);
    c.strokeStyle='#34ffff';c.lineWidth=3.5;c.stroke();
  });
}

// Same silhouettes on the moving pieces and the six action buttons.
export function drone(p,x,y,r,card,angle,t,life=1){
  const {c,path,oval,linear,glow}=p;
  p.at(x,y,r/20,()=>{
    c.rotate(angle);
    const atlas=card===2,swarm=card===1;
    if(!swarm)for(const u of [-1,1])for(const v of [-1,1]){
      const dx=u*14,dy=v*11;
      path([[0,0],[dx,dy]],null,'#12324b',5);
      oval(dx,dy,7,4.8,'#fff5de99','#422f31',1.6);
      oval(dx,dy,5.8,3.8,null,'#ff932d',1.7);
      oval(dx,dy,5,1.3,'#fff9ed',null,0,Math.sin(t*7+dx)*.45);
      oval(dx,dy,2.2,2,'#272942');
    }
    const pts=atlas?[[-12,-8],[-6,-16],[6,-16],[12,-8],[12,9],[5,14],[-5,14],[-12,9]]:
      swarm?[[0,-17],[18,9],[8,9],[0,18],[-8,9],[-18,9]]:[[0,-17],[11,3],[7,13],[-7,13],[-11,3]];
    path(pts,linear(-11,-14,10,12,'#fff9e3','#ffaf3f','#f35918'),'#162a3e',2.3);
    if(atlas)path([[-10,-6],[-9,-1],[9,-1],[10,-6]],'#1b3753');
    else path([[0,-10],[-6,4],[0,1],[6,4]],'#273248');
    oval(0,7,6,3,'#4d352b');oval(0,7,4.4,1.5,'#fff493');
    if(life<1){
      c.fillStyle='#15324c';c.fillRect(-14,19,28,4);
      c.fillStyle='#ffe07b';c.fillRect(-14,19,28*life,4);
    }
    oval(0,24,5,12,glow(0,19,15,'#ffefd6cf','#ff761100'));
  });
}
