const BLOCKED_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyE', 'KeyF', 'KeyC', 'ControlLeft', 'ControlRight', 'ShiftLeft', 'ShiftRight', 'Tab', 'Escape', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'KeyQ']);

export class InputManager extends EventTarget {
  constructor(canvas) {
    super();
    this.canvas = canvas;
    this.keys = new Set();
    this.justPressed = new Set();
    this.mouseDelta = { x: 0, y: 0 };
    this.pointerLocked = false;
    this.enabled = true;
    this.bindEvents();
  }

  bindEvents() {
    window.addEventListener('keydown', (event) => {
      if (BLOCKED_KEYS.has(event.code)) event.preventDefault();
      if (!this.keys.has(event.code)) this.justPressed.add(event.code);
      this.keys.add(event.code);
    });
    window.addEventListener('keyup', (event) => this.keys.delete(event.code));
    window.addEventListener('blur', () => this.reset());
    document.addEventListener('mousemove', (event) => {
      if (!this.pointerLocked || !this.enabled) return;
      this.mouseDelta.x += event.movementX;
      this.mouseDelta.y += event.movementY;
    });
    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
      this.dispatchEvent(new CustomEvent('pointerlock', { detail: this.pointerLocked }));
    });
    this.canvas.addEventListener('click', () => {
      if (this.enabled && !this.pointerLocked) this.lockPointer();
    });
  }

  lockPointer() {
    this.canvas.requestPointerLock?.();
  }

  unlockPointer() {
    if (this.pointerLocked) document.exitPointerLock?.();
  }

  isDown(...codes) {
    return codes.some((code) => this.keys.has(code));
  }

  consume(code) {
    const pressed = this.justPressed.has(code);
    this.justPressed.delete(code);
    return pressed;
  }

  consumeMouseDelta() {
    const delta = { ...this.mouseDelta };
    this.mouseDelta.x = 0;
    this.mouseDelta.y = 0;
    return delta;
  }

  endFrame() {
    this.justPressed.clear();
    this.mouseDelta.x = 0;
    this.mouseDelta.y = 0;
  }

  reset() {
    this.keys.clear();
    this.justPressed.clear();
    this.consumeMouseDelta();
  }
}
