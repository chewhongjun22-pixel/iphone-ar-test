// The room only needs the stable map identifier. Meshes and camera data
// stay on the device and the rules/replay are independent of the scenery.
export const maps={
  reach:{name:'Kestrel Reach',region:'Island',action:'Drag to turn · Tap the land to step in'},
  marina:{name:'Marina Bay',region:'Singapore',action:'Drag to turn · Tap the bay to glide over the water'}
};
export const isMap=id=>typeof id==='string'&&Object.hasOwn(maps,id);
export const defaultMap='reach';
