import type { Mesh, WebGLRenderer } from 'three';

import {
  BlendFunction,
  BloomEffect,
  EffectComposer,
  EffectPass,
  GodRaysEffect,
  NormalPass,
  RenderPass as PpRenderPass,
  SMAAEffect,
  SSAOEffect,
  ToneMappingEffect,
  ToneMappingMode,
} from 'postprocessing';

import type { PassStats } from '../interfaces/runtime-stats.interface';

import type { BloomConfig, SkyConfig, SsaoConfig } from '../interfaces/config.interface';
import type { Plugin, PluginContext, RenderPass, RenderPipeline } from './plugin';

/** Bloom blur radius (mipmap blur) and luminance smoothing — fixed; intensity/threshold are config. */
const BLOOM_RADIUS = 0.7;
const BLOOM_SMOOTHING = 0.3;

/**
 * Post-processing host (pmndrs `postprocessing`): owns the single off-screen
 * `EffectComposer` and the effects that share it — **god rays** (from the sun mesh),
 * **bloom** and **ACES tone mapping**. Effects are separate `EffectPass`es toggled by
 * config (`.enabled`; a disabled pass is skipped, so it costs nothing). The composer is
 * the pipeline's render pass except in map-viewer mode, which falls back to a plain
 * (cheaper, natively-antialiased) render for the debug inspector.
 */
export class PostFxPlugin implements Plugin {
  readonly name = 'postfx';

  private bloom: BloomEffect | null = null;
  private bloomPass: EffectPass | null = null;
  private composer: EffectComposer | null = null;
  private readonly glowLayer: number;
  private godRays: GodRaysEffect | null = null;
  private godraysPass: EffectPass | null = null;
  private normalPass: NormalPass | null = null;
  private readonly passStats = new Map<string, PassStats>();
  private pass: null | RenderPass = null;
  private pipeline: null | RenderPipeline = null;
  private present = false;
  private ssao: null | SSAOEffect = null;
  private ssaoPass: EffectPass | null = null;
  private readonly sunSource: Mesh;
  private toneMapping: null | ToneMappingEffect = null;
  private tonePass: EffectPass | null = null;

  /**
   * `glowLayer` — render layer of glow point clouds (street-lamp coronas). It is hidden during the
   * SSAO normal prepass: the normals override material never writes `gl_PointSize`, so point sprites
   * would smear undefined-size phantom quads into the normal buffer, and SSAO then multiplies large
   * flickering dark squares onto facades behind lamps.
   */
  constructor(sunSource: Mesh, glowLayer: number) {
    this.sunSource = sunSource;
    this.glowLayer = glowLayer;
  }

  configChanged(config: PluginContext['config']): void {
    this.applyParams(config.graphics.sky, config.graphics.bloom, config.graphics.ssao);
  }

  dispose(): void {
    this.ensurePass(false);
    this.composer?.dispose();
  }

  install(context: PluginContext): void {
    const { bloom: bloomCfg, sky, ssao: ssaoCfg } = context.config.graphics;
    // No MSAA on the composer: a multisampled depth/stencil resolve can't be blitted alongside the
    // god-rays depth texture (GL_INVALID_OPERATION). Antialiasing is done by an SMAAEffect instead.
    const composer = new EffectComposer(context.renderer);
    const scenePass = new PpRenderPass(context.scene, context.camera);
    composer.addPass(scenePass);

    // Ambient occlusion: a scene-normals pass feeds an SSAO effect that multiply-darkens corners/contacts.
    const normalPass = new NormalPass(context.scene, context.camera);
    // Hide glow points (coronas) from the normals prepass — see the constructor doc for why.
    const { camera } = context;
    const glowLayer = this.glowLayer;
    const renderNormals = normalPass.render.bind(normalPass);
    normalPass.render = (...args: Parameters<NormalPass['render']>): void => {
      camera.layers.disable(glowLayer);
      renderNormals(...args);
      camera.layers.enable(glowLayer);
    };
    const ssao = new SSAOEffect(context.camera, normalPass.texture, {
      blendFunction: BlendFunction.MULTIPLY,
      fade: 0.02,
      intensity: ssaoCfg.intensity,
      luminanceInfluence: 0.6,
      radius: ssaoCfg.radius,
      resolutionScale: 0.5, // half-res AO — the cost saver
      samples: 9,
      worldDistanceFalloff: 100,
      worldDistanceThreshold: 300,
      worldProximityFalloff: 2,
      worldProximityThreshold: 6,
    });
    const ssaoPass = new EffectPass(context.camera, ssao);
    composer.addPass(normalPass);
    composer.addPass(ssaoPass);

    const godRays = new GodRaysEffect(context.camera, this.sunSource, {
      blendFunction: BlendFunction.SCREEN,
      decay: 0.92,
      density: sky.density,
      exposure: sky.exposure,
      resolutionScale: 0.5, // half-res — the dominant cost saver
      samples: 60,
      weight: sky.weight,
    });
    const bloom = new BloomEffect({
      intensity: bloomCfg.intensity,
      luminanceSmoothing: BLOOM_SMOOTHING,
      luminanceThreshold: bloomCfg.threshold,
      mipmapBlur: true,
      radius: BLOOM_RADIUS,
    });
    // NORMAL (not the effect's default SRC, which *ignores* opacity) so the blend opacity actually fades ACES
    // in/out over the clock window — at opacity 1 it's identical to SRC, so the full-night look is unchanged.
    const toneMapping = new ToneMappingEffect({
      blendFunction: BlendFunction.NORMAL,
      mode: ToneMappingMode.ACES_FILMIC,
    });
    // Order: light-emitting effects (god rays, bloom) → tone mapping → SMAA (antialias the final image).
    const godraysPass = new EffectPass(context.camera, godRays);
    const bloomPass = new EffectPass(context.camera, bloom);
    const tonePass = new EffectPass(context.camera, toneMapping);
    composer.addPass(godraysPass);
    composer.addPass(bloomPass);
    composer.addPass(tonePass);
    const smaaPass = new EffectPass(context.camera, new SMAAEffect());
    composer.addPass(smaaPass);

    this.profilePass('scene', scenePass);
    this.profilePass('normal', normalPass);
    this.profilePass('ssao', ssaoPass);
    this.profilePass('godrays', godraysPass);
    this.profilePass('bloom', bloomPass);
    this.profilePass('toneMapping', tonePass);
    this.profilePass('smaa', smaaPass);

    this.composer = composer;
    this.godRays = godRays;
    this.godraysPass = godraysPass;
    this.bloom = bloom;
    this.bloomPass = bloomPass;
    this.toneMapping = toneMapping;
    this.tonePass = tonePass;
    this.normalPass = normalPass;
    this.ssao = ssao;
    this.ssaoPass = ssaoPass;
    this.pipeline = context.pipeline;
    this.pass = { render: (): void => composer.render() };
    this.ensurePass(!context.config.mapViewer);
  }

  resize(width: number, height: number): void {
    this.composer?.setSize(width, height);
  }

  runtimeStats(): Record<string, PassStats> {
    const stats: Record<string, PassStats> = {};
    for (const [name, pass] of this.passStats) {
      stats[name] = pass;
    }

    return stats;
  }

  update(context: PluginContext): void {
    const { bloom, ssao, sun, toneMapping } = context.config.graphics;
    if (this.godraysPass) {
      this.godraysPass.enabled = sun.godrays && this.sunSource.visible; // shafts only when sun is up
    }
    if (this.bloomPass) {
      this.bloomPass.enabled = bloom.enabled;
    }
    if (this.normalPass && this.ssaoPass) {
      this.normalPass.enabled = ssao.enabled; // disabled = the extra normal render is skipped (zero cost)
      this.ssaoPass.enabled = ssao.enabled;
    }
    if (this.tonePass && this.toneMapping) {
      // ACES full-time (plan 038): one tone curve day and night over the unlit SA world.
      this.toneMapping.blendMode.opacity.value = 1;
      this.tonePass.enabled = toneMapping;
    }
    this.ensurePass(!context.config.mapViewer); // plain render in the map inspector
  }

  /** Push the configurable tuning into the live god-rays + bloom + SSAO materials. */
  private applyParams(sky: SkyConfig, bloom: BloomConfig, ssao: SsaoConfig): void {
    if (this.godRays) {
      const material = this.godRays.godRaysMaterial;
      material.density = sky.density;
      material.exposure = sky.exposure;
      material.weight = sky.weight;
    }
    if (this.bloom) {
      this.bloom.intensity = bloom.intensity;
      this.bloom.luminanceMaterial.threshold = bloom.threshold;
    }
    if (this.ssao) {
      this.ssao.ssaoMaterial.intensity = ssao.intensity;
      this.ssao.ssaoMaterial.radius = ssao.radius;
    }
  }

  /** Keep the composer in the pipeline iff post-FX should render (else a plain render). */
  private ensurePass(enabled: boolean): void {
    if (!this.pipeline || !this.pass || enabled === this.present) {
      return;
    }
    if (enabled) {
      this.pipeline.addPass(this.pass);
    } else {
      this.pipeline.removePass(this.pass);
    }
    this.present = enabled;
  }

  /** Wrap one composer pass to record its last-frame draw calls, triangles and CPU time. */
  private profilePass(name: string, pass: object): void {
    const target = pass as unknown as { render: (...args: unknown[]) => unknown };
    const original = target.render.bind(pass);
    target.render = (...args: unknown[]): unknown => {
      const renderer = args[0] as WebGLRenderer;
      const beforeCalls = renderer.info.render.calls;
      const beforeTriangles = renderer.info.render.triangles;
      const start = performance.now();
      const result = original(...args);
      this.passStats.set(name, {
        calls: renderer.info.render.calls - beforeCalls,
        ms: performance.now() - start,
        triangles: renderer.info.render.triangles - beforeTriangles,
      });

      return result;
    };
  }
}
