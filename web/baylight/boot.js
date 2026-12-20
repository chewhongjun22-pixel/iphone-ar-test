// Run independently of Three.js so the selected map can start downloading
// while the module graph loads. Do not request both maps on a phone.
import {stored} from '../js/session.js';
import {maps,isMap,defaultMap} from './maps.js';
import {primeTerrain} from './reach.js';

const params=new URLSearchParams(location.search);
const preference=params.get('map')||(!params.get('room')&&stored.get('baylight.map'));
// Keep legacy room links without a map on Kestrel. New visitors see the
// Singapore scenario first, and an explicit selection always wins.
export const initialMap=isMap(preference)?preference:params.get('room')?defaultMap:'marina';
// Resolve the title before the heavier 3D module graph is ready.
document.getElementById('mapName').textContent=maps[initialMap].name;
document.getElementById('mapRegion').textContent=initialMap==='marina'?'Last Light':maps[initialMap].region;
primeTerrain(initialMap);
// Begin the selected map's small modules alongside its terrain. Keep the
// district fallback and the large table binary on the normal load path.
if(initialMap==='marina'){
  import('./marina.js').catch(()=>{});
  if(typeof WebGL2RenderingContext==='function'&&typeof DecompressionStream==='function')
    import('./miniature.js').catch(()=>{});
}
