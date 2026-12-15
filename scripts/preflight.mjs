// Read-only, no npm install. Run from any directory before handing off to Xcode.
// This checks the generated project layout, not Swift type checking or signing.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, relative, isAbsolute, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32 } from 'node:zlib';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('../', import.meta.url));
const ios = 'ios/Skyport/', project = 'ios/Skyport.xcodeproj/';
const bytes = name => readFileSync(resolve(root, name));
const read = name => bytes(name).toString('utf8');
const json = name => JSON.parse(read(name));
const entries = dir => readdirSync(resolve(root, dir), {withFileTypes:true});
const sources = entries(ios).filter(e => e.isFile() && !e.name.startsWith('.')).map(e => e.name);
let errors = 0;
function check(label, test) {
  try { console.log('OK   '+label+'   '+(test() || '')); }
  catch (e) { ++errors; console.error('FAIL '+label+'   '+e.message); }
}

function verifyProject() {
  const pbx = read(project+'project.pbxproj').replace(/\r/g,'');
  const scheme = read(project+'xcshareddata/xcschemes/Skyport.xcscheme');
  assert(!/(?:\b[A-Z]:[\\/]|\/(?:Users|home|private|Volumes)\/|file:\/\/|<absolute>)/i.test(pbx+'\n'+scheme),
    'Machine-specific path in project or scheme');
  // Validate PBXBuildFile membership, not just filename strings in the project.
  const objects = new Map([...pbx.matchAll(/^\t\t([A-F0-9]{24}) = \{\n([\s\S]*?)^\t\t\};/gm)]
    .map(([,id,value]) => [id,value]));
  const first = isa => {
    const obj = [...objects].find(([,text]) => text.includes('isa = '+isa+';'));
    assert(obj, 'Missing '+isa+' in generated project');
    return obj;
  };
  function list(text, key) {
    const ids = text?.match(new RegExp(key+' = \\(([^)]*)\\)'))?.[1];
    assert(ids, 'Missing '+key+' in project');
    return ids.split(',').map(s => s.trim());
  }
  const [target, spec] = first('PBXNativeTarget');
  assert(scheme.includes('BlueprintIdentifier="'+target+'"') && scheme.includes('Skyport.app'), 'Mismatched scheme');
  const phases = list(spec,'buildPhases');
  function phase(name) {
    const [id, text] = first('PBX'+name+'BuildPhase');
    assert(phases.includes(id),'Target missing '+name);
    return list(text,'files').map(buildId => {
      const ref = objects.get(buildId)?.match(/fileRef = ([A-F0-9]{24});/)?.[1];
      const path = objects.get(ref)?.match(/path = ("(?:\\.|[^"])*"|[^;]+);/)?.[1];
      assert(path,'Invalid build reference '+buildId);
      return path.startsWith('"') ? JSON.parse(path) : path;
    });
  }
  const actual = [...phase('Sources'),...phase('Resources')];
  const needed = [...sources.filter(f => /\.(?:bin|png|swift|xcprivacy)$/.test(f)), 'Assets.xcassets','Circuit.json','marina.json','missions.json'];
  const changed = [...needed.filter(f => !actual.includes(f)), ...actual.filter(f => !needed.includes(f))];
  assert(!changed.length, 'Target differs from disk ('+changed.join(', ')+'). Refresh with node scripts/xcode.mjs');
  assert(new Set(actual).size===actual.length,'Duplicate resource in target');
  assert(phase('Sources').every(p=>p.endsWith('.swift')) && !phase('Resources').some(p=>p.endsWith('.swift')), 'Wrong build phase');
  assert(pbx.includes('path = "../public/data";') && pbx.includes('INFOPLIST_FILE = "Skyport/Info.plist";'), 'Check map or Info.plist path');
  const swift = sources.filter(f=>f.endsWith('.swift'));
  assert.equal(swift.filter(f => /(?:^|\n)\s*@main\b/.test(read(ios+f))).length, 1, 'Expected one Swift @main entry point');
  return swift.length+' Swift files, '+phase('Resources').length+' resources';
}

function verifyPNG(path, icon = false) {
  const data = bytes(path);
  assert(data.subarray(0,8).toString('hex')==='89504e470d0a1a0a', 'Invalid PNG '+path);
  let offset = 8, end = false;
  while(offset < data.length) {
    const len = data.readUInt32BE(offset), tag = data.toString('ascii',offset+4,offset+8);
    const check = offset+len+8;
    assert(check+4 <= data.length && !end, 'PNG chunk length mismatch '+path);
    assert(data.readUInt32BE(check)===crc32(data.subarray(offset+4,check)), 'Corrupt '+tag+' in '+path);
    if(tag==='IEND') end = true;
    offset = check+4;
  }
  assert(end && data.readUInt32BE(16)>0 && data.readUInt32BE(20)>0, 'Empty PNG '+path);
  if(icon) assert(data.readUInt32BE(16)===1024 && data.readUInt32BE(20)===1024 && data[25]===2, 'Expected 1024 px RGB app icon');
}
function verifyAssets() {
  const plist = read(ios+'Info.plist');
  for(const key of ['NSCameraUsageDescription','NSLocalNetworkUsageDescription','CFBundleIdentifier']) {
    assert(new RegExp('<key>'+key+'</key>\\s*<string>[^<]+</string>').test(plist), 'Info.plist missing '+key);
  }
  const cat = ios+'Assets.xcassets/';
  assert(json(cat+'Contents.json').info.version===1,'Bad asset catalog');
  const icon = json(cat+'AppIcon.appiconset/Contents.json').images.find(x=>x.size==='1024x1024' && x.platform==='ios');
  assert(icon?.filename, 'Missing iOS icon');
  verifyPNG(cat+'AppIcon.appiconset/'+icon.filename,true);
  assert(json(cat+'LaunchBackground.colorset/Contents.json').colors.length,'Missing launch color');
  for(const name of ['WindowLights.png','Boulevard.png','Tide.png']) assert(sources.includes(name),'Missing '+name);
  for(const name of sources.filter(f=>f.endsWith('.png'))) verifyPNG(ios+name);
}

// Match ModelPacket in Models.swift. Check every index and component before
// sending a native bundle with an unintentionally stale or truncated bake.
function verifyModel(name) {
  const data = bytes(ios+name+'.bin'), city = name==='Marina';
  let pos=0, triangles=0, minX=Infinity, maxX=-Infinity, minZ=Infinity, maxZ=-Infinity;
  const word = () => { const w=data.readUInt32LE(pos); pos+=4; return w; };
  const real = () => { const x=data.readFloatLE(pos); pos+=4; if(!Number.isFinite(x)) throw Error('Non-finite float at byte '+(pos-4)); return x; };
  assert(word()===0x32425053,'Expected an SPB2 packet');
  const batchCount=word();
  assert(batchCount===(city?4:6),'Missing model batches for '+name);
  const hubs = word();
  assert(hubs===(city?0:4),'Unexpected rotor count');
  for(let i=0;i<hubs;i++) {
    const x=real();real();const z=real();
    assert(Math.abs(x)>7 && Math.abs(z)>5,'Unexpected motor offset');
  }
  const strides = city?{1:7,2:9,3:5,4:5}:{16:10,17:6,18:10,19:6,20:10,21:6};
  let fleetTriangles=0;
  for(let i=0;i<batchCount;i++){
    const id=word(), stride=word(), count=word(), indices=word();
    assert(strides[id]===stride && count && indices && indices%3===0, 'Bad batch '+id);
    delete strides[id];
    assert(pos+4*(count*stride+indices)<=data.length, 'Truncated buffer in batch '+id);
    for(let j=0;j<count;j++){
      const x=real(),y=real(),z=real();
      if(city && (Math.abs(x)>1800 || Math.abs(z)>1660 || y< -64 || y>355))
        throw Error('Vertex outside the tabletop in batch '+id+' at '+[x,y,z].join(', '));
      minX=Math.min(x,minX);maxX=Math.max(x,maxX);minZ=Math.min(z,minZ);maxZ=Math.max(z,maxZ);
      for(let k=3;k<stride;k++)real();
    }
    for(let j=0;j<indices;j++)if(word()>=count)throw Error('Out-of-range vertex index in batch '+id);
    triangles+=indices/3;
    if(id===20||id===21)fleetTriangles+=indices/3;
  }
  assert(pos===data.length, 'Unexpected bytes after geometry');
  if(!city)assert(fleetTriangles>0 && fleetTriangles<=2000,'Remote pilot shell exceeds mobile budget');
  assert(city ? triangles>100000 && minX< -1500 && maxX>1500 && minZ< -1300 && maxZ>1300 : triangles>5000, 'Incomplete model');
  return data.length+' bytes, '+triangles+' unique triangles';
}

function verifyMap() {
  const city=json('public/data/marina.json'), routes=json('public/data/missions.json');
  assert(city.buildings.length>1000 && city.meta.bounds.length===4, 'Missing map coverage');
  for(const {h,p} of city.buildings)
    assert(Number.isFinite(h) && p.length>=6 && p.length%2===0 && p.every(Number.isFinite), 'Invalid building');
  assert(routes.explore.length && routes.delivery.length && routes.delivery.length%2===0, 'Missing routes or incomplete parcel pair');
  const markers = [...routes.explore,...routes.delivery];
  for(const p of markers) {
    assert(p.name && [p.x,p.y,p.z,p.hold,p.radius].every(Number.isFinite) && Number.isInteger(p.points) &&
       Math.abs(p.x)<=1520 && Math.abs(p.z)<=1350 && p.y>=10 && p.y<=380 && p.hold>0 && p.radius>0, 'Invalid checkpoint '+p.name);
  }
  return city.buildings.length+' footprints, '+markers.length+' checkpoints';
}

function verifyWeb() {
  const web=resolve(root,'public'), seen=new Set();
  function visit(name, base, imports={}) {
    if(/^(https?:|data:|#)/.test(name)) return;
    let url=new URL(imports[name]??name,base);
    if(url.pathname==='/fly')url.pathname='/fly.html';
    if(url.pathname==='/')url.pathname='/index.html';
    const path=decodeURIComponent(url.pathname).slice(1);
    if(seen.has(path))return;
    const local=resolve(web,path), rel=relative(web,local);
    assert(!isAbsolute(rel) && !rel.startsWith('..'+sep) && statSync(local).isFile(), 'Invalid static path '+path);
    seen.add(path);
    if(!/\.(?:js|html|css)$/.test(path))return;
    const text=read(local);
    const map=text.match(/<script type="importmap">([\s\S]*?)<\/script>/)?.[1];
    if(map) imports=JSON.parse(map).imports;
    const re=path.endsWith('.html') ? /(?:src|href)=["']([^"']+)["']/g
      : path.endsWith('.css') ? /url\(["']?([^"')]+)["']?\)/g
      : /(?:\bfrom\s*|\bfetch\(\s*|\bimport\s*\(?\s*)['"]([^'"]+)['"]/g;
    for(const [,link] of text.matchAll(re))visit(link,url,imports);
  }
  for(const page of ['/index.html','/fly.html'])visit(page,'https://skyport.invalid/');
  return seen.size+' static files';
}

check('Xcode project and scheme',verifyProject);
check('App metadata and textures',verifyAssets);
check('City mesh',()=>verifyModel('Marina'));
check('Drone mesh',()=>verifyModel('DL01'));
check('Shared mission geometry',verifyMap);
check('Browser references',verifyWeb);
if(errors)process.exitCode=1;
else console.log('Static handoff checks passed. Build in Xcode and test AR and multiplayer on devices.');
