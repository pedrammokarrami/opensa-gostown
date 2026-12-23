import { PerspectiveCamera, Scene, WebGLRenderer } from 'three';

export interface RenderContext {
  camera: PerspectiveCamera;
  renderer: WebGLRenderer;
  scene: Scene;
}

/** Create the renderer/scene/camera the engine owns, bound to a canvas element. */
export function createRenderContext(canvas: HTMLCanvasElement): RenderContext {
  const renderer = new WebGLRenderer({ antialias: true, canvas });
  // Count every pass in a frame (the post-FX composer renders many passes; auto-reset would keep only the last).
  renderer.info.autoReset = false;
  // Phones report DPR 2–3; rendering full DPR with post-FX is fill-rate bound, so cap coarse-pointer devices
  // lower while keeping the desktop look unchanged.
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2));

  const width = canvas.clientWidth || canvas.width;
  const height = canvas.clientHeight || canvas.height;
  renderer.setSize(width, height, false);

  const camera = new PerspectiveCamera(60, width / height, 0.1, 100000);
  camera.position.set(0, 50, 100);

  return { camera, renderer, scene: new Scene() };
}
