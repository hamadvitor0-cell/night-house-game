import * as THREE from 'three';
import { GAME_CONFIG } from '../config.js';
import { Door } from './Door.js';
import { HideSpot } from './HideSpot.js';
import { addBox, addRoomLight, addShelf, addTable, addWall, addWindow, waypoint } from './WorldHelpers.js';

/** Quartos, corredor e acesso bloqueado ao sótão no segundo andar. */
export class SecondFloor extends THREE.Group {
  constructor(options = {}) {
    super();
    this.name = 'second-floor';
    this.floor = 1;
    this.baseY = options.baseY ?? GAME_CONFIG.floorHeight;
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
    this._buildDoors();
    this._buildFurniture();
    this._buildLightingAndWindows();
    this._buildData();
  }

  _wall(name, position, size, material = this.materials.wallUpper) {
    return addWall(this, this.collisionSystem, this.occluders, { name, position, size, material, floor: 1, colliderId: `wall:u:${name}` });
  }

  _segZ(name, x, z1, z2) {
    this._wall(name, [x, this.baseY + 1.9, (z1 + z2) / 2], [0.22, 3.8, Math.abs(z2 - z1)]);
  }

  _segX(name, z, x1, x2) {
    this._wall(name, [(x1 + x2) / 2, this.baseY + 1.9, z], [Math.abs(x2 - x1), 3.8, 0.22]);
  }

  _buildShell() {
    // Quatro lajes deixam o vão real da escada (x 6.7..10.3, z -5.3..7.3).
    const floorSection = (name, size, position) => addBox(this, {
      name,
      size,
      position,
      material: this.materials.floorUpper,
      collisionSystem: this.collisionSystem,
      colliderId: `floor:${name}`,
      floor: 1,
      tags: ['floor'],
      blocksMovement: false,
      occluders: this.occluders,
    });
    floorSection('upper-floor-left', [18.7, 0.3, 32], [-2.65, this.baseY - 0.15, 0]);
    floorSection('upper-floor-east', [1.7, 0.3, 32], [11.15, this.baseY - 0.15, 0]);
    floorSection('upper-floor-stair-front', [3.6, 0.3, 8.7], [8.5, this.baseY - 0.15, 11.65]);
    floorSection('upper-floor-stair-back', [3.6, 0.3, 10.7], [8.5, this.baseY - 0.15, -10.65]);
    addBox(this, {
      name: 'upper-ceiling',
      size: [24, 0.25, 32],
      position: [0, this.baseY + 3.93, 0],
      material: this.materials.trim,
      collisionSystem: this.collisionSystem,
      colliderId: 'ceiling:upper',
      floor: 1,
      tags: ['ceiling'],
      blocksMovement: false,
      occluders: this.occluders,
    });

    const h = 3.8;
    this._wall('west-outer', [-11.85, this.baseY + h / 2, 0], [0.3, h, 32]);
    this._wall('east-outer', [11.85, this.baseY + h / 2, 0], [0.3, h, 32]);
    this._wall('front-outer', [0, this.baseY + h / 2, 15.85], [24, h, 0.3]);
    this._wall('back-outer', [0, this.baseY + h / 2, -15.85], [24, h, 0.3]);
  }

  _buildRooms() {
    // Ala oeste: quarto do jogador, hóspedes e assassino.
    this._segZ('west-corridor-a', -1.7, -15.7, -11.85);
    this._segZ('west-corridor-b', -1.7, -9.95, -0.9);
    this._segZ('west-corridor-c', -1.7, 0.9, 9.1);
    this._segZ('west-corridor-d', -1.7, 10.9, 15.7);
    this._segX('player-guest-divider', 5, -11.7, -1.7);
    this._segX('guest-killer-divider', -4, -11.7, -1.7);

    // Ala leste compacta: escritório, banheiro, depósito e acesso ao sótão.
    const sections = [
      ['east-corridor-office-a', 6.3, 8.05], ['east-corridor-office-b', 9.85, 15.7],
      ['east-corridor-bath-a', 0.4, 2.1], ['east-corridor-bath-b', 3.9, 6.3],
      ['east-corridor-store-a', -5.7, -3.9], ['east-corridor-store-b', -2.1, 0.4],
      ['east-corridor-attic-a', -15.7, -11.9], ['east-corridor-attic-b', -10.1, -5.7],
    ];
    for (const [name, z1, z2] of sections) this._segZ(name, 1.7, z1, z2);
    this._segZ('east-room-boundary', 6.55, -15.7, 15.7);
    this._segX('office-bath-divider', 6.3, 1.7, 6.55);
    this._segX('bath-store-divider', 0.4, 1.7, 6.55);
    this._segX('store-attic-divider', -5.7, 1.7, 6.55);
  }

  _door(options) {
    const door = new Door({ collisionSystem: this.collisionSystem, noiseSystem: this.noiseSystem, audioManager: this.audioManager, floor: 1, frameMaterial: this.materials.trim, material: this.materials.wood, ...options });
    this.add(door);
    this.doors.push(door);
    this.interactives.push(door);
    this.occluders.push(door.leaf);
    return door;
  }

  _buildDoors() {
    const y = this.baseY;
    this._door({ id: 'playerBedroomDoor', label: 'porta do quarto', position: new THREE.Vector3(-1.6, y, 10), rotationY: Math.PI / 2, openDirection: -1 });
    this._door({ id: 'guestBedroomDoor', label: 'porta do quarto de hóspedes', position: new THREE.Vector3(-1.6, y, 0), rotationY: Math.PI / 2 });
    this._door({ id: 'killerBedroomDoor', label: 'porta do quarto escuro', position: new THREE.Vector3(-1.6, y, -10.9), rotationY: Math.PI / 2, openDirection: -1 });
    this._door({ id: 'officeDoor', label: 'porta do escritório', position: new THREE.Vector3(1.6, y, 8.95), rotationY: Math.PI / 2 });
    this._door({ id: 'upperBathroomDoor', label: 'porta do banheiro', position: new THREE.Vector3(1.6, y, 3), rotationY: Math.PI / 2, openDirection: -1 });
    this._door({ id: 'upperStorageDoor', label: 'porta do depósito superior', position: new THREE.Vector3(1.6, y, -3), rotationY: Math.PI / 2 });
    this.atticDoor = this._door({ id: 'atticDoor', label: 'acesso ao sótão', position: new THREE.Vector3(1.6, y, -11), rotationY: Math.PI / 2, locked: true, keyId: 'atticKey', keyLabel: 'uma chave pequena', allowEnemy: false, color: 0x26211d });
  }

  _buildFurniture() {
    const y = this.baseY;
    // Quarto do jogador: cama/esconderijo, armário e criado-mudo.
    const playerBed = new HideSpot({ id: 'playerBedHide', type: 'underBed', floor: 1, position: new THREE.Vector3(-8.2, y, 11.6), rotationY: Math.PI / 2, material: this.materials.wood, fabricMaterial: this.materials.fabric });
    this.add(playerBed);
    this.hideSpots.push(playerBed);
    this.interactives.push(playerBed);
    const playerWardrobe = new HideSpot({ id: 'playerWardrobe', type: 'wardrobe', floor: 1, position: new THREE.Vector3(-10.8, y, 6.1), rotationY: Math.PI / 2, material: this.materials.darkWood });
    this.add(playerWardrobe);
    this.hideSpots.push(playerWardrobe);
    this.interactives.push(playerWardrobe);
    addBox(this, { name: 'player-nightstand', size: [0.65, 0.65, 0.62], position: [-6.1, y + 0.33, 12.8], material: this.materials.wood, collisionSystem: this.collisionSystem, floor: 1, colliderId: 'furniture:player-nightstand', tags: ['furniture'], occludes: false });

    // Hóspedes.
    const guestBed = new HideSpot({ id: 'guestBedHide', type: 'underBed', floor: 1, position: new THREE.Vector3(-8.4, y, 0.4), material: this.materials.wood, fabricMaterial: this.materials.fabric });
    this.add(guestBed);
    this.hideSpots.push(guestBed);
    this.interactives.push(guestBed);
    addShelf(this, this.collisionSystem, this.materials.darkWood, new THREE.Vector3(-11.25, y, -2.7), { width: 1.5, height: 2.15, depth: 0.42, rotationY: Math.PI / 2, floor: 1, colliderId: 'furniture:guest-shelf' });

    // Quarto do assassino com cama, gaveteiro e manequim decorativo.
    const killerBed = new HideSpot({ id: 'killerBedHide', type: 'underBed', floor: 1, position: new THREE.Vector3(-8.6, y, -11.7), rotationY: Math.PI / 2, material: this.materials.darkWood, fabricMaterial: this.materials.fabricRed });
    this.add(killerBed);
    this.hideSpots.push(killerBed);
    this.interactives.push(killerBed);
    addBox(this, { name: 'killer-dresser', size: [2.1, 1.05, 0.65], position: [-3.1, y + 0.53, -14.8], material: this.materials.darkWood, collisionSystem: this.collisionSystem, floor: 1, colliderId: 'furniture:killer-dresser', tags: ['furniture'], occluders: this.occluders, castShadow: true });

    // Escritório com mesa, cadeira, estantes e aparelho VHS.
    addTable(this, this.collisionSystem, this.materials.darkWood, new THREE.Vector3(4.1, y, 12.2), { width: 2.5, depth: 1.0, height: 0.78, floor: 1, colliderId: 'furniture:office-desk' });
    addShelf(this, this.collisionSystem, this.materials.darkWood, new THREE.Vector3(6.05, y, 8), { width: 1.5, height: 2.2, depth: 0.42, rotationY: Math.PI / 2, floor: 1, colliderId: 'furniture:office-shelf' });
    addBox(this, { name: 'vhs-player', size: [0.72, 0.22, 0.55], position: [4.1, y + 0.98, 12.2], material: this.materials.black, collidable: false });

    // Banheiro superior e depósito.
    addBox(this, { name: 'upper-bathtub', size: [1.1, 0.6, 2.55], position: [5.65, y + 0.31, 3.5], material: this.materials.porcelain, collisionSystem: this.collisionSystem, floor: 1, colliderId: 'furniture:upper-tub', tags: ['furniture'], occludes: true });
    addBox(this, { name: 'upper-sink', size: [0.72, 0.82, 0.55], position: [2.4, y + 0.42, 5.55], material: this.materials.porcelain, collisionSystem: this.collisionSystem, floor: 1, colliderId: 'furniture:upper-sink', tags: ['furniture'], occludes: false });
    addShelf(this, this.collisionSystem, this.materials.darkWood, new THREE.Vector3(5.95, y, -4.8), { width: 1.35, height: 2.1, depth: 0.42, rotationY: Math.PI / 2, floor: 1, colliderId: 'furniture:upper-store-shelf' });
    const storeWardrobe = new HideSpot({ id: 'upperStorageLocker', type: 'wardrobe', floor: 1, position: new THREE.Vector3(3.2, y, -5), material: this.materials.darkWood });
    this.add(storeWardrobe);
    this.hideSpots.push(storeWardrobe);
    this.interactives.push(storeWardrobe);

    // Caixas diante do acesso ao sótão e corrimão no vão.
    addBox(this, { name: 'attic-crates', size: [1.4, 1.1, 1.1], position: [4.8, y + 0.55, -13.4], material: this.materials.wood, collisionSystem: this.collisionSystem, floor: 1, colliderId: 'furniture:attic-crates', tags: ['furniture'], occluders: this.occluders });
    for (const [x, z, sx, sz] of [[6.62, 1, 0.12, 12.5], [10.38, 1, 0.12, 12.5], [8.5, 7.35, 3.85, 0.12]]) {
      addBox(this, { name: 'stair-opening-rail', size: [sx, 1.05, sz], position: [x, y + 0.53, z], material: this.materials.trim, collisionSystem: this.collisionSystem, floor: 1, colliderId: `rail:u:${x}:${z}`, tags: ['rail'], occludes: false });
    }
  }

  _buildLightingAndWindows() {
    const y = this.baseY + 3.45;
    const light = (name, x, z, color, intensity, flicker = false) => addRoomLight(this, this.lights, { name, position: new THREE.Vector3(x, y, z), color, intensity, distance: 8.2, material: this.materials.lightBulb, flicker });
    light('player-room-light', -7, 10.5, 0x909da0, 0.38, true);
    light('guest-room-light', -7, 0.5, 0xa09c89, 0.35);
    light('killer-room-light', -7, -10.5, 0x715f5d, 0.22, true);
    light('upper-hall-light', 0, 2, 0x89989d, 0.34, true);
    light('office-light', 4, 10, 0x9aa8a5, 0.43);
    light('upper-bath-light', 4, 3.2, 0xaab5ad, 0.4);
    light('attic-access-light', 4, -10, 0x7f898a, 0.27, true);

    const window = (name, x, z, rotationY = 0, width = 2.2) => addWindow(this, { name, position: new THREE.Vector3(x, this.baseY + 2.0, z), rotationY, width, frameMaterial: this.materials.trim, glassMaterial: this.materials.glass });
    window('player-front-window', -7, 15.66);
    window('player-west-window', -11.66, 10, Math.PI / 2);
    window('guest-west-window', -11.66, 0, Math.PI / 2);
    window('killer-west-window', -11.66, -10, Math.PI / 2);
    window('killer-back-window', -7, -15.66);
    window('office-front-window', 4, 15.66);
    window('east-window', 11.66, 11, Math.PI / 2, 1.8);
  }

  _buildData() {
    const y = this.baseY;
    this.itemSpawnLocations.push(
      { id: 'u-player-nightstand', position: new THREE.Vector3(-6.1, y + 0.74, 12.8), floor: 1, room: 'playerBedroom', easy: true },
      { id: 'u-player-wardrobe', position: new THREE.Vector3(-10.45, y + 1.1, 6.2), floor: 1, room: 'playerBedroom', easy: false },
      { id: 'u-guest-bed', position: new THREE.Vector3(-8.4, y + 0.88, 0.4), floor: 1, room: 'guestBedroom', easy: true },
      { id: 'u-guest-shelf', position: new THREE.Vector3(-10.9, y + 1.3, -2.7), floor: 1, room: 'guestBedroom', easy: false },
      { id: 'u-killer-dresser', position: new THREE.Vector3(-3.1, y + 1.18, -14.8), floor: 1, room: 'killerBedroom', easy: false },
      { id: 'u-office-desk', position: new THREE.Vector3(4.1, y + 0.93, 12.2), floor: 1, room: 'office', easy: true },
      { id: 'u-office-shelf', position: new THREE.Vector3(5.8, y + 1.35, 8), floor: 1, room: 'office', easy: false },
      { id: 'u-storage-shelf', position: new THREE.Vector3(5.7, y + 1.25, -4.75), floor: 1, room: 'storage', easy: false },
      { id: 'u-attic-crates', position: new THREE.Vector3(4.8, y + 1.25, -13.4), floor: 1, room: 'atticAccess', easy: false },
    );
    this.navigationWaypoints.push(
      waypoint('u-landing', 8.5, y, -5.3, 1, ['stairs-top', 'u-hall-back'], 'landing'),
      waypoint('u-hall-back', 0, y, -10, 1, ['u-landing', 'u-hall-mid', 'u-killer', 'u-attic'], 'hall'),
      waypoint('u-hall-mid', 0, y, 0, 1, ['u-hall-back', 'u-hall-front', 'u-guest', 'u-bath', 'u-storage'], 'hall'),
      waypoint('u-hall-front', 0, y, 9, 1, ['u-hall-mid', 'u-player', 'u-office'], 'hall'),
      waypoint('u-player', -6.8, y, 10.5, 1, ['u-hall-front'], 'playerBedroom', 'playerBedroomDoor'),
      waypoint('u-guest', -6.8, y, 0, 1, ['u-hall-mid'], 'guestBedroom', 'guestBedroomDoor'),
      waypoint('u-killer', -6.8, y, -10.5, 1, ['u-hall-back'], 'killerBedroom', 'killerBedroomDoor'),
      waypoint('u-office', 4.1, y, 10.5, 1, ['u-hall-front'], 'office', 'officeDoor'),
      waypoint('u-bath', 4, y, 3.2, 1, ['u-hall-mid'], 'bathroom', 'upperBathroomDoor'),
      waypoint('u-storage', 4, y, -3, 1, ['u-hall-mid'], 'storage', 'upperStorageDoor'),
      waypoint('u-attic', 4, y, -11, 1, ['u-hall-back'], 'atticAccess', 'atticDoor'),
    );
  }
}

export default SecondFloor;
