function customEvent(type, detail) {
  if (typeof CustomEvent === 'function') return new CustomEvent(type, { detail });
  const event = new Event(type);
  Object.defineProperty(event, 'detail', { value: detail });
  return event;
}

function normalizeItem(item) {
  if (typeof item === 'string') return { id: item, name: item };
  if (!item || typeof item !== 'object' || !item.id) return null;
  return { ...item, id: String(item.id) };
}

export class InventoryManager extends EventTarget {
  constructor(capacity = 4) {
    super();
    this.capacity = Math.max(1, Number(capacity) || 4);
    this.slots = Array(this.capacity).fill(null);
    this.selectedIndex = 0;
  }

  get items() {
    return this.slots.filter(Boolean);
  }

  get selectedItem() {
    return this.slots[this.selectedIndex] ?? null;
  }

  get isFull() {
    return this.slots.every(Boolean);
  }

  add(item) {
    const normalized = normalizeItem(item);
    if (!normalized) {
      this._message('Este objeto não pode ser guardado.', 'error');
      return false;
    }
    if (this.has(normalized.id)) {
      this._message(`${normalized.name ?? 'O objeto'} já está no inventário.`, 'info');
      return false;
    }

    const emptyIndex = this.slots.indexOf(null);
    if (emptyIndex < 0) {
      this._message('Inventário cheio. Solte um objeto antes de pegar outro.', 'warning');
      return false;
    }

    this.slots[emptyIndex] = normalized;
    this.selectedIndex = emptyIndex;
    this._change('add', { item: { ...normalized }, index: emptyIndex });
    return true;
  }

  remove(id) {
    const index = this.slots.findIndex((item) => item?.id === id);
    if (index < 0) return null;
    const [item] = this.slots.splice(index, 1);
    this.slots.push(null);

    if (this.selectedIndex >= this.capacity) this.selectedIndex = this.capacity - 1;
    if (!this.slots[this.selectedIndex]) {
      const occupied = this.slots.findIndex(Boolean);
      this.selectedIndex = occupied >= 0 ? occupied : 0;
    }
    this._change('remove', { item: { ...item }, index });
    return item;
  }

  has(id) {
    return this.slots.some((item) => item?.id === id);
  }

  select(index) {
    const numericIndex = Number(index);
    if (!Number.isInteger(numericIndex) || numericIndex < 0 || numericIndex >= this.capacity) {
      return false;
    }
    this.selectedIndex = numericIndex;
    this._change('select', { index: numericIndex, item: this.selectedItem ? { ...this.selectedItem } : null });
    return true;
  }

  dropSelected() {
    const item = this.selectedItem;
    if (!item) {
      this._message('Não há nenhum objeto neste espaço.', 'info');
      return null;
    }
    const index = this.selectedIndex;
    this.slots[index] = null;
    this._change('drop', { item: { ...item }, index });
    return item;
  }

  serialize() {
    const serialized = this.slots.map((item, index) => (item ? { ...item, selected: index === this.selectedIndex } : null));
    // O snapshot continua sendo um array para poder ser entregue diretamente ao HUD.
    // As propriedades extras mantêm uma API descritiva para outros consumidores.
    serialized.version = 1;
    serialized.capacity = this.capacity;
    serialized.selectedIndex = this.selectedIndex;
    serialized.slots = this.slots.map((item) => (item ? { ...item } : null));
    return serialized;
  }

  restore(data) {
    if (!data || typeof data !== 'object') {
      this.reset();
      return false;
    }

    const source = Array.isArray(data) ? data : Array.isArray(data.slots) ? data.slots : Array.isArray(data.items) ? data.items : [];
    const restored = source.slice(0, this.capacity).map(normalizeItem);
    while (restored.length < this.capacity) restored.push(null);
    this.slots = restored;
    const selected = Number(data.selectedIndex);
    const markedSelected = restored.findIndex((item) => item?.selected);
    this.selectedIndex = Number.isInteger(selected) && selected >= 0 && selected < this.capacity
      ? selected
      : markedSelected >= 0 ? markedSelected : 0;
    this._change('restore');
    return true;
  }

  reset() {
    this.slots = Array(this.capacity).fill(null);
    this.selectedIndex = 0;
    this._change('reset');
  }

  _snapshot() {
    const snapshot = this.slots.map((item, index) => (item ? { ...item, selected: index === this.selectedIndex } : null));
    snapshot.capacity = this.capacity;
    snapshot.selectedIndex = this.selectedIndex;
    snapshot.selectedItem = this.selectedItem ? { ...this.selectedItem } : null;
    snapshot.slots = this.slots.map((item) => (item ? { ...item } : null));
    return snapshot;
  }

  _change(reason, extra = {}) {
    const detail = this._snapshot();
    Object.assign(detail, { reason, ...extra });
    this.dispatchEvent(customEvent('change', detail));
  }

  _message(text, level = 'info') {
    this.dispatchEvent(customEvent('message', { text, message: text, level }));
  }
}

export default InventoryManager;
