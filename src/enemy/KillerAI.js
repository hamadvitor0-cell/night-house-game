import * as THREE from 'three';
import { GAME_CONFIG } from '../config.js';
import { NavigationGraph } from './NavigationGraph.js';
import { KillerVision } from './KillerVision.js';
import { KillerHearing } from './KillerHearing.js';

export const PATROL = 'PATROL';
export const IDLE = 'IDLE';
export const INVESTIGATE = 'INVESTIGATE';
export const ALERT = 'ALERT';
export const CHASE = 'CHASE';
export const SEARCH = 'SEARCH';
export const RETURN = 'RETURN';

export const KILLER_STATES = Object.freeze({ PATROL, IDLE, INVESTIGATE, ALERT, CHASE, SEARCH, RETURN });
const VALID_STATES = new Set(Object.values(KILLER_STATES));

function customEvent(type, detail) {
  if (typeof CustomEvent === 'function') return new CustomEvent(type, { detail });
  const event = new Event(type);
  Object.defineProperty(event, 'detail', { value: detail });
  return event;
}

function vectorFrom(value, fallback = null) {
  if (value?.isVector3) return value.clone();
  if (Array.isArray(value)) return new THREE.Vector3(value[0] ?? 0, value[1] ?? 0, value[2] ?? 0);
  if (value?.position) return vectorFrom(value.position, fallback);
  if (value && typeof value === 'object') return new THREE.Vector3(value.x ?? 0, value.y ?? 0, value.z ?? 0);
  return fallback?.clone?.() ?? new THREE.Vector3();
}

function stateBoolean(object, property, method) {
  if (typeof object?.[method] === 'function') return Boolean(object[method]());
  if (object?.[method] != null) return Boolean(object[method]);
  if (object?.[property] != null && typeof object[property] !== 'function') return Boolean(object[property]);
  return false;
}

/**
 * Controlador completo do assassino.
 *
 * Constructor recomendado:
 *   new KillerAI({ killer, graph, house, player, noiseSystem, difficulty, audioManager })
 *
 * `graph` aceita NavigationGraph, array de waypoints ou um objeto House com
 * `navigationWaypoints`. Dependências de colisão, portas e áudio são opcionais.
 */
export class KillerAI extends EventTarget {
  constructor(options = {}, graph, house, player, noiseSystem, difficulty, audioManager) {
    super();
    if (options?.isObject3D) {
      options = { killer: options, graph, house, player, noiseSystem, difficulty, audioManager };
    }

    this.killer = options.killer;
    this.house = options.house;
    this.player = options.player;
    this.noiseSystem = options.noiseSystem;
    this.audioManager = options.audioManager;
    this.enabled = options.enabled !== false;
    this.graph = options.graph instanceof NavigationGraph
      ? options.graph
      : new NavigationGraph(options.graph ?? this.house?.navigationWaypoints ?? []);

    const suppliedDifficulty = options.difficulty?.killer ?? options.difficulty ?? {};
    this.config = {
      ...GAME_CONFIG.killer,
      ...suppliedDifficulty,
      ...(options.config ?? {}),
    };
    this.thinkInterval = options.thinkInterval ?? 0.12;
    this.repathInterval = options.repathInterval ?? 0.34;
    this.arrivalDistance = options.arrivalDistance ?? 0.3;
    this.vision = options.vision ?? new KillerVision({
      killer: this.killer,
      house: this.house,
      player: this.player,
      difficulty: this.config,
    });
    this.hearing = options.hearing ?? new KillerHearing({
      killer: this.killer,
      noiseSystem: this.noiseSystem,
      difficulty: this.config,
    });

    this.state = VALID_STATES.has(options.initialState) ? options.initialState : PATROL;
    this.previousState = null;
    this.stateTime = 0;
    this.totalTime = 0;
    this.lastKnownPosition = null;
    this.targetPosition = null;
    this.currentPath = [];
    this.pathIndex = 0;
    this._thinkElapsed = this.thinkInterval;
    this._repathElapsed = this.repathInterval;
    this._timeSinceSeen = Infinity;
    this._idleDuration = 1.2;
    this._captured = false;
    this._disposed = false;
    this._stuckTime = 0;
    this._stuckAttempts = 0;
    this._lastProgressPosition = vectorFrom(this.killer?.position);
    this._searchVisits = new Set();
    this._suspectedHideSpot = null;
    this._checkingHideSpot = null;
    this._patrolNodes = this.graph.waypoints.filter((node) => !/door|stairs?|escada/i.test(`${node.type} ${node.area}`));
    if (!this._patrolNodes.length) this._patrolNodes = this.graph.waypoints;
    this._homeWaypoint = this.graph.nearest(this.killer?.position ?? new THREE.Vector3());
    this._lastPatrolId = this._homeWaypoint?.id ?? null;
    this.graph.updateDoors(this.house);
    if (this.state === PATROL) this._choosePatrolDestination();
  }

  update(delta) {
    if (!this.enabled || this._disposed || !this.killer) return this.getSnapshot();
    const dt = Math.min(0.2, Math.max(0, Number(delta) || 0));
    if (dt === 0) return this.getSnapshot();
    this.totalTime += dt;
    this.stateTime += dt;
    this._thinkElapsed += dt;
    this._repathElapsed += dt;

    const vision = this.vision.update(dt, this.player);
    if (vision.visible) {
      this.lastKnownPosition = vision.position.clone();
      this._timeSinceSeen = 0;
    } else {
      this._timeSinceSeen += dt;
    }

    let heard = null;
    if (this._thinkElapsed >= this.thinkInterval) {
      this._thinkElapsed %= this.thinkInterval;
      this.graph.updateDoors(this.house);
      heard = this.hearing.update(this.thinkInterval);
      this._think(vision, heard);
    }

    const before = this.killer.position.clone();
    const speed = this._speedForState();
    if (speed > 0) this._followPath(dt, speed);
    const actualSpeed = before.distanceTo(this.killer.position) / dt;
    this.killer.update?.(dt, { speed: actualSpeed, state: this.state, direction: this.killer.direction });
    this._updateUnstuck(dt, speed > 0);
    this._checkCapture(vision);

    return this.getSnapshot({ vision, heard });
  }

  setState(nextState, context = {}) {
    const next = String(nextState).toUpperCase();
    if (!VALID_STATES.has(next) || next === this.state) return false;
    const from = this.state;
    this.previousState = from;
    this.state = next;
    this.stateTime = 0;
    this._stuckTime = 0;
    this._stuckAttempts = 0;

    if (context.position) {
      this.targetPosition = vectorFrom(context.position);
      if ([INVESTIGATE, ALERT, SEARCH, CHASE].includes(next)) this.lastKnownPosition = this.targetPosition.clone();
    }

    if (next === PATROL) {
      this._choosePatrolDestination();
    } else if (next === IDLE) {
      this.clearPath();
      this._idleDuration = context.duration ?? 1.05 + Math.random() * 1.7;
    } else if (next === INVESTIGATE) {
      this._setDestination(this.targetPosition ?? this.lastKnownPosition, true);
    } else if (next === ALERT) {
      this.clearPath();
    } else if (next === CHASE) {
      this._repathElapsed = this.repathInterval;
      this._timeSinceSeen = 0;
      this._playAudio(['playStinger', 'playSfx', 'play'], 'chase');
    } else if (next === SEARCH) {
      this._searchVisits.clear();
      this._chooseSearchDestination(true);
    } else if (next === RETURN) {
      this._setDestination(this._homeWaypoint?.position ?? this._choosePatrolNode()?.position, true);
    }

    const detail = {
      from,
      to: next,
      previousState: from,
      state: next,
      reason: context.reason ?? null,
      position: this.killer.position.clone(),
      lastKnownPosition: this.lastKnownPosition?.clone() ?? null,
    };
    this.dispatchEvent(customEvent('statechange', detail));
    if (next === CHASE) this.dispatchEvent(customEvent('chase', { ...detail, active: true }));
    else if (from === CHASE) this.dispatchEvent(customEvent('chase', { ...detail, active: false }));
    return true;
  }

  clearPath() {
    this.currentPath = [];
    this.pathIndex = 0;
    this.targetPosition = null;
  }

  setDifficulty(config = {}) {
    const adjusted = config.killer ?? config;
    this.config = { ...GAME_CONFIG.killer, ...adjusted };
    this.vision.setDifficulty?.(this.config);
    this.hearing.setDifficulty?.(this.config);
    return this.config;
  }

  setEnabled(enabled = true) {
    this.enabled = Boolean(enabled);
    return this.enabled;
  }

  noteHideSpot(hideSpot, { witnessed = false } = {}) {
    if (!hideSpot || !witnessed) return false;
    this._suspectedHideSpot = hideSpot;
    const position = vectorFrom(hideSpot.exitPosition ?? hideSpot.enterPosition ?? hideSpot.position);
    this.lastKnownPosition = position.clone();
    this.setState(SEARCH, { position, reason: 'player-entered-hide-spot' });
    return true;
  }

  reset(position, direction) {
    this.killer?.reset?.(position, direction);
    if (position && !this.killer?.reset) this.killer.position.copy(vectorFrom(position));
    this.vision.reset();
    this.hearing.reset();
    this.previousState = null;
    this.state = PATROL;
    this.stateTime = 0;
    this.totalTime = 0;
    this.lastKnownPosition = null;
    this.targetPosition = null;
    this.currentPath = [];
    this.pathIndex = 0;
    this._captured = false;
    this._thinkElapsed = this.thinkInterval;
    this._repathElapsed = this.repathInterval;
    this._timeSinceSeen = Infinity;
    this._stuckTime = 0;
    this._stuckAttempts = 0;
    this._suspectedHideSpot = null;
    this._checkingHideSpot = null;
    this._lastProgressPosition.copy(this.killer?.position ?? new THREE.Vector3());
    this._homeWaypoint = this.graph.nearest(this.killer?.position ?? new THREE.Vector3());
    this._choosePatrolDestination();
  }

  serialize() {
    return {
      version: 1,
      state: this.state,
      stateTime: this.stateTime,
      totalTime: this.totalTime,
      position: this.killer?.position?.toArray?.() ?? null,
      direction: this.killer?.direction?.toArray?.() ?? null,
      lastKnownPosition: this.lastKnownPosition?.toArray?.() ?? null,
      targetPosition: this.targetPosition?.toArray?.() ?? null,
      timeSinceSeen: this._timeSinceSeen,
    };
  }

  restore(data = {}) {
    if (!data || typeof data !== 'object') return false;
    const position = vectorFrom(data.position, this.killer?.position);
    const direction = vectorFrom(data.direction, this.killer?.direction ?? new THREE.Vector3(0, 0, 1));
    this.reset(position, direction);
    this.state = VALID_STATES.has(data.state) ? data.state : PATROL;
    this.previousState = null;
    this.stateTime = Math.max(0, Number(data.stateTime) || 0);
    this.totalTime = Math.max(0, Number(data.totalTime) || 0);
    this.lastKnownPosition = data.lastKnownPosition ? vectorFrom(data.lastKnownPosition) : null;
    const restoredTarget = data.targetPosition ? vectorFrom(data.targetPosition) : null;
    this._timeSinceSeen = Number.isFinite(data.timeSinceSeen) ? Math.max(0, data.timeSinceSeen) : Infinity;
    this.clearPath();
    if ([IDLE, ALERT].includes(this.state)) {
      this.targetPosition = restoredTarget;
      return true;
    }
    if (this.state === PATROL) this._choosePatrolDestination();
    else this._setDestination(restoredTarget ?? this.lastKnownPosition ?? position, true);
    return true;
  }

  dispose() {
    this._disposed = true;
    this.clearPath();
  }

  getSnapshot(extra = {}) {
    return {
      state: this.state,
      previousState: this.previousState,
      stateTime: this.stateTime,
      lastKnownPosition: this.lastKnownPosition?.clone() ?? null,
      targetPosition: this.targetPosition?.clone() ?? null,
      pathIndex: this.pathIndex,
      pathLength: this.currentPath.length,
      captured: this._captured,
      ...extra,
    };
  }

  _think(vision, heard) {
    if (this._captured) return;
    if (vision.detected && this.state !== CHASE) {
      this.setState(CHASE, { position: vision.position, reason: 'player-spotted' });
    }
    if (this.state === CHASE) {
      if (vision.visible) {
        this.lastKnownPosition = vision.position.clone();
        if (this._repathElapsed >= this.repathInterval) {
          this._repathElapsed = 0;
          this._setDestination(vision.position, true);
        }
      } else if (this._timeSinceSeen > 2.1) {
        this.setState(SEARCH, { position: this.lastKnownPosition ?? this._playerPosition(), reason: 'lost-player' });
      }
      return;
    }

    if (heard && ![ALERT, CHASE].includes(this.state)) {
      this.setState(INVESTIGATE, { position: heard.position, reason: `noise:${heard.type}` });
      return;
    }
    if (vision.visible && vision.detection > 0.2 && ![ALERT, INVESTIGATE].includes(this.state)) {
      this.setState(ALERT, { position: vision.position, reason: 'movement-glimpse' });
      return;
    }

    switch (this.state) {
      case PATROL:
        if (this._destinationReached()) this.setState(IDLE, { reason: 'patrol-pause' });
        break;
      case IDLE:
        if (this.stateTime >= this._idleDuration) this.setState(PATROL, { reason: 'resume-patrol' });
        break;
      case INVESTIGATE:
        if (vision.visible && vision.detection > 0.1) {
          this.setState(ALERT, { position: vision.position, reason: 'movement-at-noise' });
        } else if (this._destinationReached()) {
          this.setState(SEARCH, { position: this.targetPosition ?? this.lastKnownPosition, reason: 'inspect-noise' });
        }
        break;
      case ALERT:
        if (vision.visible) {
          this.lastKnownPosition = vision.position.clone();
        } else if (this.stateTime > 1.35) {
          this.setState(INVESTIGATE, { position: this.lastKnownPosition, reason: 'check-glimpse' });
        }
        break;
      case SEARCH:
        if (this.stateTime >= this.config.searchSeconds) {
          this.setState(RETURN, { reason: 'search-ended' });
        } else if (this._destinationReached()) {
          if (this._inspectHideSpot()) break;
          this._chooseSearchDestination();
        }
        break;
      case RETURN:
        if (this._destinationReached()) this.setState(PATROL, { reason: 'returned' });
        break;
      default:
        this.setState(PATROL, { reason: 'invalid-state-recovery' });
    }
  }

  _speedForState() {
    if (this._captured || this.state === IDLE || this.state === ALERT) return 0;
    if (this.state === CHASE) return this.config.chaseSpeed;
    if (this.state === INVESTIGATE || this.state === SEARCH) return this.config.patrolSpeed * 1.12;
    if (this.state === RETURN) return this.config.patrolSpeed * 1.08;
    return this.config.patrolSpeed;
  }

  _setDestination(position, force = false) {
    if (!position) return false;
    const destination = vectorFrom(position);
    if (!force && this.targetPosition?.distanceToSquared(destination) < 0.16) return true;
    this.targetPosition = destination;

    const start = this.graph.nearest(this.killer.position);
    const goal = this.graph.nearest(destination);
    if (!start || !goal) {
      this.currentPath = [];
      this.pathIndex = 0;
      return this._canMoveDirectly(destination);
    }

    this.currentPath = this.graph.findPath(start, goal, { allowClosed: true });
    this.pathIndex = 0;
    while (this.pathIndex < this.currentPath.length
      && this.killer.position.distanceTo(this.currentPath[this.pathIndex].position) <= this.arrivalDistance * 1.8) {
      this.pathIndex += 1;
    }
    return this.currentPath.length > 0;
  }

  _followPath(dt, speed) {
    let target = this.currentPath[this.pathIndex]?.position ?? null;
    if (!target && this.targetPosition && this._canMoveDirectly(this.targetPosition)) target = this.targetPosition;
    if (!target) return;

    let distance = this.killer.position.distanceTo(target);
    while (distance <= this.arrivalDistance && this.pathIndex < this.currentPath.length) {
      this.pathIndex += 1;
      target = this.currentPath[this.pathIndex]?.position ?? null;
      if (!target) {
        if (this.targetPosition && this._canMoveDirectly(this.targetPosition)) target = this.targetPosition;
        else return;
      }
      distance = this.killer.position.distanceTo(target);
    }

    if (!this._tryOpenDoorOnPath()) return;
    const direction = target.clone().sub(this.killer.position);
    distance = direction.length();
    if (distance < 0.001) return;
    direction.divideScalar(distance);
    this.killer.setDirection?.(direction);
    const displacement = direction.multiplyScalar(Math.min(distance, speed * dt));
    this._moveWithCollisions(displacement);
  }

  _moveWithCollisions(displacement) {
    const collision = this.house?.collisionSystem ?? this.house?.collision;
    const move = collision?.moveWithCollisions ?? this.house?.moveWithCollisions;
    const current = this.killer.position.clone();
    const candidate = current.clone().add(displacement);
    if (typeof move === 'function') {
      const owner = collision?.moveWithCollisions ? collision : this.house;
      try {
        const mutableStart = current.clone();
        const result = move.call(
          owner,
          mutableStart,
          displacement.clone(),
          this.killer.radius ?? 0.42,
          this.killer.height ?? 2.18,
          { ignore: [this.killer], object: this.killer },
        );
        const resolved = result?.isVector3
          ? result
          : result?.position?.isVector3
            ? result.position
            : mutableStart.distanceToSquared(current) > 1e-10
              ? mutableStart
              : null;
        if (resolved) {
          this.killer.position.copy(resolved);
          return;
        }
        if (result === true) {
          this.killer.position.copy(candidate);
          return;
        }
        if (result === false || result?.blocked) return;
      } catch (error) {
        console.warn('Falha ao consultar colisão do assassino; usando teste de ocupação.', error);
      }
    }

    const canOccupy = collision?.canOccupy ?? this.house?.canOccupy;
    if (typeof canOccupy === 'function') {
      const owner = collision?.canOccupy ? collision : this.house;
      if (!canOccupy.call(owner, candidate, this.killer.radius ?? 0.42, this.killer.height ?? 2.18)) return;
    }
    this.killer.position.copy(candidate);
  }

  _tryOpenDoorOnPath() {
    if (this.pathIndex >= this.currentPath.length) return true;
    const targetNode = this.currentPath[this.pathIndex];
    const previousNode = this.currentPath[Math.max(0, this.pathIndex - 1)] ?? this.graph.nearest(this.killer.position);
    const segmentDoor = this.graph.getDoorForSegment(previousNode, targetNode);
    const doorId = segmentDoor?.id;
    if (!doorId || this.killer.position.distanceTo(targetNode.position) > 1.65) return true;

    const door = this._findDoor(doorId) ?? segmentDoor?.ref;
    const locked = door
      ? stateBoolean(door, 'locked', 'isLocked')
      : Boolean(segmentDoor?.locked);
    if (locked) {
      this.graph.setDoorState(doorId, { open: false, locked: true, ref: door });
      this._setDestination(this.targetPosition, true);
      return false;
    }

    const open = door
      ? stateBoolean(door, 'open', 'isOpen')
      : Boolean(segmentDoor?.open);
    if (open) return true;

    let opened = false;
    if (typeof door?.open === 'function') {
      opened = door.open(true, {
        actor: 'killer',
        source: this.killer,
        noiseSystem: this.noiseSystem,
        audioManager: this.audioManager,
      }) !== false;
    } else if (typeof door?.openDoor === 'function') {
      door.openDoor(this.killer);
      opened = true;
    } else if (typeof door?.setOpen === 'function') {
      door.setOpen(true, this.killer);
      opened = true;
    } else if (typeof door?.interact === 'function') {
      const result = door.interact(this.killer);
      opened = result !== false;
    } else if (door && 'open' in door) {
      door.open = true;
      opened = true;
    } else if (!door) {
      // Estado de porta vindo apenas do grafo: portas não trancadas são transitáveis.
      opened = true;
    }

    if (opened) {
      this.graph.setDoorState(doorId, { open: true, locked: false, ref: door });
      this._playAudio(['playSfx', 'play'], 'door-open', targetNode.position);
    }
    return opened;
  }

  _findDoor(id) {
    if (typeof this.house?.getDoorById === 'function') return this.house.getDoorById(id);
    const doors = this.house?.doors;
    if (doors instanceof Map) return doors.get(id) ?? doors.get(String(id));
    if (Array.isArray(doors)) return doors.find((door) => String(door.objectId ?? door.interactionId ?? door.userData?.id ?? door.doorId ?? door.name ?? door.id) === String(id));
    if (doors && typeof doors === 'object') return doors[id] ?? doors[String(id)];
    return null;
  }

  _destinationReached() {
    if (!this.targetPosition) return this.currentPath.length === 0;
    const pathFinished = this.pathIndex >= this.currentPath.length;
    const horizontal = new THREE.Vector2(
      this.killer.position.x - this.targetPosition.x,
      this.killer.position.z - this.targetPosition.z,
    ).length();
    const vertical = Math.abs(this.killer.position.y - this.targetPosition.y);
    return pathFinished && horizontal <= 0.62 && vertical <= 1.15;
  }

  _choosePatrolNode() {
    if (!this._patrolNodes.length) return null;
    const choices = this._patrolNodes.filter((node) => node.id !== this._lastPatrolId);
    const pool = choices.length ? choices : this._patrolNodes;
    const node = pool[Math.floor(Math.random() * pool.length)];
    this._lastPatrolId = node?.id ?? this._lastPatrolId;
    return node;
  }

  _choosePatrolDestination() {
    const node = this._choosePatrolNode();
    if (node) this._setDestination(node.position, true);
  }

  _chooseSearchDestination(initial = false) {
    const center = this.lastKnownPosition ?? this.targetPosition ?? this.killer.position;
    const hideSpots = (this.house?.hideSpots ?? [])
      .filter((spot) => {
        const id = `hide:${spot.objectId ?? spot.interactionId ?? spot.name}`;
        const position = vectorFrom(spot.exitPosition ?? spot.enterPosition ?? spot.position);
        return position.distanceTo(center) <= (initial ? 5.5 : 8) && !this._searchVisits.has(id);
      });
    const hideSpot = this._suspectedHideSpot ?? (Math.random() < 0.3 ? hideSpots[Math.floor(Math.random() * hideSpots.length)] : null);
    if (hideSpot) {
      const id = `hide:${hideSpot.objectId ?? hideSpot.interactionId ?? hideSpot.name}`;
      this._searchVisits.add(id);
      this._checkingHideSpot = hideSpot;
      this._setDestination(hideSpot.exitPosition ?? hideSpot.enterPosition ?? hideSpot.position, true);
      return;
    }
    this._checkingHideSpot = null;
    const candidates = this.graph.waypoints
      .filter((node) => node.position.distanceTo(center) <= (initial ? 5 : 8) && !this._searchVisits.has(node.id))
      .sort((a, b) => a.position.distanceTo(center) - b.position.distanceTo(center));
    const shortlist = candidates.slice(0, Math.min(6, candidates.length));
    const node = shortlist[Math.floor(Math.random() * shortlist.length)] ?? this.graph.nearest(center);
    if (node) {
      this._searchVisits.add(node.id);
      this._setDestination(node.position, true);
    } else {
      this.targetPosition = vectorFrom(center);
    }
  }

  _inspectHideSpot() {
    const hideSpot = this._checkingHideSpot;
    if (!hideSpot) return false;
    const witnessed = hideSpot === this._suspectedHideSpot;
    const playerInside = stateBoolean(this.player, 'hidden', 'isHidden') && this.player?.currentHideSpot === hideSpot;
    this._checkingHideSpot = null;
    if (witnessed) this._suspectedHideSpot = null;
    if (!playerInside || (!witnessed && Math.random() >= 0.38)) return false;
    this._capturePlayer('hide-spot-checked');
    return true;
  }

  _canMoveDirectly(position) {
    const distance = this.killer.position.distanceTo(position);
    const lineOfSight = this.house?.collisionSystem?.lineOfSight ?? this.house?.lineOfSight;
    if (typeof lineOfSight === 'function') {
      const owner = this.house?.collisionSystem?.lineOfSight ? this.house.collisionSystem : this.house;
      const result = lineOfSight.call(owner, this.killer.position, position);
      if (typeof result === 'boolean') return result;
      if (result && 'clear' in result) return Boolean(result.clear);
    }
    return this.graph.size === 0 || distance <= 2.2;
  }

  _updateUnstuck(dt, intendedMovement) {
    const progress = this.killer.position.distanceTo(this._lastProgressPosition);
    if (!intendedMovement || this._destinationReached() || progress > 0.045) {
      this._stuckTime = 0;
      this._lastProgressPosition.copy(this.killer.position);
      return;
    }
    this._stuckTime += dt;
    if (this._stuckTime < 1.1) return;

    this._stuckAttempts += 1;
    this._stuckTime = 0;
    this._lastProgressPosition.copy(this.killer.position);
    if (this._stuckAttempts <= 2) {
      this._setDestination(this.targetPosition, true);
      return;
    }
    if (this.pathIndex < this.currentPath.length - 1) {
      this.pathIndex += 1;
      return;
    }

    const forward = this.killer.direction?.clone?.() ?? new THREE.Vector3(0, 0, 1);
    const side = new THREE.Vector3(-forward.z, 0, forward.x).multiplyScalar(this._stuckAttempts % 2 ? 0.38 : -0.38);
    this._moveWithCollisions(side);
    if (this._stuckAttempts > 5) {
      const nearest = this.graph.nearest(this.killer.position, { maxDistance: 1.6 });
      if (nearest) this.killer.position.copy(nearest.position);
      this._stuckAttempts = 0;
      this._setDestination(this.targetPosition, true);
    }
  }

  _checkCapture(vision) {
    if (this._captured || this.state !== CHASE || !this.player) return;
    const playerPosition = this._playerPosition();
    const horizontal = new THREE.Vector2(
      playerPosition.x - this.killer.position.x,
      playerPosition.z - this.killer.position.z,
    ).length();
    const vertical = Math.abs(playerPosition.y - this.killer.position.y);
    if (horizontal > this.config.captureDistance || vertical > 1.8) return;
    const hidden = stateBoolean(this.player, 'hidden', 'isHidden');
    if ((!vision.lineOfSight || hidden) && horizontal > 0.52) return;

    this._capturePlayer('proximity');
  }

  _capturePlayer(reason = 'capture') {
    if (this._captured) return false;
    this._captured = true;
    this.clearPath();
    this._playAudio(['playStinger', 'playSfx', 'play'], 'capture', this.killer.position);
    const playerPosition = this._playerPosition();
    const detail = {
      killer: this.killer,
      player: this.player,
      state: this.state,
      reason,
      position: this.killer.position.clone(),
      playerPosition,
    };
    this.dispatchEvent(customEvent('capture', detail));
    if (typeof this.player.onCaptured === 'function') this.player.onCaptured(detail);
    else this.player.capture?.(detail);
    return true;
  }

  _playerPosition() {
    if (typeof this.player?.getPosition === 'function') return vectorFrom(this.player.getPosition());
    return vectorFrom(this.player?.position ?? this.player?.object?.position ?? this.player?.camera?.position);
  }

  _playAudio(methods, sound, position = null) {
    for (const method of methods) {
      if (typeof this.audioManager?.[method] !== 'function') continue;
      try {
        this.audioManager[method](sound, position ? { position: vectorFrom(position) } : undefined);
      } catch {
        // O jogo continua silenciosamente quando um backend de áudio usa outra assinatura.
      }
      return;
    }
  }
}

export default KillerAI;
