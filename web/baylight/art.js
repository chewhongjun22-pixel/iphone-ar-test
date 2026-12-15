// The card and both camera angles use the same baked set of models.
// See scripts/baylight-pieces.mjs. Keep the UI usable during image decode.
import {cards} from './game.js';
export const warm='#ff986d',cool='#67ebfa',bonus='#ffd46e';
const sheet=new Image(),icons=new Image(),tile=112,turns=12;
let loaded=false,moving=false,atlas;
export function loadPieces(){
  if(atlas)return atlas;
  sheet.src=new URL('./pieces.webp',import.meta.url);
  return atlas=sheet.decode().then(()=>moving=loaded=true,()=>false);
}
// Only the ten card faces are needed in the lobby. Keep them on the
// pieces until the full turntable is decoded, even on a slow connection.
icons.src=new URL('./hand.webp',import.meta.url);
export const artReady=icons.decode().then(()=>loaded=true,loadPieces);
const motion={0:1,1:3,2:5,6:7,8:9};
export function piece(c,id,x,y,size,angle=null,field=false,stride=0){
  let col=id,row=0;
  if(moving&&angle!==null){
    if(motion[id]){
      const offset=id===2?11:15;
      row=(stride&&(id===2||id===8)?offset+(stride>0?0:2):motion[id])+Number(field);
      col=(Math.round(angle*turns/(2*Math.PI))%turns+turns)%turns;
    }else if(!field)row=19;
  }
  const half=size*.5;
  if(loaded){
    c.drawImage(moving?sheet:icons,tile*col,tile*row,tile,tile,x-half,y-half,size,size);
    return;
  }
  const card=cards[id];
  c.save();c.translate(x,y);
  c.fillStyle='#12202b';c.strokeStyle=card.power?bonus:card.team?cool:warm;
  c.beginPath();c.arc(0,0,size*.32,0,Math.PI*2);c.fill();c.stroke();
  c.fillStyle=c.strokeStyle;c.textAlign='center';c.textBaseline='middle';
  c.font='bold '+Math.round(size*.4)+'px sans-serif';c.fillText(card.name[0],0,0);
  c.restore();
}
export function drawCard(canvas,id){
  canvas.width=144;canvas.height=116;
  const c=canvas.getContext('2d');
  const paint=()=>{
    if(canvas.dataset.piece!==String(id))return;
    c.clearRect(0,0,144,116);
    c.shadowColor='#0009';c.shadowOffsetY=5;c.shadowBlur=10;
    piece(c,id,72,60,id===1||id===0?143:127);
  };
  canvas.dataset.piece=id;paint();
  if(!loaded)artReady.then(paint);
}

// Use the same silhouettes in the team picker, even before a round starts.
export function squad(canvas,team){
  canvas.width=200;canvas.height=128;
  const c=canvas.getContext('2d');
  const draw=()=>{
    c.clearRect(0,0,200,128);
    c.shadowColor='#000a';c.shadowOffsetY=5;c.shadowBlur=8;
    if(team){
      piece(c,4,136,63,115);piece(c,3,69,69,125);
    }else{
      piece(c,2,120,61,129);piece(c,0,54,88,110);
    }
  };
  draw();if(!loaded)artReady.then(draw);
}
