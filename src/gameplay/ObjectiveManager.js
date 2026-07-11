function customEvent(type, detail) {
  if (typeof CustomEvent === 'function') return new CustomEvent(type, { detail });
  const event = new Event(type);
  Object.defineProperty(event, 'detail', { value: detail });
  return event;
}

const REQUIRED_STEPS = Object.freeze([
  { id: 'energyKey', title: 'Encontre a chave da energia', description: 'Procure a chave que abre o acesso ao sistema elétrico.' },
  { id: 'fuse', title: 'Encontre o fusível', description: 'O quadro ainda precisa de um fusível de porcelana.' },
  { id: 'installFuse', title: 'Instale o fusível', description: 'Leve o fusível até o quadro de energia.' },
  { id: 'generator', title: 'Ligue o gerador', description: 'Ative o gerador para devolver energia à casa.' },
  { id: 'masterKey', title: 'Encontre a chave principal', description: 'Com a energia ligada, procure a chave da porta da frente.' },
  { id: 'unlockFrontDoor', title: 'Destranque a porta da frente', description: 'Use a chave principal na porta da frente.' },
  { id: 'escape', title: 'Escape da casa', description: 'Atravesse a porta da frente antes que ele alcance você.' },
]);

const OPTIONAL_STEPS = Object.freeze([
  { id: 'vhsTape', title: 'Encontre a fita VHS', description: 'Uma gravação antiga pode revelar o que aconteceu.', optional: true },
  { id: 'photograph', title: 'Encontre a fotografia rasgada', description: 'Uma lembrança foi deixada para trás.', optional: true },
  { id: 'diaryPage', title: 'Encontre a página do diário', description: 'O relato termina no meio de uma frase.', optional: true },
]);

const ITEM_NAMES = {
  energyKey: 'Chave da energia',
  fuse: 'Fusível de porcelana',
  masterKey: 'Chave principal',
  vhsTape: 'Fita VHS',
  photograph: 'Fotografia rasgada',
  diaryPage: 'Página do diário',
};

function token(value) {
  if (value && typeof value === 'object') {
    value = value.objectId ?? value.interactionId ?? value.doorId ?? value.itemId ?? value.userData?.id ?? value.id ?? value.name ?? value.type;
  }
  return String(value ?? '').replace(/[\s_-]/g, '').toLowerCase();
}

function detailValue(details, ...keys) {
  for (const key of keys) {
    if (details?.[key] != null) return details[key];
  }
  return undefined;
}

export class ObjectiveManager extends EventTarget {
  constructor() {
    super();
    this.reset(false);
  }

  get completed() {
    return this.currentIndex >= REQUIRED_STEPS.length;
  }

  getCurrentObjective() {
    const step = REQUIRED_STEPS[this.currentIndex];
    if (!step) {
      return { id: 'victory', title: 'Você escapou', description: 'A noite terminou. Por enquanto.', completed: true, active: false };
    }
    return { ...step, index: this.currentIndex, completed: false, active: true, optional: false };
  }

  getSteps() {
    const required = REQUIRED_STEPS.map((step, index) => ({
      ...step,
      index,
      optional: false,
      completed: index < this.currentIndex,
      active: index === this.currentIndex,
    }));
    const optional = OPTIONAL_STEPS.map((step) => ({
      ...step,
      completed: this.optionalCollected.has(step.id),
      active: false,
    }));
    return [...required, ...optional];
  }

  onItemCollected(id) {
    const itemId = typeof id === 'object'
      ? String(id.itemId ?? id.objectId ?? id.userData?.id ?? id.id ?? '')
      : String(id ?? '');
    const optional = OPTIONAL_STEPS.find((step) => step.id === itemId);
    if (optional) {
      if (this.optionalCollected.has(itemId)) return true;
      this.optionalCollected.add(itemId);
      this._message(`${ITEM_NAMES[itemId]} encontrada. Segredo opcional coletado.`, 'secret');
      this._emitUpdate('optional', itemId);
      return true;
    }

    if (!['energyKey', 'fuse', 'masterKey'].includes(itemId)) return false;
    if (this.collectedItems.has(itemId)) return true;
    const expected = REQUIRED_STEPS[this.currentIndex]?.id;
    if (expected !== itemId) {
      this._message(this._wrongItemMessage(itemId, expected), 'warning');
      return false;
    }

    this.collectedItems.add(itemId);
    this._completeStep(itemId, `${ITEM_NAMES[itemId]} coletada.`);
    return true;
  }

  handleWorldAction(action, details = {}) {
    if (action && typeof action === 'object') {
      details = action;
      action = action.action ?? action.type ?? action.id;
    }
    const actionToken = token(action);
    const target = token(detailValue(details, 'targetId', 'doorId', 'objectId', 'target'));
    const item = token(detailValue(details, 'itemId', 'item'));

    const isFuseInstall = ['installfuse', 'placefuse', 'insertfuse'].includes(actionToken)
      || (['use', 'useitem', 'interact', 'install'].includes(actionToken) && (target.includes('fusepanel') || target.includes('quadro')) && (!item || item === 'fuse'));
    if (isFuseInstall) return this._installFuse();

    const isGenerator = ['generator', 'startgenerator', 'activategenerator', 'turnongenerator', 'ligargerador'].includes(actionToken)
      || (['activate', 'use', 'interact'].includes(actionToken) && target.includes('generator'));
    if (isGenerator) return this._startGenerator();

    const isUnlock = ['unlock', 'unlockdoor', 'opendoor', 'destrancar'].includes(actionToken)
      || (['use', 'useitem', 'interact'].includes(actionToken) && target.includes('frontdoor'));
    if (isUnlock && (target.includes('frontdoor') || target.includes('portaentr') || target.includes('mainentrance') || (!target && item === 'masterkey'))) {
      return this._unlockFrontDoor();
    }

    const isEscape = ['escape', 'exit', 'leavehouse', 'victory', 'escapar', 'sair'].includes(actionToken)
      || (['enter', 'interact', 'cross'].includes(actionToken) && target.includes('exit'));
    if (isEscape) return this._escape();

    return false;
  }

  canUse(itemId, targetOrAction) {
    const item = token(itemId);
    const target = token(targetOrAction?.targetId ?? targetOrAction);

    if (item === 'energykey') {
      return this.collectedItems.has('energyKey')
        && !target.includes('frontdoor')
        && (!target || target.includes('energy') || target.includes('electrical') || target.includes('fuse') || target.includes('basement') || target.includes('cellar') || target.includes('door'));
    }
    if (item === 'fuse') {
      return this.currentIndex === 2 && this.collectedItems.has('fuse') && (!target || target.includes('fusepanel') || target.includes('quadro'));
    }
    if (item === 'masterkey') {
      return this.currentIndex === 5 && this.collectedItems.has('masterKey') && (!target || target.includes('frontdoor') || target.includes('portaentr') || target.includes('mainentrance'));
    }
    return false;
  }

  canUnlock(target, itemId) {
    const targetId = token(target);
    const requestedItem = token(itemId);
    if (targetId.includes('frontdoor') || targetId.includes('portaentr') || targetId.includes('mainentrance')) {
      return this.currentIndex === 5 && this.collectedItems.has('masterKey') && (!requestedItem || requestedItem === 'masterkey');
    }
    return this.collectedItems.has('energyKey') && (!requestedItem || requestedItem === 'energykey');
  }

  serialize() {
    return {
      version: 1,
      currentIndex: this.currentIndex,
      collectedItems: [...this.collectedItems],
      optionalCollected: [...this.optionalCollected],
      fuseInstalled: this.fuseInstalled,
      generatorRunning: this.generatorRunning,
      frontDoorUnlocked: this.frontDoorUnlocked,
      escaped: this.escaped,
    };
  }

  restore(data) {
    if (!data || typeof data !== 'object') {
      this.reset();
      return false;
    }
    const index = Math.floor(Number(data.currentIndex));
    this.currentIndex = Number.isFinite(index) ? Math.min(REQUIRED_STEPS.length, Math.max(0, index)) : 0;
    this.collectedItems = new Set(Array.isArray(data.collectedItems) ? data.collectedItems : []);
    this.optionalCollected = new Set(Array.isArray(data.optionalCollected) ? data.optionalCollected : []);
    this.fuseInstalled = Boolean(data.fuseInstalled || this.currentIndex > 2);
    this.generatorRunning = Boolean(data.generatorRunning || this.currentIndex > 3);
    this.frontDoorUnlocked = Boolean(data.frontDoorUnlocked || this.currentIndex > 5);
    this.escaped = Boolean(data.escaped || this.currentIndex >= REQUIRED_STEPS.length);
    this._victoryEmitted = this.escaped;
    this._emitUpdate('restore');
    return true;
  }

  reset(emit = true) {
    this.currentIndex = 0;
    this.collectedItems = new Set();
    this.optionalCollected = new Set();
    this.fuseInstalled = false;
    this.generatorRunning = false;
    this.frontDoorUnlocked = false;
    this.escaped = false;
    this._victoryEmitted = false;
    if (emit) this._emitUpdate('reset');
  }

  _installFuse() {
    if (this.currentIndex !== 2 || !this.collectedItems.has('fuse')) {
      this._message(this.currentIndex < 2 ? 'Você ainda precisa encontrar o fusível.' : 'O quadro não precisa de mais nada.', 'warning');
      return false;
    }
    this.fuseInstalled = true;
    this._completeStep('installFuse', 'O fusível encaixou. Agora ligue o gerador.');
    return true;
  }

  _startGenerator() {
    if (this.currentIndex !== 3 || !this.fuseInstalled) {
      this._message(this.fuseInstalled ? 'O gerador não responde agora.' : 'O gerador não funcionará sem o fusível.', 'warning');
      return false;
    }
    this.generatorRunning = true;
    this._completeStep('generator', 'O gerador rugiu. Alguma coisa ouviu o barulho.');
    return true;
  }

  _unlockFrontDoor() {
    if (this.currentIndex !== 5 || !this.collectedItems.has('masterKey')) {
      this._message('A porta da frente está trancada. Encontre a chave principal.', 'warning');
      return false;
    }
    this.frontDoorUnlocked = true;
    this._completeStep('unlockFrontDoor', 'A fechadura cedeu. Saia daqui!');
    return true;
  }

  _escape() {
    if (this.currentIndex !== 6 || !this.frontDoorUnlocked) {
      this._message('A porta da frente ainda está trancada.', 'warning');
      return false;
    }
    this.escaped = true;
    this._completeStep('escape', 'Você escapou da Casa da Noite.');
    if (!this._victoryEmitted) {
      this._victoryEmitted = true;
      this.dispatchEvent(customEvent('victory', { optionalCollected: [...this.optionalCollected], steps: this.getSteps() }));
    }
    return true;
  }

  _completeStep(expectedId, message) {
    if (REQUIRED_STEPS[this.currentIndex]?.id !== expectedId) return false;
    const completedStep = { ...REQUIRED_STEPS[this.currentIndex], index: this.currentIndex };
    this.currentIndex += 1;
    if (message) this._message(message, 'objective');
    this._emitUpdate('complete', completedStep.id, completedStep);
    return true;
  }

  _wrongItemMessage(itemId, expected) {
    if (itemId === 'fuse' && expected === 'energyKey') return 'O acesso ao sistema elétrico ainda está trancado.';
    if (itemId === 'masterKey' && !this.generatorRunning) return 'Você ainda não sabe onde procurar a chave principal.';
    return 'Conclua o objetivo atual antes de pegar este objeto.';
  }

  _emitUpdate(reason, id = null, completedStep = null) {
    this.dispatchEvent(customEvent('update', {
      reason,
      id,
      completedStep,
      current: this.getCurrentObjective(),
      steps: this.getSteps(),
      state: this.serialize(),
    }));
  }

  _message(text, level = 'info') {
    this.dispatchEvent(customEvent('message', { text, message: text, level }));
  }
}

export default ObjectiveManager;
