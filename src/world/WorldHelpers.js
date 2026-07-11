import * as THREE from 'three';
import { GAME_CONFIG } from '../config.js';

export function createHouseMaterials() {
  const standard = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, ...extra });
  return {
    wallGround: standard(0x625e53),
    wallUpper: standard(0x555b5c),
    trim: standard(0x29231f),
    wood: standard(0x3b2b23),
    darkWood: standard(0x241b18),
    floorGround: standard(0x302821),
    floorUpper: standard(0x352d28),
    tile: standard(0x6c6d66),
    counter: standard(0x4e4b43),
    fabric: standard(0x4c4a43),
    fabricRed: standard(0x4a2928),
    metal: standard(0x565a59, { metalness: 0.42, roughness: 0.55 }),
    porcelain: standard(0xb0afa4),
    glass: standard(0x5d8290, { emissive: 0x172b34, emissiveIntensity: 0.5, transparent: true, opacity: 0.42, roughness: 0.2 }),
    black: standard(0x0c0d0d),
    paper: standard(0xb3a887),
    lightBulb: standard(0xd8d2b1, { emissive: 0xb6aa74, emissiveIntensity: 0.8 }),
  };
}

/** Adiciona um bloco visual e, opcionalmente, o registra para colisão/oclusão. */
export function addBox(parent, options) {
  const size = options.size?.isVector3 ? options.size : new THREE.Vector3(...(options.size ?? [1, 1, 1]));
  const position = options.position?.isVector3 ? options.position : new THREE.Vector3(...(options.position ?? [0, 0, 0]));
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z), options.material);
  mesh.name = options.name ?? 'box';
  mesh.position.copy(position);
  if (options.rotation) mesh.rotation.set(options.rotation[0] ?? 0, options.rotation[1] ?? 0, options.rotation[2] ?? 0);
  else if (Number.isFinite(options.rotationY)) mesh.rotation.y = options.rotationY;
  mesh.castShadow = Boolean(options.castShadow);
  mesh.receiveShadow = options.receiveShadow !== false;
  parent.add(mesh);
  mesh.updateWorldMatrix(true, true);

  let collider = null;
  if (options.collisionSystem && options.collidable !== false) {
    collider = options.collisionSystem.addObject(mesh, {
      id: options.colliderId,
      owner: options.owner ?? mesh,
      floor: options.floor,
      tags: options.tags,
      occludes: options.occludes,
      blocksMovement: options.blocksMovement,
    });
  }
  if (options.occluders && options.occludes !== false) options.occluders.push(mesh);
  return { mesh, collider };
}

export function addWall(parent, collisionSystem, occluders, options) {
  return addBox(parent, {
    ...options,
    collisionSystem,
    occluders,
    castShadow: options.castShadow ?? true,
    tags: ['wall', ...(options.tags ?? [])],
  }).mesh;
}

export function addWindow(parent, options) {
  const group = new THREE.Group();
  group.name = options.name ?? 'window';
  group.position.copy(options.position);
  group.rotation.y = options.rotationY ?? 0;
  const width = options.width ?? 2.2;
  const height = options.height ?? 1.45;
  const frame = options.frameMaterial;
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(width, height), options.glassMaterial);
  glass.position.z = 0.025;
  group.add(glass);
  for (const x of [-width / 2, 0, width / 2]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.08, height + 0.12, 0.08), frame);
    bar.position.set(x, 0, 0.04);
    group.add(bar);
  }
  for (const y of [-height / 2, 0, height / 2]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(width + 0.12, 0.08, 0.08), frame);
    bar.position.set(0, y, 0.04);
    group.add(bar);
  }
  parent.add(group);
  return group;
}

export function addRoomLight(parent, lights, options) {
  const fixture = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 0.12, 8), options.material);
  fixture.position.copy(options.position);
  fixture.rotation.x = Math.PI / 2;
  parent.add(fixture);
  // Three.js usa unidades físicas para PointLight; os valores artísticos da
  // planta são escalados aqui para manter a casa escura, mas ainda legível.
  const artisticIntensity = options.intensity ?? 0.48;
  const intensity = artisticIntensity * (options.intensityScale ?? GAME_CONFIG.lighting.roomIntensityScale);
  const light = new THREE.PointLight(options.color ?? 0xaeb7b1, intensity, options.distance ?? 8, 2);
  light.name = options.name ?? 'room-light';
  light.position.copy(options.position).add(new THREE.Vector3(0, -0.15, 0));
  light.castShadow = Boolean(options.castShadow);
  light.userData.baseIntensity = light.intensity;
  light.userData.flicker = Boolean(options.flicker);
  light.userData.flickerSeed = Math.random() * 100;
  parent.add(light);
  lights.push(light);
  return light;
}

export function addTable(parent, collisionSystem, material, position, options = {}) {
  const group = new THREE.Group();
  group.position.copy(position);
  group.rotation.y = options.rotationY ?? 0;
  parent.add(group);
  const width = options.width ?? 2.2;
  const depth = options.depth ?? 1.15;
  const height = options.height ?? 0.82;
  addBox(group, { size: [width, 0.14, depth], position: [0, height, 0], material, collidable: false, castShadow: true });
  for (const x of [-width / 2 + 0.14, width / 2 - 0.14]) {
    for (const z of [-depth / 2 + 0.14, depth / 2 - 0.14]) {
      addBox(group, { size: [0.13, height, 0.13], position: [x, height / 2, z], material, collidable: false });
    }
  }
  group.updateWorldMatrix(true, true);
  if (collisionSystem) collisionSystem.addObject(group, { id: options.colliderId, floor: options.floor, tags: ['furniture'], occludes: false });
  return group;
}

export function addShelf(parent, collisionSystem, material, position, options = {}) {
  const group = new THREE.Group();
  group.position.copy(position);
  group.rotation.y = options.rotationY ?? 0;
  parent.add(group);
  const width = options.width ?? 1.7;
  const height = options.height ?? 2.1;
  const depth = options.depth ?? 0.42;
  addBox(group, { size: [0.12, height, depth], position: [-width / 2, height / 2, 0], material, collidable: false });
  addBox(group, { size: [0.12, height, depth], position: [width / 2, height / 2, 0], material, collidable: false });
  for (let index = 0; index < 5; index += 1) {
    addBox(group, { size: [width, 0.1, depth], position: [0, index * (height / 4), 0], material, collidable: false });
  }
  group.updateWorldMatrix(true, true);
  if (collisionSystem) collisionSystem.addObject(group, { id: options.colliderId, floor: options.floor, tags: ['furniture'], occludes: true });
  return group;
}

export function waypoint(id, x, y, z, floor, connections, area, doorId = null) {
  return { id, position: new THREE.Vector3(x, y, z), floor, connections, area, doorId, nearDoor: doorId };
}
