// Import user models (STL / OBJ / GLB / GLTF / PLY) and export the city
// (USDZ for AR Quick Look, GLB, STL).

import * as THREE from 'three';

const ext = (name) => name.split('.').pop().toLowerCase();

export const importModel = async (file) => {
  const kind = ext(file.name);
  const buf = await file.arrayBuffer();
  let object;
  if (kind === 'stl') {
    const { STLLoader } = await import('three/addons/loaders/STLLoader.js');
    const geo = new STLLoader().parse(buf);
    geo.computeVertexNormals();
    const color = geo.hasColors ? undefined : 0xd9dee6;
    object = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, vertexColors: !!geo.hasColors, roughness: 0.6, metalness: 0.1 }));
    // STL files are usually Z-up
    object.rotation.x = -Math.PI / 2;
    object = wrap(object);
  } else if (kind === 'obj') {
    const { OBJLoader } = await import('three/addons/loaders/OBJLoader.js');
    object = new OBJLoader().parse(new TextDecoder().decode(buf));
    object.traverse((o) => {
      if (o.isMesh && (!o.material || o.material.type === 'MeshPhongMaterial')) {
        o.material = new THREE.MeshStandardMaterial({ color: 0xd9dee6, roughness: 0.6 });
      }
    });
  } else if (kind === 'ply') {
    const { PLYLoader } = await import('three/addons/loaders/PLYLoader.js');
    const geo = new PLYLoader().parse(buf);
    geo.computeVertexNormals();
    object = wrap(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xd9dee6, vertexColors: !!geo.attributes.color })));
  } else if (kind === 'glb' || kind === 'gltf') {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const gltf = await new GLTFLoader().parseAsync(kind === 'glb' ? buf : new TextDecoder().decode(buf), '');
    object = gltf.scene;
    object.userData.animations = gltf.animations;
  } else {
    throw new Error(`Unsupported file type .${kind}`);
  }
  object.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return normalise(object, file.name);
};

const wrap = (mesh) => {
  const g = new THREE.Group();
  g.add(mesh);
  return g;
};

// Scale to a sensible footprint on the 3 km model and sit it on the ground.
const normalise = (object, name) => {
  const box = new THREE.Box3().setFromObject(object);
  const size = box.getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z) || 1;
  const target = 120; // metres on the map
  const s = target / maxDim;
  const holder = new THREE.Group();
  holder.name = name;
  const center = box.getCenter(new THREE.Vector3());
  object.position.sub(new THREE.Vector3(center.x, box.min.y, center.z));
  holder.add(object);
  holder.scale.setScalar(s);
  holder.userData = { importName: name, baseScale: s };
  return holder;
};

// ---------- exports ----------

const download = (blob, name) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
};

// USDZExporter only handles single-material MeshStandardMaterial meshes, so
// build a simplified, uniformly scaled copy of the city for Quick Look.
export const buildExportScene = (city, landmarks, extras = []) => {
  const root = new THREE.Group();
  const model = new THREE.Group();
  root.add(model);
  const S = 1 / 2500; // 3.1 km -> ~1.25 m, pinch to resize in Quick Look
  model.scale.setScalar(S);
  model.position.set(-city.bounds.cx * S, 0, -city.bounds.cz * S);

  const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...extra });
  const b = city.layers.buildings.geometry;
  const [walls, roofs] = b.groups;
  const sub = (g) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', b.attributes.position);
    geo.setAttribute('normal', b.attributes.normal);
    geo.setIndex(new THREE.BufferAttribute(b.index.array.slice(g.start, g.start + g.count), 1));
    return geo;
  };
  model.add(new THREE.Mesh(sub(walls), mat(0xe9e4da)));
  model.add(new THREE.Mesh(sub(roofs), mat(0xcfc8bb)));
  const flat = (mesh, color, extra) => {
    const m = new THREE.Mesh(mesh.geometry, mat(color, extra));
    m.position.copy(mesh.position);
    model.add(m);
  };
  flat(city.layers.water, 0x3f8fc4, { roughness: 0.3 });
  flat(city.layers.sea, 0x3f8fc4, { roughness: 0.3 });
  flat(city.layers.parks, 0x8fbf7a);
  flat(city.layers.roads, 0xb4ada0);
  const slab = city.group.getObjectByName('ground');
  const slabMesh = new THREE.Mesh(slab.geometry, mat(0xdcd5c5));
  slabMesh.position.copy(slab.position);
  model.add(slabMesh);

  // landmarks and imported models: copy standard-material meshes in world space
  const addTree = (obj) => {
    obj.updateWorldMatrix(true, true);
    const inv = new THREE.Matrix4().copy(city.group.matrixWorld).invert();
    obj.traverseVisible((o) => {
      if (!o.isMesh || o.isInstancedMesh) return;
      const m0 = Array.isArray(o.material) ? o.material[0] : o.material;
      if (!m0 || !m0.isMeshStandardMaterial) return;
      const m = new THREE.Mesh(o.geometry, m0.transparent ? mat(m0.color.getHex(), { transparent: true, opacity: m0.opacity }) : mat(m0.color.getHex()));
      m.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
      model.add(m);
    });
  };
  addTree(landmarks.group);
  for (const s of city.group.children) if (s.name && /Esplanade|Dome|Forest/.test(s.name)) addTree(s);
  for (const e of extras) addTree(e);
  return root;
};

export const exportUSDZ = async (city, landmarks, extras) => {
  const { USDZExporter } = await import('three/addons/exporters/USDZExporter.js');
  const scene = buildExportScene(city, landmarks, extras);
  const data = await new USDZExporter().parse(scene, { quickLookCompatible: true });
  return new Blob([data], { type: 'model/vnd.usdz+zip' });
};

export const openQuickLook = (blob, anchor) => {
  const url = URL.createObjectURL(blob);
  anchor.href = url;
  anchor.hidden = false;
  anchor.click();
  anchor.hidden = true;
};

export const saveUSDZ = async (city, landmarks, extras) => download(await exportUSDZ(city, landmarks, extras), 'marina-bay.usdz');

export const saveGLB = async (city, landmarks, extras) => {
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
  const scene = buildExportScene(city, landmarks, extras);
  const glb = await new GLTFExporter().parseAsync(scene, { binary: true });
  download(new Blob([glb], { type: 'model/gltf-binary' }), 'marina-bay.glb');
};

export const saveSTL = async (city, landmarks, extras) => {
  const { STLExporter } = await import('three/addons/exporters/STLExporter.js');
  const scene = buildExportScene(city, landmarks, extras);
  // STL is Z-up in most slicers; scale to 200 mm across
  const holder = new THREE.Group();
  holder.add(scene);
  holder.rotation.x = Math.PI / 2;
  holder.scale.setScalar((0.2 / 1.25) * 1000);
  holder.updateMatrixWorld(true);
  const stl = new STLExporter().parse(holder, { binary: true });
  download(new Blob([stl], { type: 'model/stl' }), 'marina-bay.stl');
};
