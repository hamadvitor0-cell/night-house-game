import { BaseUI } from './BaseUI.js';

const clamp01 = (value) => Math.min(1, Math.max(0, Number(value) || 0));

function normalizeRatio(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return clamp01(number > 1 ? number / 100 : number);
}

export class HUD extends BaseUI {
  constructor(options = {}) {
    super('hud', options);
    this.currentObjective = this.find('current-objective');
    this.objectivesPanel = this.find('objectives-panel');
    this.objectivesList = this.find('objectives-list');
    this.optionalProgress = this.find('optional-progress');
    this.inventory = this.find('inventory');
    this.prompt = this.find('interaction-prompt');
    this.batteryFill = this.find('battery-fill');
    this.flashlightStatus = this.find('flashlight-status');
    this.chaseStatus = this.find('chase-status');
    this.notifications = this.find('notification-stack');
    this.hideVeil = this.find('hide-veil');
    this._notificationTimers = new Map();
    this._notificationId = 0;
    this._objectivesOpen = false;
    this.setInventory([]);
    this.setChase(false);
  }

  show() {
    this.clearNotifications();
    this.setHiddenMode(false);
    this.toggleObjectives(false);
    super.show({ focus: false });
  }

  hide() {
    super.hide();
    this.setPrompt('');
    this.setChase(false);
    this.toggleObjectives(false);
    this.setHiddenMode(false);
    this.clearNotifications();
  }

  setObjective(objective) {
    if (!this.currentObjective) return;
    const text = typeof objective === 'object'
      ? objective?.label ?? objective?.title ?? objective?.name ?? ''
      : objective;
    this.currentObjective.textContent = text || 'Explore a casa';
    this.currentObjective.classList.toggle('is-complete', Boolean(objective?.complete ?? objective?.completed));
  }

  setObjectives(objectives = [], optional = null) {
    if (!this.objectivesList) return;
    this.objectivesList.replaceChildren();
    const fragment = this.document.createDocumentFragment();
    let optionalTotal = 0;
    let optionalDone = 0;

    objectives.forEach((objective, index) => {
      const item = typeof objective === 'string' ? { label: objective } : (objective ?? {});
      const complete = Boolean(
        item.complete
        ?? item.completed
        ?? (item.status === 'complete' || item.status === 'done'),
      );
      const isOptional = Boolean(item.optional);
      if (isOptional) {
        optionalTotal += 1;
        if (complete) optionalDone += 1;
      }

      const row = this.document.createElement('li');
      row.className = complete ? 'is-complete' : '';
      if (isOptional) row.classList.add('is-optional');
      row.dataset.objectiveId = item.id ?? String(index);

      const marker = this.document.createElement('span');
      marker.className = 'objective-marker';
      marker.textContent = complete ? '✓' : String(index + 1).padStart(2, '0');
      marker.setAttribute('aria-hidden', 'true');
      const label = this.document.createElement('span');
      label.textContent = item.label ?? item.title ?? item.name ?? `Objetivo ${index + 1}`;
      row.append(marker, label);
      row.setAttribute('aria-label', `${label.textContent}: ${complete ? 'concluído' : 'pendente'}`);
      fragment.append(row);
    });
    this.objectivesList.append(fragment);

    if (optional && typeof optional === 'object') {
      optionalDone = Number(optional.completed ?? optional.found ?? optionalDone) || 0;
      optionalTotal = Number(optional.total ?? optionalTotal) || 0;
    } else if (typeof optional === 'string') {
      if (this.optionalProgress) this.optionalProgress.textContent = optional;
      return;
    }
    if (this.optionalProgress) {
      this.optionalProgress.textContent = optionalTotal > 0
        ? `ARQUIVOS OPCIONAIS ${optionalDone}/${optionalTotal}`
        : 'ARQUIVOS OPCIONAIS — NENHUM REGISTRO';
    }
  }

  setInventory(items = [], selectedIndex = -1) {
    if (!this.inventory || !this.document) return;
    if (!Array.isArray(items)) {
      const snapshot = items ?? {};
      selectedIndex = Number.isInteger(snapshot.selectedIndex) ? snapshot.selectedIndex : selectedIndex;
      items = snapshot.slots ?? snapshot.items ?? [];
    }
    this.inventory.replaceChildren();
    const normalized = Array.from({ length: 4 }, (_, index) => items[index] ?? null);
    normalized.forEach((item, index) => {
      const slot = this.document.createElement('li');
      slot.className = 'inventory-slot';
      slot.dataset.slot = String(index);
      const selected = index === selectedIndex || Boolean(item?.selected);
      slot.classList.toggle('is-selected', selected);
      slot.classList.toggle('is-empty', !item);
      slot.setAttribute('aria-current', selected ? 'true' : 'false');

      const number = this.document.createElement('span');
      number.className = 'slot-number';
      number.textContent = String(index + 1);
      const label = this.document.createElement('span');
      label.className = 'slot-label';
      label.textContent = typeof item === 'string'
        ? item
        : item?.shortName ?? item?.name ?? item?.label ?? 'Vazio';
      slot.title = item ? label.textContent : `Espaço ${index + 1} vazio`;
      slot.append(number, label);
      this.inventory.append(slot);
    });
  }

  setPrompt(prompt, key = 'E') {
    if (!this.prompt || !this.document) return;
    let config = typeof prompt === 'object' && prompt !== null ? prompt : { text: prompt, key };
    if (typeof prompt === 'string') {
      const keyedPrompt = prompt.trim().match(/^([A-Z0-9]+)\s{2,}(.+)$/i);
      if (keyedPrompt) config = { key: keyedPrompt[1], text: keyedPrompt[2] };
    }
    const text = config.text ?? config.label ?? '';
    this.prompt.replaceChildren();
    this.prompt.classList.toggle('is-visible', Boolean(text));
    if (!text) {
      this.prompt.setAttribute('aria-hidden', 'true');
      return;
    }
    const keyElement = this.document.createElement('kbd');
    keyElement.textContent = config.key ?? key;
    const label = this.document.createElement('span');
    label.textContent = text;
    this.prompt.append(keyElement, label);
    this.prompt.classList.toggle('is-hold', Boolean(config.hold));
    this.prompt.setAttribute('aria-hidden', 'false');
  }

  setBattery(value, flashlightOn = true) {
    const ratio = normalizeRatio(value);
    if (this.batteryFill) {
      this.batteryFill.style.setProperty('--battery-level', ratio.toFixed(3));
      this.batteryFill.style.width = `${Math.round(ratio * 100)}%`;
    }
    if (this.flashlightStatus) {
      this.flashlightStatus.classList.toggle('is-low', ratio <= 0.2);
      this.flashlightStatus.classList.toggle('is-empty', ratio <= 0.01);
      this.flashlightStatus.classList.toggle('is-off', !flashlightOn);
      this.flashlightStatus.setAttribute('aria-label', `Bateria da lanterna: ${Math.round(ratio * 100)}%${flashlightOn ? '' : ', desligada'}`);
    }
  }

  setChase(active, intensity = 1) {
    const chasing = Boolean(active);
    const amount = chasing ? clamp01(intensity) : 0;
    this.element?.classList.toggle('is-chasing', chasing);
    this.chaseStatus?.classList.toggle('is-active', chasing);
    this.chaseStatus?.setAttribute('aria-hidden', String(!chasing));
    this.chaseStatus?.style.setProperty('--danger-level', amount.toFixed(3));
  }

  notify(message, type = 'info', duration = 3200) {
    if (!message || !this.notifications || !this.document) return null;
    const id = ++this._notificationId;
    const notice = this.document.createElement('div');
    notice.className = `hud-notification notification-${type}`;
    notice.dataset.notificationId = String(id);
    notice.textContent = message;
    notice.setAttribute('role', type === 'danger' || type === 'error' ? 'alert' : 'status');
    this.notifications.append(notice);
    requestAnimationFrame(() => notice.classList.add('is-visible'));

    const timer = setTimeout(() => {
      notice.classList.remove('is-visible');
      const removeTimer = setTimeout(() => {
        notice.remove();
        this._notificationTimers.delete(`remove-${id}`);
      }, 280);
      this._notificationTimers.set(`remove-${id}`, removeTimer);
      this._notificationTimers.delete(id);
    }, Math.max(500, Number(duration) || 3200));
    this._notificationTimers.set(id, timer);
    return id;
  }

  clearNotifications() {
    for (const timer of this._notificationTimers.values()) clearTimeout(timer);
    this._notificationTimers.clear();
    this.notifications?.replaceChildren();
  }

  toggleObjectives(force) {
    this._objectivesOpen = typeof force === 'boolean' ? force : !this._objectivesOpen;
    this.objectivesPanel?.classList.toggle('is-hidden', !this._objectivesOpen);
    this.objectivesPanel?.classList.toggle('is-open', this._objectivesOpen);
    this.objectivesPanel?.setAttribute('aria-hidden', String(!this._objectivesOpen));
    return this._objectivesOpen;
  }

  setHiddenMode(active, message = 'Pressione E para sair') {
    const hidden = Boolean(active);
    this.hideVeil?.classList.toggle('is-hidden', !hidden);
    this.hideVeil?.classList.toggle('is-active', hidden);
    this.hideVeil?.setAttribute('aria-hidden', String(!hidden));
    const label = this.hideVeil?.querySelector('span');
    if (label) label.textContent = message;
    this.element?.classList.toggle('is-hidden-mode', hidden);
  }

  dispose() {
    this.clearNotifications();
    super.dispose();
  }
}

export default HUD;
