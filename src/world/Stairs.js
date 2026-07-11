import * as THREE from 'three';

/** Escada contínua entre y=0 e y=4.2, com degraus low-poly visíveis. */
export class Stairs extends THREE.Group {
  constructor(options = {}) {
    super();
    this.name = options.name ?? 'main-stairs';
    this.xMin = options.xMin ?? 7;
    this.xMax = options.xMax ?? 10;
    this.zBottom = options.zBottom ?? 7;
    this.zTop = options.zTop ?? -5;
    this.floorHeight = options.floorHeight ?? 4.2;
    this.stepCount = options.stepCount ?? 16;
    this.collisionSystem = options.collisionSystem ?? null;
    this.occluders = [];
    this.colliders = [];

    const wood = options.material ?? new THREE.MeshStandardMaterial({ color: 0x392820, roughness: 0.94 });
    const edge = options.edgeMaterial ?? new THREE.MeshStandardMaterial({ color: 0x1d1715, roughness: 1 });
    const width = this.xMax - this.xMin;
    const run = this.zBottom - this.zTop;
    const stepDepth = run / this.stepCount;
    const centerX = (this.xMin + this.xMax) / 2;

    for (let index = 0; index < this.stepCount; index += 1) {
      const top = ((index + 1) / this.stepCount) * this.floorHeight;
      const z = this.zBottom - (index + 0.5) * stepDepth;
      const step = new THREE.Mesh(new THREE.BoxGeometry(width, top, stepDepth + 0.02), wood);
      step.position.set(centerX, top / 2, z);
      step.receiveShadow = true;
      step.castShadow = index % 3 === 0;
      this.add(step);
    }

    const railHeight = 0.82;
    const railLength = Math.hypot(run, this.floorHeight);
    const railAngle = Math.atan2(this.floorHeight, run);
    for (const x of [this.xMin - 0.06, this.xMax + 0.06]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, railLength), edge);
      rail.position.set(x, this.floorHeight / 2 + railHeight, (this.zBottom + this.zTop) / 2);
      rail.rotation.x = -railAngle;
      rail.castShadow = true;
      this.add(rail);
      for (let index = 0; index <= 4; index += 1) {
        const t = index / 4;
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, railHeight, 0.08), edge);
        post.position.set(x, this.floorHeight * t + railHeight / 2, THREE.MathUtils.lerp(this.zBottom, this.zTop, t));
        this.add(post);
      }
      const collider = this.collisionSystem?.addStaticBox(
        new THREE.Vector3(x, this.floorHeight / 2 + 0.3, (this.zBottom + this.zTop) / 2),
        new THREE.Vector3(0.16, this.floorHeight + 1.2, run),
        { id: `stairs-rail-${x < centerX ? 'left' : 'right'}`, floor: 'stairs', tags: ['stairs', 'rail'] },
      );
      if (collider) this.colliders.push(collider);
    }
  }

  contains(x, z, padding = 0) {
    return x >= this.xMin - padding && x <= this.xMax + padding && z <= this.zBottom + padding && z >= this.zTop - padding;
  }

  getHeightAt(x, z) {
    if (!this.contains(x, z, 0.02)) return null;
    const progress = THREE.MathUtils.clamp((this.zBottom - z) / (this.zBottom - this.zTop), 0, 1);
    return progress * this.floorHeight;
  }

  getGroundHeightAt(x, z) {
    return this.getHeightAt(x, z);
  }

  getWaypoints() {
    return [
      { id: 'stairs-bottom', position: new THREE.Vector3((this.xMin + this.xMax) / 2, 0, this.zBottom - 0.4), floor: 0, area: 'stairs' },
      { id: 'stairs-middle', position: new THREE.Vector3((this.xMin + this.xMax) / 2, this.floorHeight / 2, (this.zBottom + this.zTop) / 2), floor: 'stairs', area: 'stairs' },
      { id: 'stairs-top', position: new THREE.Vector3((this.xMin + this.xMax) / 2, this.floorHeight, this.zTop + 0.4), floor: 1, area: 'stairs' },
    ];
  }
}

export default Stairs;
