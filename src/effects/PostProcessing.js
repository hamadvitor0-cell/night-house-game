import {
  ClampToEdgeWrapping,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  WebGLRenderTarget,
} from 'three';
import { VHSFragmentShader, VHSVertexShader, createVHSUniforms } from './VHSShader.js';

const clamp01 = (value) => Math.min(1, Math.max(0, Number(value) || 0));

export class PostProcessing {
  constructor(renderer, options = {}) {
    this.renderer = renderer;
    this.enabled = options.enabled !== false;
    this.supported = Boolean(
      renderer
      && typeof renderer.render === 'function'
      && typeof renderer.setRenderTarget === 'function',
    );
    this.fallbackReason = this.supported ? '' : 'WebGLRenderTarget não está disponível; usando renderização direta.';
    this._warned = false;
    this._disposed = false;
    this._startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.uniforms = createVHSUniforms(options);

    if (!this.supported) return;

    try {
      this.renderTarget = new WebGLRenderTarget(1, 1, {
        minFilter: LinearFilter,
        magFilter: LinearFilter,
        wrapS: ClampToEdgeWrapping,
        wrapT: ClampToEdgeWrapping,
        format: RGBAFormat,
        type: UnsignedByteType,
        depthBuffer: true,
        stencilBuffer: false,
      });
      this.renderTarget.texture.name = 'NightHouse.PostProcessingTarget';

      this.material = new ShaderMaterial({
        name: 'NightHouse.VHSMaterial',
        uniforms: this.uniforms,
        vertexShader: VHSVertexShader,
        fragmentShader: VHSFragmentShader,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      });
      this.quad = new Mesh(new PlaneGeometry(2, 2), this.material);
      this.quad.frustumCulled = false;
      this.postScene = new Scene();
      this.postScene.add(this.quad);
      this.postCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

      const size = renderer.getSize?.(new Vector2()) ?? new Vector2(1, 1);
      this.resize(size.x || 1, size.y || 1, renderer.getPixelRatio?.() ?? 1);
    } catch (error) {
      this._disableWithFallback('Falha ao inicializar o efeito VHS.', error);
    }
  }

  get isSupported() {
    return this.supported;
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
  }

  setIntensity(value) {
    this.uniforms.intensity.value = clamp01(value);
  }

  setChase(active, amount = 1) {
    this.uniforms.chaseAmount.value = active ? clamp01(amount) : 0;
  }

  resize(width, height, pixelRatio = this.renderer?.getPixelRatio?.() ?? 1) {
    if (this._disposed) return;
    const safeWidth = Math.max(1, Math.floor(Number(width) || 1));
    const safeHeight = Math.max(1, Math.floor(Number(height) || 1));
    const safeRatio = Math.max(0.25, Math.min(2, Number(pixelRatio) || 1));
    const bufferWidth = Math.max(1, Math.floor(safeWidth * safeRatio));
    const bufferHeight = Math.max(1, Math.floor(safeHeight * safeRatio));

    this.uniforms.resolution.value.set(bufferWidth, bufferHeight);
    this.renderTarget?.setSize(bufferWidth, bufferHeight);
  }

  render(scene, camera, time) {
    if (this._disposed || !this.renderer || !scene || !camera) return false;

    if (!this.enabled || !this.supported || !this.renderTarget || !this.material) {
      return this._renderDirect(scene, camera);
    }

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.uniforms.time.value = Number.isFinite(time)
      ? Math.max(0, time)
      : (now - this._startedAt) / 1000;

    const previousTarget = this.renderer.getRenderTarget?.() ?? null;
    try {
      this.renderer.setRenderTarget(this.renderTarget);
      this.renderer.clear?.();
      this.renderer.render(scene, camera);

      this.uniforms.tDiffuse.value = this.renderTarget.texture;
      this.renderer.setRenderTarget(previousTarget);
      this.renderer.render(this.postScene, this.postCamera);
      return true;
    } catch (error) {
      this.renderer.setRenderTarget?.(previousTarget);
      this._disableWithFallback('O pós-processamento falhou durante a renderização.', error);
      return this._renderDirect(scene, camera);
    }
  }

  _renderDirect(scene, camera) {
    try {
      this.renderer.setRenderTarget?.(null);
      this.renderer.render(scene, camera);
      return true;
    } catch (error) {
      if (!this._warned) {
        console.warn('Night House não conseguiu renderizar a cena.', error);
        this._warned = true;
      }
      return false;
    }
  }

  _disableWithFallback(message, error) {
    this.supported = false;
    this.fallbackReason = message;
    if (!this._warned) {
      console.warn(`${message} A cena continuará sem pós-processamento.`, error);
      this._warned = true;
    }
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this.renderTarget?.dispose();
    this.quad?.geometry?.dispose();
    this.material?.dispose();
    this.postScene?.remove(this.quad);
    this.renderTarget = null;
    this.material = null;
    this.quad = null;
  }
}

export default PostProcessing;
