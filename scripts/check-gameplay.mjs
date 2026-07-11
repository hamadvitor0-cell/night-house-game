import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ITEM_DEFINITIONS } from '../src/config.js';
import { Game } from '../src/core/Game.js';
import { Killer } from '../src/enemy/Killer.js';
import { KillerAI, SEARCH } from '../src/enemy/KillerAI.js';
import { DifficultyManager } from '../src/gameplay/DifficultyManager.js';
import { InventoryManager } from '../src/gameplay/InventoryManager.js';
import { ObjectiveManager } from '../src/gameplay/ObjectiveManager.js';
import { isSpawnLocationValid, planItemSpawns } from '../src/gameplay/ItemSpawnPlanner.js';
import { Player } from '../src/player/Player.js';
import { Door } from '../src/world/Door.js';
import { House } from '../src/world/House.js';
import { InteractiveObject } from '../src/world/InteractiveObject.js';

function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

const house = new House();
const itemIds = Object.keys(ITEM_DEFINITIONS);
for (let seed = 1; seed <= 1000; seed += 1) {
  const placements = planItemSpawns({
    itemIds,
    locations: house.itemSpawnLocations,
    difficulty: seed % 3 === 0 ? 'easy' : seed % 3 === 1 ? 'normal' : 'hard',
    random: seededRandom(seed),
  });
  assert.equal(placements.length, itemIds.length);
  assert.equal(new Set(placements.map(({ location }) => location.id)).size, placements.length);
  for (const { itemId, location } of placements) assert.equal(isSpawnLocationValid(itemId, location), true);
  const energyLocation = placements.find(({ itemId }) => itemId === 'energyKey').location;
  assert.notEqual(energyLocation.room, 'energy');
  assert.notEqual(energyLocation.room, 'atticAccess');
}

assert.equal(house.backDoor.isLocked, true, 'A porta dos fundos deve começar trancada.');
const lightsOff = house.lights.reduce((sum, light) => sum + light.intensity, 0);
house.setPower(true);
const lightsOn = house.lights.reduce((sum, light) => sum + light.intensity, 0);
assert.ok(lightsOn > lightsOff * 3, 'Ligar o gerador deve iluminar a casa.');
assert.ok([...house.collisionSystem.colliders.values()].some((collider) => collider.tags.has('floor') && collider.occludes && !collider.blocksMovement));

const difficulty = new DifficultyManager('normal');
const camera = new THREE.PerspectiveCamera();
const player = new Player(camera, { house, settings: { shadows: false } });
player.setSettings(difficulty.getPlayerConfig('hard'));
player.reset(house.getPlayerSpawn());
assert.equal(player.maxBattery, 244.8);
assert.equal(player.battery, player.maxBattery);
assert.equal(player.batteryRatio, 1);

const hideSpot = house.hideSpots[0];
const killer = new Killer({ position: hideSpot.exitPosition });
const killerAI = new KillerAI({ killer, house, player, difficulty: difficulty.getConfig('normal') });
player.enterHideSpot(hideSpot);
assert.equal(killerAI.noteHideSpot(hideSpot, { witnessed: true }), true);
assert.equal(killerAI.state, SEARCH);
assert.equal(killerAI._checkingHideSpot, hideSpot);
assert.equal(killerAI._inspectHideSpot(), true);
assert.equal(killerAI.getSnapshot().captured, true);
player.exitHideSpot();

const inventory = new InventoryManager(4);
const objectives = new ObjectiveManager();
assert.equal(inventory.add({ id: 'energyKey', name: 'Chave da energia' }), true);
assert.equal(objectives.onItemCollected('energyKey'), true);
inventory.remove('energyKey');
assert.equal(inventory.add({ id: 'fuse', name: 'Fusível' }), true);
assert.equal(objectives.onItemCollected('fuse'), true);

const game = Object.create(Game.prototype);
Object.assign(game, {
  inventory,
  objectives,
  player: { hidden: false },
  audio: { playPickup() {}, playGenerator() {}, playDenied() {} },
  noiseSystem: { emitNoise() {} },
  screenEffects: { pulseTracking() {} },
  house: { setPower(value) { this.power = value; } },
  collectibles: new Map(),
  hud: { setHiddenMode() {} },
  _notify() {},
  _handleInteractionResult() {},
});

const panel = new InteractiveObject({ id: 'fusePanel' });
game._interactWith(panel);
assert.equal(objectives.fuseInstalled, true);
assert.equal(inventory.has('fuse'), false);

const generator = new InteractiveObject({ id: 'generator' });
game._interactWith(generator);
assert.equal(objectives.generatorRunning, true);
assert.equal(game.house.power, true);

assert.equal(inventory.add({ id: 'masterKey', name: 'Chave principal' }), true);
assert.equal(objectives.onItemCollected('masterKey'), true);
const frontDoor = new Door({ id: 'frontDoor', locked: true, keyId: 'masterKey', allowEnemy: false });
game._interactWith(frontDoor);
assert.equal(objectives.frontDoorUnlocked, true);
assert.equal(frontDoor.isLocked, false);
assert.equal(inventory.has('masterKey'), false);
assert.equal(objectives.handleWorldAction('escape', { targetId: 'frontExit' }), true);
assert.equal(objectives.escaped, true);

player.dispose();
killer.dispose();
frontDoor.dispose();
house.dispose();
console.log('Night House: 1000 sorteios acessíveis e progressão completa aprovados.');
