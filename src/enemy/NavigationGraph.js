import * as THREE from 'three';

function toVector3(value) {
  if (value?.isVector3) return value.clone();
  if (Array.isArray(value)) return new THREE.Vector3(value[0] ?? 0, value[1] ?? 0, value[2] ?? 0);
  return new THREE.Vector3(value?.x ?? 0, value?.y ?? 0, value?.z ?? 0);
}

function connectionData(connection) {
  if (typeof connection === 'string' || typeof connection === 'number') {
    return { to: String(connection) };
  }
  if (!connection || typeof connection !== 'object') return null;
  const target = connection.to ?? connection.id ?? connection.target ?? connection.waypointId;
  if (target == null) return null;
  return {
    to: String(typeof target === 'object' ? target.id : target),
    cost: Number(connection.cost),
    doorId: connection.doorId ?? connection.door ?? null,
    oneWay: Boolean(connection.oneWay),
  };
}

function readBoolean(object, property, method) {
  if (typeof object?.[method] === 'function') return Boolean(object[method]());
  if (object?.[method] != null) return Boolean(object[method]);
  if (object?.[property] != null && typeof object[property] !== 'function') return Boolean(object[property]);
  return undefined;
}

/** Grafo de navegação leve para os dois pisos e a escada da casa. */
export class NavigationGraph {
  constructor(source = [], { autoConnect = true, bidirectional = true } = {}) {
    const waypoints = source instanceof NavigationGraph
      ? source.toArray()
      : Array.isArray(source)
        ? source
        : source?.navigationWaypoints ?? source?.waypoints ?? [];

    this.nodes = new Map();
    this.edges = new Map();
    this.doorStates = new Map();
    this.bidirectional = bidirectional;

    for (const waypoint of waypoints) this.addWaypoint(waypoint, false);
    for (const waypoint of waypoints) this._addDeclaredConnections(waypoint);
    if (autoConnect && this.edgeCount === 0 && this.nodes.size > 1) this._autoConnect();

    if (source instanceof NavigationGraph) {
      for (const [id, state] of source.doorStates) this.doorStates.set(id, { ...state });
    }
  }

  get size() {
    return this.nodes.size;
  }

  get waypoints() {
    return [...this.nodes.values()];
  }

  get edgeCount() {
    let count = 0;
    for (const connections of this.edges.values()) count += connections.size;
    return count;
  }

  addWaypoint(raw, connectDeclared = true) {
    if (!raw || raw.id == null) return null;
    const id = String(raw.id);
    const node = {
      ...raw,
      id,
      position: toVector3(raw.position ?? raw),
      floor: raw.floor ?? 0,
      type: raw.type ?? raw.area ?? 'room',
      area: raw.area ?? raw.type ?? 'room',
      nearDoor: raw.nearDoor ?? raw.doorId ?? null,
      doorId: raw.doorId ?? raw.nearDoor ?? null,
      connections: [],
    };
    this.nodes.set(id, node);
    if (!this.edges.has(id)) this.edges.set(id, new Map());
    if (connectDeclared) this._addDeclaredConnections(raw);
    return node;
  }

  removeWaypoint(id) {
    const key = String(id);
    this.nodes.delete(key);
    this.edges.delete(key);
    for (const connections of this.edges.values()) connections.delete(key);
  }

  connect(fromId, toId, options = {}) {
    const from = this.nodes.get(String(fromId));
    const to = this.nodes.get(String(toId));
    if (!from || !to || from.id === to.id) return false;
    const distance = from.position.distanceTo(to.position);
    const edge = {
      to: to.id,
      cost: Number.isFinite(Number(options.cost)) ? Math.max(0.001, Number(options.cost)) : Math.max(0.001, distance),
      doorId: options.doorId ?? options.door ?? this._traversalDoor(to),
    };
    const existingForward = this.edges.get(from.id).get(to.id);
    if (!edge.doorId && existingForward?.doorId) edge.doorId = existingForward.doorId;
    this.edges.get(from.id).set(to.id, edge);
    if (!options.oneWay && this.bidirectional) {
      const existingReverse = this.edges.get(to.id).get(from.id);
      this.edges.get(to.id).set(from.id, {
        ...edge,
        to: from.id,
        doorId: options.doorId ?? options.door ?? existingReverse?.doorId ?? this._traversalDoor(from) ?? this._traversalDoor(to),
      });
    }
    this._syncConnectionLists(from.id, to.id);
    return true;
  }

  disconnect(fromId, toId, bidirectional = true) {
    this.edges.get(String(fromId))?.delete(String(toId));
    if (bidirectional) this.edges.get(String(toId))?.delete(String(fromId));
    this._syncAllConnectionLists();
  }

  get(id) {
    return this.nodes.get(String(id)) ?? null;
  }

  nearest(position, floorOrOptions = null, predicate = null) {
    const point = toVector3(position?.position ?? position);
    let floor = floorOrOptions;
    let maxDistance = Infinity;
    if (floorOrOptions && typeof floorOrOptions === 'object') {
      floor = floorOrOptions.floor ?? null;
      maxDistance = floorOrOptions.maxDistance ?? Infinity;
      predicate = floorOrOptions.predicate ?? predicate;
    }
    let nearest = null;
    let nearestDistance = maxDistance;
    for (const node of this.nodes.values()) {
      if (floor != null && node.floor !== floor) continue;
      if (predicate && !predicate(node)) continue;
      const distance = point.distanceTo(node.position);
      if (distance < nearestDistance) {
        nearest = node;
        nearestDistance = distance;
      }
    }
    return nearest;
  }

  getNearest(position, floorOrOptions = null, predicate = null) {
    return this.nearest(position, floorOrOptions, predicate);
  }

  /**
   * Dijkstra com custo extra para portas fechadas. Retorna waypoints, incluindo
   * origem e destino. Portas trancadas são intransponíveis por padrão.
   */
  findPath(start, goal, options = {}) {
    const startNode = this._resolveNode(start, options.startFloor);
    const goalNode = this._resolveNode(goal, options.goalFloor);
    if (!startNode || !goalNode) return [];
    if (startNode.id === goalNode.id) return [startNode];

    const distances = new Map([[startNode.id, 0]]);
    const previous = new Map();
    const unvisited = new Set(this.nodes.keys());

    while (unvisited.size) {
      let currentId = null;
      let currentDistance = Infinity;
      for (const id of unvisited) {
        const distance = distances.get(id) ?? Infinity;
        if (distance < currentDistance) {
          currentId = id;
          currentDistance = distance;
        }
      }
      if (currentId == null || currentDistance === Infinity) break;
      unvisited.delete(currentId);
      if (currentId === goalNode.id) break;

      for (const edge of this.edges.get(currentId)?.values() ?? []) {
        if (!unvisited.has(edge.to)) continue;
        const door = edge.doorId ? this.doorStates.get(String(edge.doorId)) : null;
        if (door?.locked && !options.allowLocked) continue;
        if (door && !door.open && options.allowClosed === false) continue;
        const doorCost = door && !door.open ? options.closedDoorPenalty ?? 1.75 : 0;
        const candidate = currentDistance + edge.cost + doorCost;
        if (candidate < (distances.get(edge.to) ?? Infinity)) {
          distances.set(edge.to, candidate);
          previous.set(edge.to, currentId);
        }
      }
    }

    if (!previous.has(goalNode.id)) return [];
    const pathIds = [goalNode.id];
    let cursor = goalNode.id;
    while (cursor !== startNode.id) {
      cursor = previous.get(cursor);
      if (cursor == null) return [];
      pathIds.push(cursor);
    }
    pathIds.reverse();
    return options.ids ? pathIds : pathIds.map((id) => this.nodes.get(id));
  }

  setDoorState(doorId, openOrState, locked = false) {
    if (doorId == null) return;
    const id = String(doorId);
    const state = typeof openOrState === 'object'
      ? {
          open: readBoolean(openOrState, 'open', 'isOpen') ?? false,
          locked: readBoolean(openOrState, 'locked', 'isLocked') ?? false,
          ref: openOrState,
        }
      : { open: Boolean(openOrState), locked: Boolean(locked), ref: null };
    this.doorStates.set(id, state);
    return state;
  }

  updateDoor(doorId, openOrState, locked = false) {
    return this.setDoorState(doorId, openOrState, locked);
  }

  updateDoors(source) {
    if (source && !source.doors && typeof source.getDoorById === 'function') {
      const ids = new Set();
      for (const node of this.nodes.values()) if (node.doorId ?? node.nearDoor) ids.add(node.doorId ?? node.nearDoor);
      for (const connections of this.edges.values()) {
        for (const edge of connections.values()) if (edge.doorId) ids.add(edge.doorId);
      }
      for (const id of ids) {
        const door = source.getDoorById(id);
        if (door) this.setDoorState(id, door);
      }
      return this.doorStates;
    }
    if (source && !source.doors && (source.navigationWaypoints || source.collisionSystem || source.isObject3D)) {
      return this.doorStates;
    }
    const doors = source?.doors ?? source;
    if (!doors) return this.doorStates;
    if (doors instanceof Map) {
      for (const [id, door] of doors) this.setDoorState(door?.objectId ?? door?.interactionId ?? door?.userData?.id ?? id, door);
    } else if (Array.isArray(doors)) {
      for (const door of doors) this.setDoorState(door?.objectId ?? door?.interactionId ?? door?.userData?.id ?? door?.doorId ?? door?.name ?? door?.id, door);
    } else if (typeof doors === 'object') {
      for (const [id, door] of Object.entries(doors)) this.setDoorState(door?.objectId ?? door?.interactionId ?? door?.userData?.id ?? id, door);
    }
    return this.doorStates;
  }

  getDoorForSegment(from, to) {
    const fromId = typeof from === 'object' ? from.id : from;
    const toId = typeof to === 'object' ? to.id : to;
    const edge = this.edges.get(String(fromId))?.get(String(toId));
    if (!edge?.doorId) return null;
    return { id: String(edge.doorId), ...(this.doorStates.get(String(edge.doorId)) ?? {}), edge };
  }

  toArray() {
    return [...this.nodes.values()].map((node) => ({
      ...node,
      position: node.position.clone(),
      connections: [...(this.edges.get(node.id)?.values() ?? [])].map((edge) => ({ ...edge })),
    }));
  }

  _resolveNode(value, floor = null) {
    if (value == null) return null;
    const id = typeof value === 'string' || typeof value === 'number' ? String(value) : value.id != null ? String(value.id) : null;
    if (id && this.nodes.has(id)) return this.nodes.get(id);
    return this.nearest(value.position ?? value, floor);
  }

  _traversalDoor(node) {
    const doorId = node?.nearDoor ?? node?.doorId ?? null;
    const label = `${node?.id ?? ''} ${node?.type ?? ''} ${node?.area ?? ''} ${doorId ?? ''}`;
    // Waypoints de entrada ficam dentro da casa; a porta externa está depois deles.
    if (/frontdoor|backdoor|entry|entrada|back-exit/i.test(label)) return null;
    return doorId;
  }

  _addDeclaredConnections(raw) {
    if (!raw || raw.id == null) return;
    const connections = raw.connections ?? raw.neighbors ?? raw.links ?? [];
    for (const rawConnection of connections) {
      const connection = connectionData(rawConnection);
      if (!connection || !this.nodes.has(connection.to)) continue;
      this.connect(String(raw.id), connection.to, connection);
    }
  }

  _autoConnect() {
    const nodes = [...this.nodes.values()];
    for (const node of nodes) {
      const sameFloor = nodes
        .filter((candidate) => candidate !== node && candidate.floor === node.floor)
        .map((candidate) => ({ candidate, distance: node.position.distanceTo(candidate.position) }))
        .filter(({ distance }) => distance <= 8)
        .sort((a, b) => a.distance - b.distance)
        .slice(0, 3);
      for (const { candidate } of sameFloor) this.connect(node.id, candidate.id);
    }

    const stairs = nodes.filter((node) => /stair|escada/i.test(`${node.type} ${node.area} ${node.id}`));
    for (const stair of stairs) {
      const otherFloor = stairs
        .filter((candidate) => candidate.floor !== stair.floor)
        .sort((a, b) => stair.position.distanceTo(a.position) - stair.position.distanceTo(b.position))[0];
      if (otherFloor) this.connect(stair.id, otherFloor.id);
    }
  }

  _syncConnectionLists(a, b) {
    for (const id of [a, b]) {
      const node = this.nodes.get(id);
      if (node) node.connections = [...(this.edges.get(id)?.keys() ?? [])];
    }
  }

  _syncAllConnectionLists() {
    for (const node of this.nodes.values()) node.connections = [...(this.edges.get(node.id)?.keys() ?? [])];
  }
}

export default NavigationGraph;
