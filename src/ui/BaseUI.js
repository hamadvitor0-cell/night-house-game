export function findElement(root, id) {
  if (!root) return null;
  if (root.id === id) return root;
  return root.getElementById?.(id) ?? root.querySelector?.(`#${id}`) ?? null;
}

export function formatDuration(totalSeconds = 0) {
  const seconds = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainder = seconds % 60;
  const pair = (value) => String(value).padStart(2, '0');
  return hours > 0
    ? `${pair(hours)}:${pair(minutes)}:${pair(remainder)}`
    : `${pair(minutes)}:${pair(remainder)}`;
}

export class BaseUI extends EventTarget {
  constructor(id, options = {}) {
    super();
    this.document = options.document ?? globalThis.document ?? null;
    this.scope = options.root ?? this.document;
    this.element = findElement(this.scope, id) ?? findElement(this.document, id);
    this._listeners = [];
    this._lastFocused = null;
    this._onKeyDown = (event) => this._handleKeyboard(event);
    this.listen(this.element, 'keydown', this._onKeyDown);
    if (this.element?.classList.contains('is-hidden')) {
      this.element.setAttribute('aria-hidden', 'true');
      if ('inert' in this.element) this.element.inert = true;
    }
  }

  find(id) {
    return findElement(this.scope, id) ?? findElement(this.document, id);
  }

  listen(target, type, handler, options) {
    if (!target?.addEventListener) return;
    target.addEventListener(type, handler, options);
    this._listeners.push({ target, type, handler, options });
  }

  emit(type, detail = {}) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  show({ focus = true } = {}) {
    if (!this.element) return;
    this._lastFocused = this.document?.activeElement ?? null;
    this.element.classList.remove('is-hidden');
    this.element.classList.add('is-active');
    this.element.setAttribute('aria-hidden', 'false');
    if ('inert' in this.element) this.element.inert = false;
    if (focus) requestAnimationFrame(() => this.focusFirst());
  }

  hide({ restoreFocus = false } = {}) {
    if (!this.element) return;
    this.element.classList.add('is-hidden');
    this.element.classList.remove('is-active');
    this.element.setAttribute('aria-hidden', 'true');
    if ('inert' in this.element) this.element.inert = true;
    if (restoreFocus && this._lastFocused?.isConnected) this._lastFocused.focus?.();
  }

  focusFirst() {
    const focusable = this.getFocusable();
    focusable[0]?.focus();
  }

  getFocusable() {
    if (!this.element) return [];
    return [...this.element.querySelectorAll(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
    )].filter((item) => !item.closest('.is-hidden') && !item.hidden);
  }

  _handleKeyboard(event) {
    if (event.key !== 'Tab' || !this.element?.classList.contains('is-active')) return;
    const focusable = this.getFocusable();
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable.at(-1);
    if (event.shiftKey && this.document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && this.document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  dispose() {
    for (const { target, type, handler, options } of this._listeners) {
      target.removeEventListener(type, handler, options);
    }
    this._listeners.length = 0;
  }
}

export default BaseUI;
