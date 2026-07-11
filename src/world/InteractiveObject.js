import * as THREE from 'three';

let nextInteractiveId = 1;

/** Base visual e comportamental para qualquer objeto acionado pelo jogador. */
export class InteractiveObject extends THREE.Group {
  constructor(options = {}) {
    super();
    if (typeof options === 'string') options = { id: options };

    this.objectId = options.id ?? `interactive-${nextInteractiveId++}`;
    this.interactionId = this.objectId;
    this.gameplayId = this.objectId;
    this.name = options.name ?? this.objectId;
    this.label = options.label ?? this.name;
    this.prompt = options.prompt ?? `E — Interagir com ${this.label}`;
    this.disabledPrompt = options.disabledPrompt ?? '';
    this.enabled = options.enabled !== false;
    this.active = Boolean(options.active);
    this.interactionDistance = options.interactionDistance ?? 2.25;
    this.tags = new Set(options.tags ?? []);
    this.handler = options.onInteract ?? options.handler ?? null;
    this.initialState = { enabled: this.enabled, active: this.active };
    this.primaryMesh = null;
    this.userData.interactive = this;
    this.userData.id = this.objectId;
    this.userData.interactiveId = this.objectId;

    if (options.position) this.position.copy(options.position);
    if (Number.isFinite(options.rotationY)) this.rotation.y = options.rotationY;
    if (options.mesh) this.setInteractionMesh(options.mesh);
  }

  /** Vincula um mesh ao raycast de interação. */
  setInteractionMesh(mesh, addToGroup = true) {
    if (!mesh) return null;
    this.primaryMesh = mesh;
    if (addToGroup && mesh.parent !== this) this.add(mesh);
    this.registerInteractionTree(mesh);
    return mesh;
  }

  registerInteractionTree(root = this) {
    root.traverse?.((child) => {
      child.userData.interactive = this;
      child.userData.id ??= this.objectId;
      child.userData.interactiveId = this.objectId;
    });
    return root;
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    return this;
  }

  setActive(active = true) {
    this.active = Boolean(active);
    this.userData.active = this.active;
    this.dispatchEvent({ type: 'activechange', active: this.active });
    return this.active;
  }

  canInteract(context = {}) {
    if (!this.enabled) return false;
    if (typeof this.userData.canInteract === 'function') {
      return Boolean(this.userData.canInteract(context, this));
    }
    return true;
  }

  getPrompt(context = {}) {
    const value = this.enabled ? this.prompt : this.disabledPrompt;
    return typeof value === 'function' ? value(context, this) : value;
  }

  /** Executa a ação e sempre devolve um resultado descritivo. */
  interact(context = {}) {
    if (!this.canInteract(context)) {
      return {
        success: false,
        type: 'disabled',
        target: this,
        message: this.disabledPrompt || 'Isso não pode ser usado agora.',
      };
    }

    const handled = this.handler?.(context, this);
    const result = handled ?? {
      success: true,
      type: 'interact',
      action: this.objectId,
      target: this,
      message: `${this.label} foi acionado.`,
    };
    if (result && typeof result === 'object' && !('target' in result)) result.target = this;
    this.dispatchEvent({ type: 'interact', result, context });
    return result;
  }

  reset() {
    this.enabled = this.initialState.enabled;
    this.setActive(this.initialState.active);
    this.dispatchEvent({ type: 'reset' });
  }

  dispose() {
    this.traverse((object) => {
      object.geometry?.dispose?.();
      if (Array.isArray(object.material)) object.material.forEach((material) => material?.dispose?.());
      else object.material?.dispose?.();
    });
    this.removeFromParent();
  }
}

export default InteractiveObject;
