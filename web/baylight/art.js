// One line-weight and silhouette for a point on the table and its action.
export const warm='#ff986d',cool='#67ebfa';
const outlines=[
  'M0 -15 11 12 0 6 -11 12Z M0 6V-3',
  'M0 -17 5 -4 0 -6 -5 -4Z M-9 -6 -4 7 -9 5 -14 7Z M9 -6 14 7 9 5 4 7Z M0 4 5 17 0 15 -5 17Z',
  'M0 -17 15 -2 11 13 0 7 -11 13 -15 -2Z M-13 3 0 -8 13 3 M0 -8V7',
  'M-14 12H14 M-5 12 0 -4 5 12 M-6 0Q-11 -4 -6 -9 M6 0Q11 -4 6 -9 M-10 4Q-19 -4 -10 -13 M10 4Q19 -4 10 -13',
  'M0 -16 14 -7V7L0 16 -14 7V-7Z M-14 -7 0 2 14 -7 M0 2V16 M0 -16V-7L-7 -3M0 -7 7 -3',
  'M0 -15 13 -10 Q13 10 0 16 Q-13 10 -13 -10 Z M-6 0 -1 5 7 -5'
].map(d=>new Path2D(d));

export function glyph(ctx,id,x,y,r,angle=0){
  ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.scale(r/16,r/16);
  ctx.lineCap=ctx.lineJoin='round';
  ctx.fillStyle=id<3?'#682b1c':'#0a3e48';ctx.fill(outlines[id]);
  ctx.strokeStyle=id<3?warm:cool;ctx.lineWidth=Math.max(2.15,24/r);
  ctx.stroke(outlines[id]);ctx.restore();
}
export function drawCard(canvas,id){
  canvas.width=152;canvas.height=108;
  glyph(canvas.getContext('2d'),id,76,54,38);
}
