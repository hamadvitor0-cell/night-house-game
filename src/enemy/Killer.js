import * as THREE from 'three';

function toVector3(value, fallback = new THREE.Vector3()) {
  if (value?.isVector3) return value.clone();
  if (Array.isArray(value)) return new THREE.Vector3(value[0] ?? 0, value[1] ?? 0, value[2] ?? 0);
  if (value && typeof value === 'object') return new THREE.Vector3(value.x ?? 0, value.y ?? 0, value.z ?? 0);
  return fallback.clone();
}

function mesh(geometry, material, castShadow = true) {
  const object = new THREE.Mesh(geometry, material);
  object.castShadow = castShadow;
  object.receiveShadow = true;
  return object;
}

/**
 * Assassino humanoide low-poly original.
 *
 * Formas aceitas:
 *   new Killer(scene, { position, direction })
 *   new Killer({ scene, position, direction })
 */
export class Killer extends THREE.Group {
  constructor(sceneOrOptions = {}, maybeOptions = {}) {
    super();
    const isScene = sceneOrOptions?.isScene || (sceneOrOptions?.isObject3D && typeof sceneOrOptions.add === 'function');
    const options = isScene ? maybeOptions : sceneOrOptions ?? {};
    const scene = isScene ? sceneOrOptions : options.scene;

    this.name = options.name ?? 'NightHouseKiller';
    this.spawnPosition = toVector3(options.position, new THREE.Vector3(0, 0, 0));
    this.spawnDirection = toVector3(options.direction, new THREE.Vector3(0, 0, 1)).setY(0).normalize();
    if (this.spawnDirection.lengthSq() === 0) this.spawnDirection.set(0, 0, 1);
    this.direction = this.spawnDirection.clone();
    this.radius = options.radius ?? 0.42;
    this.height = options.height ?? 2.18;
    this.walkCycle = 0;
    this._lastPosition = this.spawnPosition.clone();
    this._buildModel();
    this.reset(this.spawnPosition, this.spawnDirection);
    scene?.add?.(this);
  }

  _buildModel() {
    const coat = new THREE.MeshStandardMaterial({ color: 0x16191a, roughness: 0.94, metalness: 0.02 });
    const coatEdge = new THREE.MeshStandardMaterial({ color: 0x25292a, roughness: 1 });
    const trousers = new THREE.MeshStandardMaterial({ color: 0x0d1011, roughness: 1 });
    const boot = new THREE.MeshStandardMaterial({ color: 0x070808, roughness: 0.82 });
    const skin = new THREE.MeshStandardMaterial({ color: 0x9a7964, roughness: 0.95 });
    const maskMaterial = new THREE.MeshStandardMaterial({ color: 0xc9c3b3, roughness: 0.88, flatShading: true });
    const voidMaterial = new THREE.MeshStandardMaterial({ color: 0x080909, roughness: 1 });
    const metal = new THREE.MeshStandardMaterial({ color: 0x777b79, roughness: 0.35, metalness: 0.72 });

    this.rig = new THREE.Group();
    this.rig.name = 'KillerRig';
    this.add(this.rig);

    const torso = mesh(new THREE.BoxGeometry(0.72, 0.94, 0.38), coat);
    torso.position.y = 1.45;
    this.rig.add(torso);

    const coatSkirt = mesh(new THREE.CylinderGeometry(0.34, 0.47, 0.72, 5), coatEdge);
    coatSkirt.position.y = 0.87;
    coatSkirt.rotation.y = Math.PI / 4;
    this.rig.add(coatSkirt);

    const shoulder = mesh(new THREE.BoxGeometry(0.88, 0.18, 0.42), coatEdge);
    shoulder.position.y = 1.83;
    this.rig.add(shoulder);

    this.leftLeg = this._createLimb(new THREE.Vector3(-0.21, 0.76, 0), 0.92, 0.2, trousers, boot, true);
    this.rightLeg = this._createLimb(new THREE.Vector3(0.21, 0.76, 0), 0.92, 0.2, trousers, boot, true);
    this.rig.add(this.leftLeg, this.rightLeg);

    this.leftArm = this._createLimb(new THREE.Vector3(-0.49, 1.76, 0), 0.83, 0.17, coatEdge, null, false);
    this.rightArm = this._createLimb(new THREE.Vector3(0.49, 1.76, 0), 0.83, 0.17, coatEdge, null, false);
    this.leftArm.rotation.z = -0.08;
    this.rightArm.rotation.z = 0.08;
    this.rig.add(this.leftArm, this.rightArm);

    const handLeft = mesh(new THREE.BoxGeometry(0.18, 0.23, 0.19), skin);
    handLeft.position.y = -0.79;
    this.leftArm.add(handLeft);
    const handRight = handLeft.clone();
    handRight.material = skin;
    this.rightArm.add(handRight);

    this.headPivot = new THREE.Group();
    this.headPivot.position.set(0, 2.04, 0);
    this.rig.add(this.headPivot);

    const head = mesh(new THREE.IcosahedronGeometry(0.29, 1), skin);
    head.scale.set(0.92, 1.16, 0.88);
    head.position.y = 0.17;
    this.headPivot.add(head);

    const mask = mesh(new THREE.IcosahedronGeometry(0.265, 1), maskMaterial);
    mask.name = 'NeutralMask';
    mask.scale.set(0.86, 1.04, 0.28);
    mask.position.set(0, 0.17, 0.255);
    this.headPivot.add(mask);

    const leftEye = mesh(new THREE.SphereGeometry(0.045, 6, 4), voidMaterial, false);
    leftEye.scale.set(1.35, 0.58, 0.35);
    leftEye.position.set(-0.09, 0.22, 0.337);
    const rightEye = leftEye.clone();
    rightEye.material = voidMaterial;
    rightEye.position.x = 0.09;
    this.headPivot.add(leftEye, rightEye);

    const mouth = mesh(new THREE.BoxGeometry(0.13, 0.018, 0.018), voidMaterial, false);
    mouth.position.set(0, 0.07, 0.345);
    this.headPivot.add(mouth);

    const cleaver = new THREE.Group();
    cleaver.position.set(0.08, -0.88, 0.03);
    const handle = mesh(new THREE.CylinderGeometry(0.035, 0.042, 0.34, 6), boot);
    handle.rotation.z = Math.PI / 2;
    const blade = mesh(new THREE.BoxGeometry(0.38, 0.24, 0.035), metal);
    blade.position.x = 0.31;
    blade.position.y = 0.04;
    blade.geometry.translate(0, 0.03, 0);
    cleaver.add(handle, blade);
    cleaver.rotation.z = -0.25;
    this.rightArm.add(cleaver);

    this.traverse((object) => {
      if (object.isMesh) object.frustumCulled = true;
    });
  }

  _createLimb(pivotPosition, length, width, material, endMaterial, leg) {
    const pivot = new THREE.Group();
    pivot.position.copy(pivotPosition);
    const limb = mesh(new THREE.CapsuleGeometry(width / 2, length - width, 3, 5), material);
    limb.position.y = -length / 2;
    pivot.add(limb);
    if (leg) {
      const foot = mesh(new THREE.BoxGeometry(width * 1.15, 0.19, 0.36), endMaterial);
      foot.position.set(0, -length + 0.02, 0.075);
      pivot.add(foot);
    }
    return pivot;
  }

  setDirection(direction, immediate = false) {
    const next = toVector3(direction).setY(0);
    if (next.lengthSq() < 1e-6) return this.direction;
    next.normalize();
    this.direction.copy(next);
    const targetYaw = Math.atan2(next.x, next.z);
    if (immediate) this.rotation.y = targetYaw;
    else {
      let delta = targetYaw - this.rotation.y;
      delta = Math.atan2(Math.sin(delta), Math.cos(delta));
      this.rotation.y += delta * 0.32;
    }
    return this.direction;
  }

  getEyePosition(target = new THREE.Vector3()) {
    return target.copy(this.position).add(new THREE.Vector3(0, 2.22, 0));
  }

  update(delta, movement = null, state = '') {
    const dt = Math.min(0.1, Math.max(0, Number(delta) || 0));
    const movedDistance = this.position.distanceTo(this._lastPosition);
    const speed = typeof movement === 'number'
      ? movement
      : movement?.speed ?? (dt > 0 ? movedDistance / dt : 0);
    const direction = movement?.direction;
    if (direction) this.setDirection(direction);
    state = movement?.state ?? state;

    const walking = speed > 0.08;
    if (walking) this.walkCycle += dt * (4.8 + Math.min(5, speed));
    const blend = Math.min(1, dt * 10);
    const swing = walking ? Math.sin(this.walkCycle) * Math.min(0.68, 0.2 + speed * 0.1) : 0;
    this.leftLeg.rotation.x += (swing - this.leftLeg.rotation.x) * blend;
    this.rightLeg.rotation.x += (-swing - this.rightLeg.rotation.x) * blend;
    this.leftArm.rotation.x += (-swing * 0.72 - this.leftArm.rotation.x) * blend;
    this.rightArm.rotation.x += (swing * 0.55 - this.rightArm.rotation.x) * blend;
    this.rig.position.y = walking ? Math.abs(Math.sin(this.walkCycle * 2)) * 0.025 : 0;

    const tense = String(state).toUpperCase() === 'CHASE';
    const headTarget = tense ? 0 : Math.sin(this.walkCycle * 0.19) * 0.09;
    this.headPivot.rotation.y += (headTarget - this.headPivot.rotation.y) * Math.min(1, dt * 2.5);
    this._lastPosition.copy(this.position);
  }

  reset(position = this.spawnPosition, direction = this.spawnDirection) {
    this.position.copy(toVector3(position, this.spawnPosition));
    this.setDirection(direction, true);
    this.walkCycle = 0;
    this.rig.position.set(0, 0, 0);
    this.leftLeg.rotation.set(0, 0, 0);
    this.rightLeg.rotation.set(0, 0, 0);
    this.leftArm.rotation.set(0, 0, -0.08);
    this.rightArm.rotation.set(0, 0, 0.08);
    this.headPivot.rotation.set(0, 0, 0);
    this._lastPosition.copy(this.position);
    this.visible = true;
  }

  setVisible(visible) {
    this.visible = Boolean(visible);
    return this;
  }

  dispose() {
    this.removeFromParent();
    const geometries = new Set();
    const materials = new Set();
    this.traverse((object) => {
      if (object.geometry) geometries.add(object.geometry);
      if (Array.isArray(object.material)) object.material.forEach((material) => materials.add(material));
      else if (object.material) materials.add(object.material);
    });
    geometries.forEach((geometry) => geometry.dispose());
    materials.forEach((material) => material.dispose());
    this.clear();
  }
}

export default Killer;
