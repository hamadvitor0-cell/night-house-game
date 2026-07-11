export class AssetManager {
  constructor() {
    this.assets = new Map();
  }

  set(key, value) {
    this.assets.set(key, value);
    return value;
  }

  get(key) {
    if (!this.assets.has(key)) throw new Error(`Asset não carregado: ${key}`);
    return this.assets.get(key);
  }

  has(key) {
    return this.assets.has(key);
  }

  async preload(onProgress = () => {}) {
    // A primeira versão usa geometria e áudio procedurais; a fila fica pronta para GLB/áudio reais.
    onProgress(1);
  }
}
