// Run independently of Three.js so the selected map can start downloading
// while the module graph loads. Do not request both maps on a phone.
import {stored} from '../js/session.js';
import {isMap,defaultMap} from './maps.js';
import {primeTerrain} from './reach.js';

const params=new URLSearchParams(location.search);
const preference=params.get('map')||(!params.get('room')&&stored.get('baylight.map'));
export const initialMap=isMap(preference)?preference:defaultMap;
primeTerrain(initialMap);
