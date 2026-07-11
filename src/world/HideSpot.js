import * as THREE from 'three';
import { InteractiveObject } from './InteractiveObject.js';

function transformedOffset(object, offset) {
  return offset.clone().applyQuaternion(object.quaternion).add(object.position);
}

/** Armário ou espaço sob cama com pontos explícitos de entrada, visão e saída. */
export class HideSpot extends InteractiveObject {
  constructor(options = {}) {
    const type = options.type ?? 'wardrobe';
    super({ id: options.id, label: options.label ?? (type === 'underBed' ? 'embaixo da cama' : 'armário'), tags: ['hideSpot', type] });
    this.type = type;
    this.floor = options.floor ?? 0;
    this.capacity = 1;
    this.occupiedBy = null;
    this.position.copy(options.position ?? new THREE.Vector3());
    this.rotation.y = options.rotationY ?? 0;

    const wood = options.material ?? new THREE.MeshStandardMaterial({ color: type === 'underBed' ? 0x443126 : 0x332721, roughness: 0.96 });
    const dark = options.darkMaterial ?? new THREE.MeshStandardMaterial({ color: 0x11100f, roughness: 1, side: THREE.DoubleSide });
    const width = options.width ?? (type === 'underBed' ? 2.15 : 1.25);
    const height = options.height ?? (type === 'underBed' ? 0.62 : 2.25);
    const depth = options.depth ?? (type === 'underBed' ? 1.65 : 0.7);

    this.visual = new THREE.Group();
    if (type === 'underBed') {
      const mattress = new THREE.Mesh(new THREE.BoxGeometry(width, 0.24, depth), options.fabricMaterial ?? new THREE.MeshStandardMaterial({ color: 0x625b50, roughness: 1 }));
      mattress.position.y = height;
      const frame = new THREE.Mesh(new THREE.BoxGeometry(width + 0.12, 0.14, depth + 0.12), wood);
      frame.position.y = height - 0.14;
      this.visual.add(mattress, frame);
      for (const x of [-width / 2 + 0.08, width / 2 - 0.08]) {
        for (const z of [-depth / 2 + 0.08, depth / 2 - 0.08]) {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(0.11, height - 0.18, 0.11), wood);
          leg.position.set(x, (height - 0.18) / 2, z);
          this.visual.add(leg);
        }
      }
    } else {
      const back = new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.1), wood);
      back.position.set(0, height / 2, -depth / 2);
      const sideGeometry = new THREE.BoxGeometry(0.1, height, depth);
      const left = new THREE.Mesh(sideGeometry, wood);
      left.position.set(-width / 2, height / 2, 0);
      const right = left.clone();
      right.position.x *= -1;
      const top = new THREE.Mesh(new THREE.BoxGeometry(width, 0.12, depth), wood);
      top.position.y = height;
      const interior = new THREE.Mesh(new THREE.PlaneGeometry(width - 0.15, height - 0.18), dark);
      interior.position.set(0, height / 2, depth / 2 - 0.025);
      interior.rotation.y = Math.PI;
      const doorLeft = new THREE.Mesh(new THREE.BoxGeometry(width / 2 - 0.03, height - 0.14, 0.07), wood);
      doorLeft.position.set(-width / 4, height / 2, depth / 2 + 0.04);
      const doorRight = doorLeft.clone();
      doorRight.position.x *= -1;
      doorLeft.rotation.y = -0.17;
      doorRight.rotation.y = 0.17;
      this.visual.add(back, left, right, top, interior, doorLeft, doorRight);
    }
    this.add(this.visual);
    this.setInteractionMesh(this.visual, false);
    this.registerInteractionTree(this);

    const enterOffset = options.enterOffset ?? new THREE.Vector3(0, 0, type === 'underBed' ? 0 : -0.12);
    const viewOffset = options.viewOffset ?? new THREE.Vector3(0, type === 'underBed' ? 0.42 : 1.48, type === 'underBed' ? 0.05 : 0.25);
    const exitOffset = options.exitOffset ?? new THREE.Vector3(0, 0, type === 'underBed' ? depth / 2 + 0.75 : depth / 2 + 0.65);
    this.updateMatrixWorld(true);
    this.enterPosition = transformedOffset(this, enterOffset);
    this.viewPosition = transformedOffset(this, viewOffset);
    this.exitPosition = transformedOffset(this, exitOffset);
    this.lookDirection = new THREE.Vector3(0, 0, 1).applyQuaternion(this.quaternion).normalize();
  }

  getPrompt(context = {}) {
    const player = context.player;
    if (player?.hidden && player.currentHideSpot === this) return 'E — Sair do esconderijo';
    if (this.occupiedBy && this.occupiedBy !== player) return '';
    return this.type === 'underBed' ? 'E — Esconder-se embaixo da cama' : 'E — Entrar no armário';
  }

  interact(context = {}) {
    const player = context.player;
    if (player?.hidden && player.currentHideSpot === this) {
      player.exitHideSpot?.();
      this.occupiedBy = null;
      const result = { success: true, type: 'hideSpot', action: 'exit', hideSpot: this, target: this, message: 'Você saiu do esconderijo.' };
      this.dispatchEvent({ type: 'exit', player, result });
      return result;
    }
    if (this.occupiedBy && this.occupiedBy !== player) return { success: false, type: 'hideSpot', action: 'blocked', hideSpot: this, target: this, message: 'O esconderijo está ocupado.' };
    this.occupiedBy = player ?? true;
    player?.enterHideSpot?.(this);
    const result = { success: true, type: 'hideSpot', action: 'enter', hideSpot: this, target: this, message: 'Você se escondeu.' };
    this.dispatchEvent({ type: 'enter', player, result });
    return result;
  }

  reset() {
    super.reset();
    this.occupiedBy = null;
  }
}

export default HideSpot;
