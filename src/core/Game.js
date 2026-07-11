import * as THREE from 'three';
import { GAME_CONFIG, ITEM_DEFINITIONS } from '../config.js';
import { GameLoop } from './GameLoop.js';
import { InputManager } from './InputManager.js';
import { AssetManager } from './AssetManager.js';
import { AudioManager } from './AudioManager.js';
import { SaveManager } from './SaveManager.js';
import { CollisionSystem } from '../world/CollisionSystem.js';
import { House } from '../world/House.js';
import { Player } from '../player/Player.js';
import { PlayerInteraction } from '../player/PlayerInteraction.js';
import { Killer } from '../enemy/Killer.js';
import { KillerAI } from '../enemy/KillerAI.js';
import { NavigationGraph } from '../enemy/NavigationGraph.js';
import { NoiseSystem } from '../gameplay/NoiseSystem.js';
import { InventoryManager } from '../gameplay/InventoryManager.js';
import { ObjectiveManager } from '../gameplay/ObjectiveManager.js';
import { DifficultyManager } from '../gameplay/DifficultyManager.js';
import { planItemSpawns } from '../gameplay/ItemSpawnPlanner.js';
import { PostProcessing } from '../effects/PostProcessing.js';
import { ScreenEffects } from '../effects/ScreenEffects.js';
import { HUD } from '../ui/HUD.js';
import { MainMenu } from '../ui/MainMenu.js';
import { PauseMenu } from '../ui/PauseMenu.js';
import { SettingsMenu } from '../ui/SettingsMenu.js';
import { GameOverScreen } from '../ui/GameOverScreen.js';
import { VictoryScreen } from '../ui/VictoryScreen.js';

const TMP_VECTOR = new THREE.Vector3();
const TMP_DIRECTION = new THREE.Vector3();
const PLAY_STATES = new Set(['playing', 'captured']);

function vectorFrom(value, fallback = new THREE.Vector3()) {
  if (value?.isVector3) return value.clone();
  if (Array.isArray(value)) return new THREE.Vector3(value[0] ?? 0, value[1] ?? 0, value[2] ?? 0);
  if (value && typeof value === 'object') return new THREE.Vector3(value.x ?? 0, value.y ?? 0, value.z ?? 0);
  return fallback.clone();
}

function doorBoolean(door, property, method) {
  const methodValue = door?.[method];
  if (typeof methodValue === 'function') return Boolean(methodValue.call(door));
  if (typeof methodValue === 'boolean') return methodValue;
  const propertyValue = door?.[property];
  return typeof propertyValue === 'function' ? false : Boolean(propertyValue);
}

function interactionId(target) {
  return String(
    target?.itemId
    ?? target?.objectId
    ?? target?.interactionId
    ?? target?.doorId
    ?? target?.gameplayId
    ?? target?.userData?.id
    ?? target?.name
    ?? target?.id
    ?? '',
  );
}

function formatTime(seconds) {
  const total = Math.max(0, Math.floor(seconds || 0));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** Orquestra todos os sistemas do jogo e mantém a cena sempre em estado jogável. */
export class Game {
  constructor(canvas) {
    this.canvas = canvas;
    this.state = 'booting';
    this.previousState = 'menu';
    this.settingsReturnState = 'menu';
    this.difficulty = 'normal';
    this.startedAt = 0;
    this.elapsedBeforeSave = 0;
    this.saveAccumulator = 0;
    this.endingTimer = 0;
    this.menuTime = 0;
    this.hasCapturedPointer = false;
    this.isChasing = false;
    this.collectibles = new Map();
    this.raycastTargets = [];
    this.raycaster = new THREE.Raycaster();
    this.raycaster.far = GAME_CONFIG.player.interactionDistance;
    this.center = new THREE.Vector2(0, 0);
    this.saveManager = new SaveManager();
    this.settings = this.saveManager.loadSettings();
  }

  async initialize() {
    this._createRenderer();
    this._createScene();
    this._createSystems();
    this._createInterface();
    this._wireEvents();
    this._applySettings(this.settings, false);
    await this.assets.preload((progress) => this._setLoadingProgress(progress));

    this._showMainMenu();
    this._resize();
    this.loop = new GameLoop(
      (delta, time) => this._update(delta, time),
      (_delta, time) => this._render(time),
    );
    this.loop.start();
    this.state = 'menu';
    return this;
  }

  _createRenderer() {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.78;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setClearColor(0x040606, 1);
  }

  _createScene() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x040606);
    this.scene.fog = new THREE.FogExp2(0x070a0a, 0.026);
    this.camera = new THREE.PerspectiveCamera(72, 1, 0.045, 90);
    this.camera.rotation.order = 'YXZ';
    this.camera.position.set(-7.4, 6.1, 12.5);
    this.camera.lookAt(-1.5, 4.8, 1.5);
    this.scene.add(this.camera);
  }

  _createSystems() {
    this.assets = new AssetManager();
    this.input = new InputManager(this.canvas);
    this.audio = new AudioManager(this.settings);
    this.noiseSystem = new NoiseSystem();
    this.inventory = new InventoryManager(4);
    this.objectives = new ObjectiveManager();
    this.difficultyManager = new DifficultyManager(this.difficulty);
    this.collisions = new CollisionSystem();

    this.house = new House(this.scene, {
      collisionSystem: this.collisions,
      noiseSystem: this.noiseSystem,
      audioManager: this.audio,
    });
    this.house.build?.();
    if (this.house.group && !this.house.group.parent) this.scene.add(this.house.group);

    this.itemGroup = new THREE.Group();
    this.itemGroup.name = 'Collectibles';
    this.scene.add(this.itemGroup);

    this.player = new Player(this.camera, {
      input: this.input,
      collisionSystem: this.collisions,
      house: this.house,
      noiseSystem: this.noiseSystem,
      audioManager: this.audio,
      settings: this.settings,
    });
    this.playerInteraction = new PlayerInteraction(this.camera, {
      input: this.input,
      player: this.player,
      house: this.house,
      onInteraction: (result, target) => this._handleInteractionResult(result, target),
      onPrompt: (prompt) => this.hud?.setPrompt?.(prompt),
    });

    this.navigation = new NavigationGraph(this.house.navigationWaypoints ?? []);
    this.navigation.updateDoors(this.house.doors ?? []);
    this.killer = new Killer(this.scene, {
      position: this.house.getKillerSpawn?.() ?? new THREE.Vector3(7, 0, -11),
    });
    this.killerAI = new KillerAI({
      killer: this.killer,
      graph: this.navigation,
      house: this.house,
      player: this.player,
      noiseSystem: this.noiseSystem,
      difficulty: this.difficultyManager.getConfig(),
      audioManager: this.audio,
    });

    this.postProcessing = new PostProcessing(this.renderer, { intensity: this.settings.vhsIntensity });
    this.screenEffects = new ScreenEffects({ intensity: this.settings.vhsIntensity });
  }

  _createInterface() {
    this.hud = new HUD();
    this.mainMenu = new MainMenu({ hasSave: this.saveManager.hasProgress(), difficulty: this.difficulty });
    this.pauseMenu = new PauseMenu();
    this.settingsMenu = new SettingsMenu({ settings: this.settings });
    this.gameOverScreen = new GameOverScreen();
    this.victoryScreen = new VictoryScreen();
  }

  _wireEvents() {
    window.addEventListener('resize', () => this._resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'playing') this.pause();
    });

    this.input.addEventListener('pointerlock', (event) => {
      if (event.detail) {
        this.hasCapturedPointer = true;
      } else if (this.state === 'playing' && this.hasCapturedPointer) {
        this.pause();
      }
    });

    this.mainMenu.addEventListener('newgame', (event) => this.startNewGame(event.detail.difficulty));
    this.mainMenu.addEventListener('continue', () => this.continueGame());
    this.mainMenu.addEventListener('settings', () => this._openSettings('menu'));
    this.mainMenu.addEventListener('difficultychange', (event) => {
      this.difficulty = event.detail.difficulty;
    });

    this.pauseMenu.addEventListener('resume', () => this.resume());
    this.pauseMenu.addEventListener('settings', () => this._openSettings('paused'));
    this.pauseMenu.addEventListener('restart', () => this.startNewGame(this.difficulty));
    this.pauseMenu.addEventListener('quit', () => {
      this._saveProgress();
      this._showMainMenu();
    });

    this.settingsMenu.addEventListener('preview', (event) => this._applySettings(event.detail.settings, false));
    this.settingsMenu.addEventListener('save', (event) => this._applySettings(event.detail.settings, true));
    this.settingsMenu.addEventListener('back', () => this._closeSettings());

    this.gameOverScreen.addEventListener('retry', () => this.startNewGame(this.difficulty));
    this.gameOverScreen.addEventListener('menu', () => this._showMainMenu());
    this.victoryScreen.addEventListener('retry', () => this.startNewGame(this.difficulty));
    this.victoryScreen.addEventListener('menu', () => this._showMainMenu());

    this.inventory.addEventListener('change', (event) => this._syncInventory(event.detail));
    this.inventory.addEventListener('message', (event) => this._notify(event.detail.text, event.detail.level));
    this.objectives.addEventListener('update', (event) => this._syncObjectives(event.detail));
    this.objectives.addEventListener('message', (event) => this._notify(event.detail.text, event.detail.level));
    this.objectives.addEventListener('victory', () => this._beginVictory());

    this.player.addEventListener('hide', (event) => {
      const witnessed = this.killerAI.state === 'CHASE' || (this.killerAI.vision?.detection ?? 0) >= 0.35;
      this.killerAI.noteHideSpot?.(event.detail?.hideSpot, { witnessed });
    });

    for (const eventName of ['chase', 'chasechange']) {
      this.killerAI.addEventListener?.(eventName, (event) => {
        const active = typeof event.detail === 'boolean'
          ? event.detail
          : event.detail?.active ?? event.detail?.chasing ?? true;
        this._setChase(active);
      });
    }
    this.killerAI.addEventListener?.('statechange', (event) => {
      const state = event.detail?.state ?? event.detail?.to ?? event.detail;
      this._setChase(String(state).toUpperCase() === 'CHASE');
    });
    this.killerAI.addEventListener?.('capture', () => this._beginCapture());
  }

  async startNewGame(difficulty = 'normal') {
    const audioPromise = this.audio.initialize();
    this.input.enabled = true;
    this.input.lockPointer();
    this._showLoading(true);

    this.difficulty = difficulty;
    const difficultyConfig = this.difficultyManager.setDifficulty(difficulty);
    this.mainMenu.setDifficulty(difficulty);
    this.objectives.reset();
    this.inventory.reset();
    this.noiseSystem.clear();
    this.house.reset?.();
    this.navigation.updateDoors(this.house.doors ?? []);
    this._spawnCollectibles();

    const playerSpawn = this.house.getPlayerSpawn?.() ?? new THREE.Vector3(-7, GAME_CONFIG.floorHeight, -9);
    this.player.setSettings?.({ ...this.settings, ...difficultyConfig.player });
    this.player.reset?.(playerSpawn);
    this.player.setEnabled?.(true);

    const killerSpawn = this.house.getKillerSpawn?.() ?? new THREE.Vector3(7, 0, -11);
    this.killer.reset?.(killerSpawn);
    this.killer.visible = true;
    this.killerAI.reset?.(killerSpawn);
    this.killerAI.setDifficulty?.(difficultyConfig);
    this.killerAI.enabled = true;

    this.startedAt = performance.now() / 1000;
    this.elapsedBeforeSave = 0;
    this.saveAccumulator = 0;
    this.endingTimer = 0;
    this.hasCapturedPointer = false;
    this._setChase(false);
    this._hideAllScreens();
    this.hud.show();
    this._syncObjectives({ current: this.objectives.getCurrentObjective(), steps: this.objectives.getSteps() });
    this._syncInventory(this.inventory.serialize());
    this.state = 'playing';
    this._showLoading(false);
    await audioPromise;
    this.audio.startAmbient();
  }

  async continueGame() {
    const progress = this.saveManager.loadProgress();
    if (!progress) {
      this._notify('Nenhuma gravação válida foi encontrada.', 'warning');
      return;
    }
    await this.startNewGame(progress.difficulty ?? 'normal');
    this.objectives.restore(progress.objectives);
    this.inventory.restore(progress.inventory);
    this._restoreCollectibles(progress.collectibles, progress.version);
    this.elapsedBeforeSave = Math.max(0, Number(progress.elapsed) || 0);
    this.startedAt = performance.now() / 1000;

    const playerState = progress.player;
    if (this.player.restore && playerState) this.player.restore(playerState);
    else if (playerState?.position) {
      this.player.reset?.(vectorFrom(playerState.position));
      if ('battery' in this.player && Number.isFinite(playerState.battery)) this.player.battery = playerState.battery;
    }
    this.hud.setHiddenMode(Boolean(this.player.hidden));
    this._restoreDoors(progress.doors);
    this.house.setPower?.(Boolean(this.objectives.generatorRunning));
    if (progress.killer) this.killerAI.restore?.(progress.killer);
    this._setChase(this.killerAI.state === 'CHASE');
    this._notify('Gravação recuperada.', 'objective');
  }

  pause() {
    if (this.state !== 'playing') return;
    this.elapsedBeforeSave = this._getElapsed();
    this.startedAt = 0;
    this._saveProgress();
    this.state = 'paused';
    this.input.enabled = false;
    this.player.setEnabled?.(false);
    this.input.unlockPointer();
    this.pauseMenu.show();
    this.audio.suspend();
  }

  async resume() {
    if (this.state !== 'paused') return;
    this.pauseMenu.hide();
    this.state = 'playing';
    this.startedAt = performance.now() / 1000;
    this.input.enabled = true;
    this.player.setEnabled?.(true);
    this.input.lockPointer();
    await this.audio.resume();
  }

  _openSettings(returnState) {
    this.settingsReturnState = returnState;
    this.mainMenu.hide();
    this.pauseMenu.hide();
    this.settingsMenu.load(this.settings);
    this.settingsMenu.show();
  }

  _closeSettings() {
    this.settingsMenu.hide();
    if (this.settingsReturnState === 'paused') this.pauseMenu.show();
    else this.mainMenu.show();
  }

  _showMainMenu() {
    if (PLAY_STATES.has(this.state) || this.state === 'paused') this._saveProgress();
    this.state = 'menu';
    this.input.enabled = false;
    this.input.unlockPointer();
    this.player?.setEnabled?.(false);
    if (this.killerAI) this.killerAI.enabled = false;
    this._setChase(false);
    this.audio?.stopAmbient();
    this.hud?.hide();
    this.pauseMenu?.hide();
    this.settingsMenu?.hide();
    this.gameOverScreen?.hide();
    this.victoryScreen?.hide();
    this.mainMenu?.setContinueEnabled(this.saveManager.hasProgress());
    this.mainMenu?.show();
    this._setMenuCamera(0);
  }

  _hideAllScreens() {
    this.mainMenu.hide();
    this.mainMenu.hideCredits?.({ showMenu: false });
    this.pauseMenu.hide();
    this.settingsMenu.hide();
    this.gameOverScreen.hide();
    this.victoryScreen.hide();
  }

  _applySettings(nextSettings, persist) {
    this.settings = { ...this.settings, ...nextSettings };
    const quality = GAME_CONFIG.graphics[this.settings.quality] ?? GAME_CONFIG.graphics.medium;
    const ratio = Math.min(window.devicePixelRatio || 1, quality.pixelRatio);
    this.renderer.setPixelRatio(ratio);
    this.renderer.shadowMap.enabled = Boolean(this.settings.shadows && quality.shadows);
    this.audio.setVolumes(this.settings);
    this.player?.setSettings?.(this.settings);
    this.postProcessing?.setIntensity(this.settings.vhsIntensity);
    this.screenEffects?.applySettings(this.settings);
    this._resize();
    if (persist) this.saveManager.saveSettings(this.settings);
  }

  _update(delta, time) {
    if (this.state === 'menu' || this.state === 'booting') {
      this.house?.update?.(delta, time);
      this._animateCollectibles(delta, time);
      this.menuTime += delta;
      this._setMenuCamera(this.menuTime);
      this.input?.endFrame?.();
      return;
    }
    if (this.state === 'paused' || this.state === 'settings') {
      this.input?.endFrame?.();
      return;
    }
    if (this.state === 'captured' || this.state === 'victory') {
      this.house?.update?.(delta, time);
      this._animateCollectibles(delta, time);
      this._updateEnding(delta);
      this.input?.endFrame?.();
      return;
    }
    if (this.state !== 'playing') return;

    this.house?.update?.(delta, time);
    this.noiseSystem?.update?.(delta);
    this._animateCollectibles(delta, time);
    this._handleActionInput();
    this.player.update?.(delta);
    this.killerAI.update?.(delta, time);
    this.navigation.updateDoors(this.house.doors ?? []);
    this._updateHUD();
    this._checkEscape();

    this.saveAccumulator += delta;
    if (this.saveAccumulator >= 12) {
      this.saveAccumulator = 0;
      this._saveProgress();
    }
    if (this.isChasing) this.audio.playHeartbeat(0.82);
    this.input.endFrame();
  }

  _handleActionInput() {
    if (this.input.consume('Escape')) {
      this.pause();
      return;
    }
    if (this.input.consume('Tab')) this.hud.toggleObjectives();
    for (let index = 0; index < 4; index += 1) {
      if (this.input.consume(`Digit${index + 1}`)) this.inventory.select(index);
    }
    if (this.input.consume('KeyQ')) this._dropSelectedItem();
    if (this.input.consume('KeyF')) {
      const changed = this.player.toggleFlashlight?.();
      if (changed === false) this._notify('A bateria da lanterna acabou.', 'warning');
    }
    const target = this._findInteractiveTarget();
    const prompt = this._promptFor(target).replace(/^\s*E\s*[—–-]?\s*/i, '');
    this.hud.setPrompt(prompt);
    if (this.input.consume('KeyE')) this._interactWith(target);
  }

  _findInteractiveTarget() {
    if (this.player.hidden && this.player.currentHideSpot) return this.player.currentHideSpot;
    this.raycaster.setFromCamera(this.center, this.camera);
    const roots = [this.house.group, this.itemGroup].filter(Boolean);
    const hits = this.raycaster.intersectObjects(roots, true);
    for (const hit of hits) {
      if (hit.distance > GAME_CONFIG.player.interactionDistance) break;
      let object = hit.object;
      while (object) {
        if (object.userData?.interactive) return object.userData.interactive;
        object = object.parent;
      }
      if (hit.object.userData?.ignoreInteractionRay !== true) break;
    }
    return null;
  }

  _promptFor(target) {
    if (!target) return '';
    if (this.player.hidden) return 'E  SAIR DO ESCONDERIJO';
    const context = this._interactionContext(target);
    const prompt = target.getPrompt?.(context) ?? target.interactionPrompt ?? target.prompt;
    if (typeof prompt === 'string') return prompt;
    const id = interactionId(target);
    if (ITEM_DEFINITIONS[id]) return `E  PEGAR ${ITEM_DEFINITIONS[id].shortName.toUpperCase()}`;
    if (/door/i.test(target.constructor?.name ?? '')) return `E  ${doorBoolean(target, 'open', 'isOpen') ? 'FECHAR' : 'ABRIR'}`;
    return 'E  INTERAGIR';
  }

  _interactWith(target) {
    if (!target) return;
    const id = interactionId(target);
    if (this.collectibles.has(id)) {
      this._collectItem(id);
      return;
    }
    if (this.player.hidden) {
      this.player.exitHideSpot?.();
      this.hud.setHiddenMode(false);
      this._notify('Você saiu do esconderijo.', 'info');
      return;
    }
    if (/hidespot/i.test(target.constructor?.name ?? '') || target.type === 'hideSpot' || target.kind === 'hideSpot') {
      const entered = this.player.enterHideSpot?.(target);
      if (entered !== false) {
        this.hud.setHiddenMode(true);
        this._notify('Fique quieto.', 'warning');
      }
      return;
    }

    if (id === 'fusePanel') {
      if (!this.inventory.has('fuse') || !this.objectives.canUse('fuse', id)) {
        return this._deny('Você precisa do fusível certo.');
      }
      if (this.objectives.handleWorldAction('installFuse', { targetId: id, itemId: 'fuse' })) {
        this.inventory.remove('fuse');
        target.setActive?.(true);
        this.audio.playPickup();
      }
      return;
    }
    if (id === 'generator') {
      if (!this.objectives.handleWorldAction('startGenerator', { targetId: id })) return this._deny('O gerador não responde.');
      target.setActive?.(true);
      this.house.setPower?.(true);
      this.audio.playGenerator(true);
      this.noiseSystem.emitNoise(this._targetPosition(target), GAME_CONFIG.noise.generator, 'generator', 5);
      this.screenEffects.pulseTracking();
      return;
    }

    if (id === 'energyDoor' && doorBoolean(target, 'locked', 'isLocked')) {
      if (!this.inventory.has('energyKey')) return this._deny('A porta exige uma chave pequena e enferrujada.');
      target.unlock?.('energyKey');
      this.inventory.remove('energyKey');
      this._notify('A chave girou na fechadura.', 'objective');
    }
    if (id === 'frontDoor' && !this.objectives.frontDoorUnlocked) {
      if (!this.objectives.canUnlock(id, 'masterKey') || !this.inventory.has('masterKey')) {
        return this._deny('A porta principal continua trancada.');
      }
      if (this.objectives.handleWorldAction('unlock', { targetId: id, itemId: 'masterKey' })) {
        if (doorBoolean(target, 'locked', 'isLocked')) target.unlock?.('masterKey');
        this.inventory.remove('masterKey');
      }
    }

    const result = target.interact?.(this._interactionContext(target));
    if (result?.then) result.then((value) => this._handleInteractionResult(value, target));
    else this._handleInteractionResult(result, target);
  }

  _interactionContext(target) {
    return {
      game: this,
      target,
      player: this.player,
      inventory: this.inventory,
      objectives: this.objectives,
      objectiveManager: this.objectives,
      noiseSystem: this.noiseSystem,
      audioManager: this.audio,
      hasItem: (id) => this.inventory.has(id),
      selectedItem: this.inventory.selectedItem,
    };
  }

  _handleInteractionResult(result, target) {
    if (!result) return;
    if (typeof result === 'string') {
      this._notify(result);
      return;
    }
    const action = result.action ?? result.type;
    if (action === 'pickup' && result.itemId) this._collectItem(result.itemId);
    if (action === 'enterHide' || action === 'hide') {
      this.player.enterHideSpot?.(target);
      this.hud.setHiddenMode(true);
    }
    if (action === 'exitHide') {
      this.player.exitHideSpot?.();
      this.hud.setHiddenMode(false);
    }
    if (result.message || result.text) this._notify(result.message ?? result.text, result.level);
    if (result.denied || result.locked) this.audio.playDenied();
  }

  _collectItem(id) {
    const collectible = this.collectibles.get(id);
    if (!collectible || collectible.collected) return false;
    const definition = ITEM_DEFINITIONS[id];
    if (!definition) return false;

    if (definition.optional) {
      if (!this.objectives.onItemCollected(id)) return false;
    } else {
      if (!this.inventory.add({ id, name: definition.name, shortName: definition.shortName })) return false;
      if (!this.objectives.onItemCollected(id)) {
        this.inventory.remove(id);
        return false;
      }
    }
    collectible.collected = true;
    collectible.object.visible = false;
    this.audio.playPickup();
    this._notify(`${definition.name} coletada.`, definition.optional ? 'secret' : 'objective');
    return true;
  }

  _dropSelectedItem() {
    const dropped = this.inventory.dropSelected();
    if (!dropped) return;
    const collectible = this.collectibles.get(dropped.id);
    if (!collectible) return;
    const position = this._getPlayerFeet();
    this.camera.getWorldDirection(TMP_DIRECTION);
    position.addScaledVector(TMP_DIRECTION.setY(0).normalize(), 0.9);
    position.y = (this.house.getGroundHeightAt?.(position.x, position.z, position.y) ?? position.y) + 0.55;
    collectible.object.position.copy(position);
    collectible.baseY = position.y;
    collectible.object.visible = true;
    collectible.collected = false;
    this.noiseSystem.emitNoise(position, GAME_CONFIG.noise.droppedItem, 'dropped-item', 1.5);
    this._notify(`${dropped.name} foi deixado no chão.`, 'info');
  }

  _spawnCollectibles() {
    for (const existing of this.collectibles.values()) {
      existing.object.removeFromParent();
      existing.object.traverse?.((child) => {
        child.geometry?.dispose?.();
        child.material?.dispose?.();
      });
    }
    this.collectibles.clear();
    const ids = Object.keys(ITEM_DEFINITIONS);
    const placements = planItemSpawns({
      itemIds: ids,
      locations: this.house.itemSpawnLocations ?? [],
      difficulty: this.difficulty,
    });
    placements.forEach(({ itemId: id, location }, index) => {
      const fallback = new THREE.Vector3(-8 + index * 2.5, index < 3 ? 0.65 : 4.8, -8 + (index % 3) * 6);
      const position = vectorFrom(location?.position ?? location, fallback);
      if (Math.abs(position.y) < 0.05 || Math.abs(position.y - GAME_CONFIG.floorHeight) < 0.05) position.y += 0.58;
      const collectible = this._createCollectible(id, position);
      this.collectibles.set(id, collectible);
      this.itemGroup.add(collectible.object);
    });
  }

  _createCollectible(id, position) {
    const definition = ITEM_DEFINITIONS[id];
    const group = new THREE.Group();
    group.name = `Collectible:${id}`;
    group.position.copy(position);
    const material = new THREE.MeshStandardMaterial({
      color: definition.color,
      roughness: 0.64,
      metalness: id.toLowerCase().includes('key') ? 0.65 : 0.08,
      emissive: definition.color,
      emissiveIntensity: 0.035,
    });
    const dark = new THREE.MeshStandardMaterial({ color: 0x161918, roughness: 0.9 });

    if (id.toLowerCase().includes('key')) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.035, 6, 10), material);
      ring.rotation.x = Math.PI / 2;
      const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.06, 0.36), material);
      shaft.position.z = 0.24;
      const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.06, 0.1), material);
      tooth.position.set(0.04, 0, 0.39);
      group.add(ring, shaft, tooth);
    } else if (id === 'fuse') {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.35, 8), material);
      body.rotation.z = Math.PI / 2;
      const capA = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.08, 8), dark);
      capA.rotation.z = Math.PI / 2;
      capA.position.x = -0.2;
      const capB = capA.clone();
      capB.position.x = 0.2;
      group.add(body, capA, capB);
    } else if (id === 'vhsTape') {
      const tape = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.12, 0.34), material);
      const label = new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.125, 0.16), new THREE.MeshStandardMaterial({ color: 0xb4aa8b, roughness: 1 }));
      group.add(tape, label);
    } else {
      const paper = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.025, 0.5), material);
      paper.rotation.y = id === 'photograph' ? -0.08 : 0.09;
      group.add(paper);
    }
    group.traverse((object) => {
      if (object.isMesh) {
        object.castShadow = true;
        object.receiveShadow = true;
      }
    });
    const target = {
      id,
      itemId: id,
      kind: 'collectible',
      object: group,
      prompt: `E  PEGAR ${definition.shortName.toUpperCase()}`,
      get position() { return group.position; },
    };
    group.userData.interactive = target;
    return { id, object: group, target, collected: false, baseY: position.y, phase: Math.random() * Math.PI * 2 };
  }

  _animateCollectibles(_delta, time) {
    for (const collectible of this.collectibles.values()) {
      if (collectible.collected) continue;
      collectible.object.position.y = collectible.baseY + Math.sin(time * 1.35 + collectible.phase) * 0.035;
      collectible.object.rotation.y += 0.0035;
    }
  }

  _restoreCollectibles(saved = [], saveVersion = 1) {
    const states = new Map((saved ?? []).map((item) => [item.id, item]));
    for (const [id, collectible] of this.collectibles) {
      const state = states.get(id);
      if (!state) continue;
      collectible.collected = Boolean(state.collected);
      collectible.object.visible = !collectible.collected;
      if (Number(saveVersion) >= 2 && state.position) collectible.object.position.fromArray(state.position);
      collectible.baseY = collectible.object.position.y;
    }
  }

  _restoreDoors(saved = []) {
    const states = new Map((saved ?? []).map((door) => [String(door.id), door]));
    for (const door of this.house.doors ?? []) {
      const id = interactionId(door);
      if (id === 'backDoor') {
        door.close?.(false);
        door.setLocked?.(true);
        continue;
      }
      const state = states.get(id) ?? states.get(String(door.id));
      if (!state) continue;
      if (!state.locked) door.unlock?.();
      if (typeof door.setOpen === 'function') door.setOpen(state.open, true);
      else if (state.open) door.open?.(false);
      else door.close?.(false);
    }
  }

  _saveProgress() {
    if (!this.player || !['playing', 'paused'].includes(this.state)) return;
    const elapsed = this._getElapsed();
    const playerState = this.player.serialize?.() ?? {
      position: this._getPlayerFeet().toArray(),
      battery: this.player.battery,
    };
    this.saveManager.saveProgress({
      version: 2,
      difficulty: this.difficulty,
      elapsed,
      player: playerState,
      killer: this.killerAI.serialize?.(),
      inventory: this.inventory.serialize(),
      objectives: this.objectives.serialize(),
      collectibles: [...this.collectibles.values()].map((item) => ({
        id: item.id,
        collected: item.collected,
        position: item.object.position.toArray(),
      })),
      doors: (this.house.doors ?? []).map((door) => ({
        id: interactionId(door),
        open: doorBoolean(door, 'open', 'isOpen'),
        locked: doorBoolean(door, 'locked', 'isLocked'),
      })),
    });
    this.mainMenu.setContinueEnabled(true);
  }

  _syncObjectives(detail = {}) {
    const current = detail.current ?? this.objectives.getCurrentObjective();
    const steps = detail.steps ?? this.objectives.getSteps();
    this.hud.setObjective(current?.title ?? 'Escape da casa');
    this.hud.setObjectives(steps);
  }

  _syncInventory(detail = {}) {
    const slots = Array.isArray(detail) ? detail : detail.slots ?? detail.items ?? [];
    const selectedIndex = Number.isInteger(detail.selectedIndex)
      ? detail.selectedIndex
      : this.inventory.selectedIndex;
    this.hud.setInventory(slots, selectedIndex);
  }

  _updateHUD() {
    const battery = Number.isFinite(this.player.batteryRatio)
      ? this.player.batteryRatio
      : Number.isFinite(this.player.battery)
        ? this.player.battery
        : Number.isFinite(this.player.flashlightBattery)
          ? this.player.flashlightBattery
          : 1;
    this.hud.setBattery(battery, this.player.flashlightOn);
    this.hud.setChase(this.isChasing);
  }

  _checkEscape() {
    if (!this.objectives.frontDoorUnlocked) return;
    const feet = this._getPlayerFeet();
    const exit = this.house.escapePosition
      ? vectorFrom(this.house.escapePosition)
      : this.house.escapeTrigger?.getWorldPosition?.(new THREE.Vector3()) ?? new THREE.Vector3(0, 0, 16.75);
    const horizontalDistance = Math.hypot(feet.x - exit.x, feet.z - exit.z);
    if (horizontalDistance < 1.7 || (feet.z > 16.65 && Math.abs(feet.x - exit.x) < 2.2)) {
      this.objectives.handleWorldAction('escape', { targetId: 'frontExit' });
    }
  }

  _beginCapture() {
    if (this.state !== 'playing') return;
    this.state = 'captured';
    this.endingTimer = 1.2;
    this.killerAI.enabled = false;
    this.player.setEnabled?.(false);
    this.input.enabled = false;
    this.input.unlockPointer();
    this._setChase(false);
    this.screenEffects.pulseCapture();
    this.postProcessing.setChase(true, 1);
    this.audio.playCapture();
    this.saveManager.clearProgress();
  }

  _beginVictory() {
    if (this.state !== 'playing') return;
    this.state = 'victory';
    this.endingTimer = 1.45;
    this.killerAI.enabled = false;
    this.player.setEnabled?.(false);
    this.input.enabled = false;
    this.input.unlockPointer();
    this._setChase(false);
    this.audio.playVictory();
    this.saveManager.clearProgress();
  }

  _updateEnding(delta) {
    this.endingTimer -= delta;
    if (this.state === 'captured') {
      const feet = this._getPlayerFeet();
      this.killer.position.lerp(feet, Math.min(1, delta * 1.8));
    }
    if (this.endingTimer > 0) return;
    if (this.state === 'captured') {
      this.state = 'gameover';
      this.hud.hide();
      this.postProcessing.setChase(false);
      this.gameOverScreen.show();
    } else if (this.state === 'victory') {
      const elapsed = this._getElapsed();
      const best = this.saveManager.recordVictory(this.difficulty, elapsed);
      const optionalCount = this.objectives.optionalCollected?.size ?? 0;
      this.hud.hide();
      this.victoryScreen.show({
        time: elapsed,
        bestTime: best,
        optionalFound: optionalCount,
        optionalTotal: 3,
        summary: `Tempo ${formatTime(elapsed)} • Segredos ${optionalCount}/3`,
      });
    }
  }

  _setChase(active) {
    const next = Boolean(active);
    if (next === this.isChasing) return;
    this.isChasing = next;
    this.audio?.setChase(next);
    this.screenEffects?.setChase(next);
    this.postProcessing?.setChase(next, next ? 0.82 : 0);
    this.hud?.setChase(next);
  }

  _deny(message) {
    this.audio.playDenied();
    this._notify(message, 'warning');
    return false;
  }

  _notify(message, level = 'info') {
    if (message) this.hud?.notify?.(message, level);
  }

  _targetPosition(target) {
    if (target.position?.isVector3) return target.position;
    if (target.object3D?.getWorldPosition) return target.object3D.getWorldPosition(new THREE.Vector3());
    if (target.object?.getWorldPosition) return target.object.getWorldPosition(new THREE.Vector3());
    if (target.mesh?.getWorldPosition) return target.mesh.getWorldPosition(new THREE.Vector3());
    return this._getPlayerFeet();
  }

  _getPlayerFeet() {
    if (this.player.feetPosition?.isVector3) return this.player.feetPosition.clone();
    if (this.player.position?.isVector3) return this.player.position.clone();
    const ground = this.house.getGroundHeightAt?.(this.camera.position.x, this.camera.position.z) ?? 0;
    return TMP_VECTOR.set(this.camera.position.x, ground, this.camera.position.z).clone();
  }

  _getElapsed() {
    if (!this.startedAt) return this.elapsedBeforeSave;
    return this.elapsedBeforeSave + Math.max(0, performance.now() / 1000 - this.startedAt);
  }

  _setMenuCamera(time) {
    const sway = Math.sin(time * 0.11);
    this.camera.position.set(-7.4 + sway * 0.35, 6.05 + Math.sin(time * 0.17) * 0.08, 12.5);
    this.camera.lookAt(-1.4, 4.75, 1.2 + sway * 0.6);
  }

  _showLoading(show) {
    document.querySelector('#loading-screen')?.classList.toggle('is-hidden', !show);
  }

  _setLoadingProgress(progress) {
    const fill = document.querySelector('#loading-progress');
    if (fill) fill.style.width = `${Math.round(Math.max(0, Math.min(1, progress)) * 100)}%`;
  }

  _resize() {
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    this.postProcessing?.resize(width, height, this.renderer.getPixelRatio());
  }

  _render(time) {
    this.postProcessing?.render(this.scene, this.camera, time) ?? this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.loop?.stop();
    this.postProcessing?.dispose();
    this.screenEffects?.dispose();
    this.audio?.dispose();
    this.killer?.dispose();
    this.renderer?.dispose();
  }
}

export default Game;
