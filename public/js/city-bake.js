// This worker needs neither Three.js nor a second WebGL context. The two
// stages overlap city construction and shader compilation respectively.
import {dimensions,finishPixels} from './finish-pixels.js';
import {sunPixels} from './sun-pixels.js';
import {surfacePixels,harbourPixels,streetField} from './site-fields.js';

self.onmessage=({data})=>{
  if(data.survey){
    // Trees need street clearance before the facades need their textures.
    const fields={lights:surfacePixels(data.survey),shore:harbourPixels(data.survey),
      clearance:streetField(data.survey)};
    self.postMessage({fields},Object.values(fields).map(bytes=>bytes.buffer));
    const textures={};
    for(const key of Object.keys(dimensions))textures[key]=finishPixels(key);
    self.postMessage({textures},Object.values(textures).map(bytes=>bytes.buffer));
    return;
  }
  const depth=sunPixels(data.meshes);
  self.postMessage({depth},[depth.buffer]);
};
