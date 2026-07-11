import * as THREE from 'three';
import { GAME_CONFIG } from '../config.js';
import { Door } from './Door.js';
import { HideSpot } from './HideSpot.js';
import { InteractiveObject } from './InteractiveObject.js';
import { Stairs } from './Stairs.js';
import { addBox, addRoomLight, addShelf, addTable, addWall, addWindow, waypoint } from './WorldHelpers.js';

function specialResult(action, message, extra = {}) {
  return { success: true, type: 'worldAction', action, message, ...extra };
}

/** Geometria, móveis e interações do térreo. */
export class GroundFloor extends THREE.Group {
  constructor(options = {}) {
    super();
    this.name = 'ground-floor';
    this.floor = 0;
    this.collisionSystem = options.collisionSystem;
    this.materials = options.materials;
    this.noiseSystem = options.noiseSystem;
    this.audioManager = options.audioManager;
    this.doors = [];
    this.interactives = [];
    this.hideSpots = [];
    this.occluders = [];
    this.itemSpawnLocations = [];
    this.navigationWaypoints = [];
    this.lights = [];
    this._buildShell();
    this._buildRooms();
    this._buildDoorsAndSpecials();
    this._buildFurniture();
    this._buildLightingAndWindows();
    this._buildData();
  }

  _wall(name, position, size, material = this.materials.wallGround) {
    return addWall(this, this.collisionSystem, this.occluders, { name, position, size, material, floor: 0, colliderId: `wall:g:${name}` });
  }

  _buildShell() {
    addBox(this, {
      name: 'ground-floor-slab',
      size: [24, 0.3, 32],
      position: [0, -0.15, 0],
      material: this.materials.floorGround,
      collisionSystem: this.collisionSystem,
      colliderId: 'floor:ground',
      tags: ['floor'],
      blocksMovement: false,
      occluders: this.occluders,
    });
    const h = 3.8;
    this._wall('west-outer', [-11.85, h / 2, 0], [0.3, h, 32]);
    this._wall('east-outer', [11.85, h / 2, 0], [0.3, h, 32]);
    this._wall('front-west', [-6.55, h / 2, 15.85], [10.9, h, 0.3]);
    this._wall('front-east', [6.55, h / 2, 15.85], [10.9, h, 0.3]);
    this._wall('front-lintel', [0, 3.4, 15.85], [2.2, 0.8, 0.3]);
    this._wall('back-west', [-10.55, h / 2, -15.85], [2.9, h, 0.3]);
    this._wall('back-east', [2.55, h / 2, -15.85], [18.9, h, 0.3]);
    this._wall('back-lintel', [-8, 3.4, -15.85], [2.2, 0.8, 0.3]);
  }

  _segZ(name, x, z1, z2) {
    this._wall(name, [x, 1.9, (z1 + z2) / 2], [0.22, 3.8, Math.abs(z2 - z1)]);
  }

  _segX(name, z, x1, x2) {
    this._wall(name, [(x1 + x2) / 2, 1.9, z], [Math.abs(x2 - x1), 3.8, 0.22]);
  }

  _buildRooms() {
    // Parede do corredor central, com acessos à sala, jantar e cozinha.
    this._segZ('left-corridor-a', -1.7, -15.7, -10.15);
    this._segZ('left-corridor-b', -1.7, -8.25, -1.05);
    this._segZ('left-corridor-c', -1.7, 0.85, 8.05);
    this._segZ('left-corridor-d', -1.7, 9.95, 15.7);
    this._segX('living-dining-divider', 4.3, -11.7, -1.7);
    this._segX('dining-kitchen-divider', -3.5, -11.7, -1.7);

    // Banheiro e depósito pequenos à direita do corredor.
    this._segZ('bath-corridor-a', 1.7, 0, 1.55);
    this._segZ('bath-corridor-b', 1.7, 3.35, 5.2);
    this._segZ('bath-east', 5.8, 0, 5.2);
    this._segX('bath-north', 5.2, 1.7, 5.8);
    this._segX('bath-south', 0, 1.7, 5.8);
    this._segZ('store-corridor-a', 1.7, -5.8, -3.65);
    this._segZ('store-corridor-b', 1.7, -1.85, 0);
    this._segZ('store-east', 5.8, -5.8, 0);
    this._segX('store-south', -5.8, 1.7, 5.8);

    // Lavanderia/sala de energia no fundo direito.
    this._segZ('energy-west', 3.5, -15.7, -7);
    this._segX('energy-north-a', -7, 3.5, 5.1);
    this._segX('energy-north-b', -7, 6.9, 11.7);
  }

  _door(options) {
    const door = new Door({ collisionSystem: this.collisionSystem, noiseSystem: this.noiseSystem, audioManager: this.audioManager, floor: 0, frameMaterial: this.materials.trim, material: this.materials.wood, ...options });
    this.add(door);
    this.doors.push(door);
    this.interactives.push(door);
    this.occluders.push(door.leaf);
    return door;
  }

  _buildDoorsAndSpecials() {
    this.frontDoor = this._door({ id: 'frontDoor', label: 'porta da frente', position: new THREE.Vector3(0, 0, 15.78), locked: true, keyId: 'masterKey', keyLabel: 'a chave principal', isFrontDoor: true, allowEnemy: false, openDirection: -1, color: 0x4c261f });
    this.backDoor = this._door({
      id: 'backDoor',
      label: 'porta dos fundos',
      position: new THREE.Vector3(-8, 0, -15.78),
      locked: true,
      keyId: 'backDoorKey',
      keyLabel: 'a chave da porta dos fundos',
      allowEnemy: false,
      openDirection: 1,
    });
    this.energyDoor = this._door({ id: 'energyDoor', label: 'porta da sala de energia', position: new THREE.Vector3(6, 0, -6.9), locked: true, keyId: 'energyKey', keyLabel: 'a chave da energia', openDirection: -1 });
    this._door({ id: 'livingDoor', label: 'porta da sala', position: new THREE.Vector3(-1.6, 0, 9), rotationY: Math.PI / 2 });
    this._door({ id: 'diningDoor', label: 'porta da sala de jantar', position: new THREE.Vector3(-1.6, 0, -0.1), rotationY: Math.PI / 2, openDirection: -1 });
    this._door({ id: 'kitchenDoor', label: 'porta da cozinha', position: new THREE.Vector3(-1.6, 0, -9.2), rotationY: Math.PI / 2 });
    this._door({ id: 'groundBathroomDoor', label: 'porta do banheiro', position: new THREE.Vector3(1.6, 0, 2.45), rotationY: Math.PI / 2, openDirection: -1 });
    this._door({ id: 'groundStorageDoor', label: 'porta do depósito', position: new THREE.Vector3(1.6, 0, -2.75), rotationY: Math.PI / 2 });

    const panelMesh = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.92, 0.16), this.materials.metal);
    panelMesh.position.set(11.55, 1.55, -11.2);
    panelMesh.rotation.y = -Math.PI / 2;
    const panel = new InteractiveObject({
      id: 'fusePanel', label: 'quadro de energia', prompt: 'E — Examinar quadro de energia', mesh: panelMesh,
      onInteract: (context) => {
        const hasFuse = context.hasItem?.('fuse') ?? context.inventory?.has?.('fuse') ?? context.inventory?.hasItem?.('fuse') ?? false;
        return hasFuse
          ? specialResult('installFuse', 'O fusível encaixa no quadro.', { itemId: 'fuse', targetId: 'fusePanel' })
          : { success: false, type: 'worldAction', action: 'requiresItem', requires: 'fuse', message: 'Falta um fusível de porcelana.' };
      },
    });
    this.add(panel);
    this.fusePanel = panel;
    this.interactives.push(panel);

    const generatorVisual = new THREE.Group();
    addBox(generatorVisual, { size: [1.45, 0.95, 0.85], position: [0, 0.48, 0], material: this.materials.metal, collidable: false, castShadow: true });
    addBox(generatorVisual, { size: [0.62, 0.45, 0.92], position: [0.18, 0.78, 0], material: this.materials.darkWood, collidable: false });
    const generator = new InteractiveObject({
      id: 'generator', label: 'gerador', prompt: 'E — Acionar gerador', mesh: generatorVisual,
      onInteract: () => specialResult('startGenerator', 'O gerador tosse e tenta ganhar força.', { targetId: 'generator' }),
    });
    generator.position.set(8.6, 0, -12.7);
    this.add(generator);
    generator.updateWorldMatrix(true, true);
    this.collisionSystem?.addObject(generatorVisual, { id: 'furniture:generator', owner: generator, floor: 0, tags: ['furniture'], occludes: true });
    this.generator = generator;
    this.interactives.push(generator);
    this.occluders.push(generatorVisual);

    const triggerMesh = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.5, 0.2), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
    const escape = new InteractiveObject({ id: 'escapeTrigger', label: 'saída', prompt: 'E — Sair da casa', mesh: triggerMesh, onInteract: () => specialResult('escape', 'O ar frio da madrugada invade a casa.', { targetId: 'escapeTrigger' }) });
    escape.position.set(0, 0, 16.75);
    this.add(escape);
    this.escapeTrigger = escape;
    this.interactives.push(escape);
  }

  _buildFurniture() {
    // Sala de estar: sofá, mesa, TV e estante.
    addBox(this, { name: 'living-sofa', size: [3.8, 0.85, 1.05], position: [-8.5, 0.48, 11.9], material: this.materials.fabricRed, collisionSystem: this.collisionSystem, floor: 0, colliderId: 'furniture:living-sofa', tags: ['furniture'], occluders: this.occluders, castShadow: true });
    addBox(this, { name: 'living-sofa-back', size: [3.8, 0.9, 0.25], position: [-8.5, 1.15, 12.35], material: this.materials.fabricRed, collidable: false });
    addTable(this, this.collisionSystem, this.materials.wood, new THREE.Vector3(-6.3, 0, 8.3), { width: 2.1, depth: 0.9, height: 0.55, floor: 0, colliderId: 'furniture:coffee-table' });
    addShelf(this, this.collisionSystem, this.materials.darkWood, new THREE.Vector3(-11.35, 0, 7), { width: 1.5, height: 2.2, depth: 0.42, rotationY: Math.PI / 2, floor: 0, colliderId: 'furniture:living-shelf' });

    // Sala de jantar.
    addTable(this, this.collisionSystem, this.materials.wood, new THREE.Vector3(-6.8, 0, 0.2), { width: 3.0, depth: 1.25, floor: 0, colliderId: 'furniture:dining-table' });
    for (const x of [-8.4, -5.2]) addBox(this, { size: [0.55, 0.9, 0.55], position: [x, 0.45, 0.2], material: this.materials.darkWood, collisionSystem: this.collisionSystem, floor: 0, colliderId: `furniture:dining-chair-${x}`, tags: ['furniture'], occludes: false });

    // Cozinha com bancadas, armários e geladeira.
    addBox(this, { name: 'kitchen-counter-west', size: [0.75, 0.95, 7.2], position: [-11.15, 0.48, -9.6], material: this.materials.counter, collisionSystem: this.collisionSystem, floor: 0, colliderId: 'furniture:kitchen-counter-west', tags: ['furniture'], occluders: this.occluders });
    addBox(this, { name: 'kitchen-counter-back', size: [5.8, 0.95, 0.72], position: [-8.1, 0.48, -15.1], material: this.materials.counter, collisionSystem: this.collisionSystem, floor: 0, colliderId: 'furniture:kitchen-counter-back', tags: ['furniture'], occluders: this.occluders });
    addBox(this, { name: 'fridge', size: [1.15, 2.2, 1.05], position: [-3.2, 1.1, -14.9], material: this.materials.metal, collisionSystem: this.collisionSystem, floor: 0, colliderId: 'furniture:fridge', tags: ['furniture'], occluders: this.occluders, castShadow: true });

    // Banheiro, depósito, lavanderia e hall.
    addBox(this, { name: 'ground-bath-tub', size: [1.15, 0.62, 2.5], position: [4.95, 0.32, 3.6], material: this.materials.porcelain, collisionSystem: this.collisionSystem, floor: 0, colliderId: 'furniture:ground-tub', tags: ['furniture'], occludes: true });
    addBox(this, { name: 'ground-bath-sink', size: [0.72, 0.82, 0.55], position: [2.35, 0.42, 4.65], material: this.materials.porcelain, collisionSystem: this.collisionSystem, floor: 0, colliderId: 'furniture:ground-sink', tags: ['furniture'], occludes: false });
    addShelf(this, this.collisionSystem, this.materials.darkWood, new THREE.Vector3(4.9, 0, -4.9), { width: 1.3, height: 2.0, depth: 0.42, floor: 0, colliderId: 'furniture:ground-store-shelf' });
    addBox(this, { name: 'washing-machine', size: [1.05, 1.05, 0.9], position: [4.25, 0.53, -14.5], material: this.materials.porcelain, collisionSystem: this.collisionSystem, floor: 0, colliderId: 'furniture:washer', tags: ['furniture'], occludes: true });
    addTable(this, this.collisionSystem, this.materials.darkWood, new THREE.Vector3(3.8, 0, 12.8), { width: 1.8, depth: 0.65, height: 0.78, floor: 0, colliderId: 'furniture:entry-console' });

    const storageHide = new HideSpot({ id: 'groundStorageLocker', type: 'wardrobe', floor: 0, position: new THREE.Vector3(4.65, 0, -1.1), rotationY: Math.PI, material: this.materials.darkWood });
    this.add(storageHide);
    this.hideSpots.push(storageHide);
    this.interactives.push(storageHide);

    this.stairs = new Stairs({ collisionSystem: this.collisionSystem, floorHeight: GAME_CONFIG.floorHeight, material: this.materials.wood, edgeMaterial: this.materials.trim });
    this.add(this.stairs);
  }

  _buildLightingAndWindows() {
    const light = (name, x, z, color, intensity, flicker = false) => addRoomLight(this, this.lights, { name, position: new THREE.Vector3(x, 3.45, z), color, intensity, distance: 8.5, material: this.materials.lightBulb, flicker });
    light('living-light', -7, 10, 0x9da9aa, 0.55, true);
    light('dining-light', -7, 0, 0xb0a883, 0.46);
    light('kitchen-light', -7, -10, 0xa8b6b3, 0.6, true);
    light('hall-light', 0, 6, 0x8f9da1, 0.38);
    light('bath-light', 3.8, 2.6, 0xaeb8ae, 0.44);
    light('energy-light', 8, -11, 0x8aa3a8, 0.48, true);

    const window = (name, x, y, z, rotationY = 0, width = 2.2) => addWindow(this, { name, position: new THREE.Vector3(x, y, z), rotationY, width, frameMaterial: this.materials.trim, glassMaterial: this.materials.glass });
    window('living-front-window', -6, 2.05, 15.66);
    window('living-west-window', -11.66, 2.0, 10, Math.PI / 2);
    window('dining-west-window', -11.66, 2.0, 0, Math.PI / 2);
    window('kitchen-west-window', -11.66, 2.0, -10, Math.PI / 2);
    window('kitchen-back-window', -4.5, 2.0, -15.66);
    window('energy-east-window', 11.66, 2.0, -11, Math.PI / 2, 1.7);
  }

  _buildData() {
    this.itemSpawnLocations.push(
      { id: 'g-living-shelf', position: new THREE.Vector3(-10.7, 1.25, 7.1), floor: 0, room: 'living', easy: true },
      { id: 'g-coffee-table', position: new THREE.Vector3(-6.3, 0.66, 8.3), floor: 0, room: 'living', easy: true },
      { id: 'g-dining-table', position: new THREE.Vector3(-6.8, 0.95, 0.2), floor: 0, room: 'dining', easy: true },
      { id: 'g-kitchen-counter', position: new THREE.Vector3(-8.2, 1.08, -14.9), floor: 0, room: 'kitchen', easy: false },
      { id: 'g-kitchen-corner', position: new THREE.Vector3(-10.9, 1.05, -7.2), floor: 0, room: 'kitchen', easy: true },
      { id: 'g-bath-sink', position: new THREE.Vector3(2.35, 0.92, 4.65), floor: 0, room: 'bathroom', easy: false },
      { id: 'g-storage-shelf', position: new THREE.Vector3(4.9, 1.35, -4.65), floor: 0, room: 'storage', easy: false },
      { id: 'g-energy-washer', position: new THREE.Vector3(4.25, 1.18, -14.5), floor: 0, room: 'energy', easy: false },
    );
    this.navigationWaypoints.push(
      waypoint('g-entry', 0, 0, 13.4, 0, ['g-hall-front', 'g-living'], 'entry', 'frontDoor'),
      waypoint('g-hall-front', 0, 0, 8, 0, ['g-entry', 'g-hall-mid', 'g-bath', 'stairs-bottom'], 'hall'),
      waypoint('g-hall-mid', 0, 0, 0, 0, ['g-hall-front', 'g-hall-back', 'g-dining', 'g-storage'], 'hall'),
      waypoint('g-hall-back', 0, 0, -9, 0, ['g-hall-mid', 'g-kitchen', 'g-energy'], 'hall'),
      waypoint('g-living', -6.2, 0, 9, 0, ['g-entry', 'g-hall-front'], 'living', 'livingDoor'),
      waypoint('g-dining', -6.5, 0, 0, 0, ['g-hall-mid'], 'dining', 'diningDoor'),
      waypoint('g-kitchen', -6.5, 0, -10, 0, ['g-hall-back', 'g-back-exit'], 'kitchen', 'kitchenDoor'),
      waypoint('g-back-exit', -8, 0, -14, 0, ['g-kitchen'], 'back', 'backDoor'),
      waypoint('g-bath', 3.5, 0, 2.5, 0, ['g-hall-front'], 'bathroom', 'groundBathroomDoor'),
      waypoint('g-storage', 3.7, 0, -2.7, 0, ['g-hall-mid'], 'storage', 'groundStorageDoor'),
      waypoint('g-energy', 7.8, 0, -10, 0, ['g-hall-back'], 'energy', 'energyDoor'),
      waypoint('stairs-bottom', 8.5, 0, 6.55, 0, ['g-hall-front', 'stairs-middle'], 'stairs'),
      waypoint('stairs-middle', 8.5, 2.1, 1, 'stairs', ['stairs-bottom', 'stairs-top'], 'stairs'),
      waypoint('stairs-top', 8.5, 4.2, -4.55, 1, ['stairs-middle', 'u-landing'], 'stairs'),
    );
  }
}

export default GroundFloor;
