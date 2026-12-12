import * as T from 'three';

// Soft contact shadow for the player's aircraft. The existing collision
// heightfield supplies the receiving surface, including suspended decks.
export function groundEffect(scene,city) {
  const floor={},wash=city.wash;
  const shadow=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{spread:{value:0},alpha:{value:0}},
    vertexShader:`
      varying vec2 point;
      void main(){
        point=position.xy;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 point;
      uniform float spread,alpha;
      void main(){
        vec2 v=point*vec2(1.08,1.);
        vec2 q=abs(v)-vec2(.328,.293);
        float rotor=exp(-dot(q,q)*mix(31.,8.,spread));
        float body=exp(-dot(v,v*vec2(1.9,.83))*mix(8.,4.,spread));
        float amount=(.49*rotor+.71*body)*(1.-smoothstep(.58,.97,length(point)));
        gl_FragColor=vec4(.004,.008,.023,alpha*amount);
        #include <colorspace_fragment>
      }`
  }));
  shadow.visible=false;shadow.renderOrder=1;
  shadow.name='Ground contact';scene.add(shadow);
  const uniforms=shadow.material.uniforms;
  function update(game,table,reduced) {
    wash.set(0,0,0,0);shadow.visible=false;
    if(!game||table)return;
    const p=game.p;
    const ground=city.field.around(p.x,p.z,p.y,floor).floor;
    const height=Math.max(0,p.y-ground);
    if(height>66)return;
    const haze=T.MathUtils.smoothstep(height,4,66);
    const drift=Math.min(1,game.speed/65);
    shadow.visible=true;
    shadow.rotation.set(-Math.PI/2,game.yaw,0,'YXZ');
    shadow.position.set(p.x+height*.093,ground+(ground>.1?.28:.79),p.z+height*.06);
    shadow.scale.setScalar(10.5+height*.159);
    uniforms.spread.value=haze;
    uniforms.alpha.value=.51*(1-haze);
    if(!reduced&&ground<.45&&p.y<38){
      wash.set(p.x-game.v.x*.065,p.z-game.v.z*.065,7.3+p.y*.23,
        (1-T.MathUtils.smoothstep(p.y,9,38))*(1-drift*.46));
    }
  }
  function dispose(){
    wash.set(0,0,0,0);
    scene.remove(shadow);shadow.geometry.dispose();shadow.material.dispose();
  }
  return {update,dispose};
}
