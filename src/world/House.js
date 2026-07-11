import * as THREE from 'three';
import { GAME_CONFIG } from '../config.js';
import { CollisionSystem } from './CollisionSystem.js';
import { GroundFloor } from './GroundFloor.js';
import { SecondFloor } from './SecondFloor.js';
import { createHouseMaterials } from './WorldHelpers.js';

/** Casa completa; também é um THREE.Group e pode ser adicionada direto à cena. */
export class House extends THREE.Group {
  constructor(sceneOrOptions = null, maybeOptions = {}) {
    super();
    const scene = sceneOrOptions?.isScene || sceneOrOptions?.isObject3D ? sceneOrOptions : null;
    const options = scene ? maybeOptions : (sceneOrOptions ?? maybeOptions ?? {});
    this.name = 'night-house';
    this.group = this;
    this.floorHeight = GAME_CONFIG.floorHeight;
    this.collisionSystem = options.collisionSystem ?? new CollisionSystem();
    this.noiseSystem = options.noiseSystem ?? null;
    this.audioManager = options.audioManager ?? null;
    this.materials = options.materials ?? createHouseMaterials();
    this._ownsMaterials = !options.materials;
    this.elapsed = 0;

    this.groundFloor = new GroundFloor({ collisionSystem: this.collisionSystem, materials: this.materials, noiseSystem: this.noiseSystem, audioManager: this.audioManager });
    this.secondFloor = new SecondFloor({ collisionSystem: this.collisionSystem, materials: this.materials, noiseSystem: this.noiseSystem, audioManager: this.audioManager, baseY: this.floorHeight });
    this.stairs = this.groundFloor.stairs;
    this.add(this.groundFloor, this.secondFloor);

    this.doors = [...this.groundFloor.doors, ...this.secondFloor.doors];
    this.interactives = [...this.groundFloor.interactives, ...this.secondFloor.interactives];
    this.hideSpots = [...this.groundFloor.hideSpots, ...this.secondFloor.hideSpots];
    this.occluders = [...this.groundFloor.occluders, ...this.secondFloor.occluders];
    this.itemSpawnLocations = [...this.groundFloor.itemSpawnLocations, ...this.secondFloor.itemSpawnLocations];
    this.navigationWaypoints = [...this.groundFloor.navigationWaypoints, ...this.secondFloor.navigationWaypoints];
    this.waypoints = this.navigationWaypoints;
    this.lights = [...this.groundFloor.lights, ...this.secondFloor.lights];
    this.powerOn = false;

    this.frontDoor = this.groundFloor.frontDoor;
    this.energyDoor = this.groundFloor.energyDoor;
    this.backDoor = this.groundFloor.backDoor;
    this.atticDoor = this.secondFloor.atticDoor;
    this.fusePanel = this.groundFloor.fusePanel;
    this.generator = this.groundFloor.generator;
    this.escapeTrigger = this.groundFloor.escapeTrigger;
    this.playerSpawn = new THREE.Vector3(-7.2, this.floorHeight, 11.2);
    this.killerSpawn = new THREE.Vector3(-7.2, this.floorHeight, -11.2);

    this.ambientLight = new THREE.HemisphereLight(0x65717b, 0x171410, GAME_CONFIG.lighting.ambientIntensity);
    this.ambientLight.name = 'house-ambient';
    this.add(this.ambientLight);
    const moon = new THREE.DirectionalLight(0x7b91aa, GAME_CONFIG.lighting.moonIntensity);
    moon.position.set(-8, 14, 7);
    moon.castShadow = false;
    this.moonLight = moon;
    this.add(moon);

    // Uma base externa evita a sensação de vazio ao cruzar a saída.
    const yard = new THREE.Mesh(new THREE.PlaneGeometry(55, 65), new THREE.MeshStandardMaterial({ color: 0x151a16, roughness: 1 }));
    yard.name = 'yard';
    yard.rotation.x = -Math.PI / 2;
    yard.position.y = -0.31;
    yard.receiveShadow = true;
    this.add(yard);

    this.setPower(false);
    this.updateMatrixWorld(true);
    if (scene && this.parent !== scene) scene.add(this);
  }

  getDoorById(id) {
    return this.doors.find((door) => door.doorId === id || door.objectId === id || door.name === id || door.userData.id === id) ?? null;
  }

  getInteractiveById(id) {
    return this.interactives.find((object) => object.objectId === id || object.name === id || object.userData.id === id) ?? null;
  }

  /** Altura sob os pés; currentY separa laje superior e térreo. */
  getGroundHeightAt(x, z, currentY = 0) {
    if (typeof currentY === 'object') currentY = currentY.y ?? 0;
    const stairHeight = this.stairs?.getHeightAt(x, z);
    if (stairHeight !== null && stairHeight !== undefined) return stairHeight;
    const inside = x >= -12 && x <= 12 && z >= -16 && z <= 16;
    if (!inside) return 0;
    return currentY >= this.floorHeight * 0.52 ? this.floorHeight : 0;
  }

  getFloorForY(y) {
    if (y > 0.35 && y < this.floorHeight - 0.35) return 'stairs';
    return y >= this.floorHeight * 0.5 ? 1 : 0;
  }

  setPower(enabled) {
    this.powerOn = Boolean(enabled);
    const scale = this.powerOn ? 1 : GAME_CONFIG.lighting.unpoweredScale;
    for (const light of this.lights) {
      light.userData.powerScale = scale;
      light.intensity = light.userData.baseIntensity * scale;
    }
    this.ambientLight.intensity = GAME_CONFIG.lighting.ambientIntensity + (this.powerOn ? 0.08 : 0);
    return this.powerOn;
  }

  getLightLevelAt(position, flashlightOn = false) {
    if (!position) return flashlightOn ? 0.55 : 0.12;
    let level = this.powerOn ? 0.18 : 0.12;
    for (const light of this.lights) {
      if (!light.visible || light.intensity <= 0) continue;
      const distance = position.distanceTo(light.position);
      const reach = THREE.MathUtils.clamp(1 - distance / Math.max(0.1, light.distance), 0, 1);
      const strength = THREE.MathUtils.clamp(light.intensity / Math.max(0.001, light.userData.baseIntensity), 0, 1.25);
      level += reach * reach * strength * 0.55;
    }
    if (flashlightOn) level += 0.45;
    return THREE.MathUtils.clamp(level, 0, 1);
  }

  getPlayerSpawn() {
    return this.playerSpawn.clone();
  }

  getKillerSpawn() {
    return this.killerSpawn.clone();
  }

  getNearestWaypoint(position, filter = null) {
    let nearest = null;
    let bestDistance = Infinity;
    for (const waypoint of this.navigationWaypoints) {
      if (filter && !filter(waypoint)) continue;
      const dy = (waypoint.position.y - position.y) * 1.7;
      const dx = waypoint.position.x - position.x;
      const dz = waypoint.position.z - position.z;
      const distance = dx * dx + dy * dy + dz * dz;
      if (distance < bestDistance) {
        bestDistance = distance;
        nearest = waypoint;
      }
    }
    return nearest;
  }

  update(delta) {
    this.elapsed += delta;
    for (const door of this.doors) door.update(delta);
    for (const light of this.lights) {
      if (!light.userData.flicker) continue;
      const seed = light.userData.flickerSeed;
      const base = light.userData.baseIntensity * (light.userData.powerScale ?? 1);
      const slow = Math.sin(this.elapsed * 2.3 + seed) * 0.035;
      const glitch = Math.sin(this.elapsed * 31 + seed * 3) > 0.975 ? -0.5 : 0;
      light.intensity = Math.max(base * 0.18, base * (1 + slow + glitch));
    }
  }

  reset() {
    this.elapsed = 0;
    for (const door of this.doors) door.reset();
    for (const interactive of this.interactives) {
      if (!this.doors.includes(interactive)) interactive.reset?.();
    }
    this.setPower(false);
  }

  dispose() {
    this.collisionSystem.clear();
    this.traverse((object) => object.geometry?.dispose?.());
    if (this._ownsMaterials) {
      for (const material of Object.values(this.materials)) material?.dispose?.();
    }
    this.removeFromParent();
  }
}

export default House;
