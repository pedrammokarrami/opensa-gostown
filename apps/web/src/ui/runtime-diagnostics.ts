import type { Game } from '@opensa/game';

import { type Mesh, Texture } from 'three';

export interface RuntimeDiagnostics extends ReturnType<Game['getRuntimeStats']> {
  at: string;
  cache: Record<string, number>;
  device: {
    deviceMemoryGb: null | number;
    dpr: number;
    gpu: string;
    hardwareConcurrency: null | number;
    heap: null | { limitMb: number; totalMb: number; usedMb: number };
    online: boolean;
    touch: boolean;
    userAgent: string;
    viewport: [number, number];
  };
  memoryEstimate: {
    /** Method + caveat: WebGL exposes no GPU-memory total, so this sums the loaded CPU-side buffers. */
    note: string;
    geometryMb: number;
    textureMb: number;
    totalMb: number;
  };
  save: null | {
    cameraAzimuth: number;
    clockMinutes: number;
    facing: number;
    player: [number, number, number];
    savedAt: number;
    weather: number;
  };
}

interface MemoryPerformance extends Performance {
  memory?: { jsHeapSizeLimit: number; totalJSHeapSize: number; usedJSHeapSize: number };
}

interface NavigatorDeviceMemory extends Navigator {
  deviceMemory?: number;
}

/** Live runtime + device snapshot for on-device acceptance (exposed on `window.__opensaDiagnostics`). */
export async function collectRuntimeDiagnostics(game: Game, canvas: HTMLCanvasElement): Promise<RuntimeDiagnostics> {
  const stats = game.getRuntimeStats();
  const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
  let gpu = 'unavailable';
  if (gl) {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    gpu = ext
      ? `${String(gl.getParameter(ext.UNMASKED_VENDOR_WEBGL))} / ${String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL))}`
      : 'extension unavailable';
  }
  const memory = (performance as MemoryPerformance).memory;
  const cache: Record<string, number> = {};
  if (typeof caches !== 'undefined') {
    for (const name of await caches.keys()) {
      cache[name] = (await (await caches.open(name)).keys()).length;
    }
  }
  let save: RuntimeDiagnostics['save'] = null;
  try {
    const raw = localStorage.getItem('opensa.save.v1.gostown');
    save = raw ? (JSON.parse(raw) as RuntimeDiagnostics['save']) : null;
  } catch {
    save = null;
  }
  const sources = sceneBufferBytes(game);
  const mb = (bytes: number): number => Math.round((bytes / 1048576) * 100) / 100;

  return {
    ...stats,
    at: new Date().toISOString(),
    cache,
    device: {
      deviceMemoryGb: (navigator as NavigatorDeviceMemory).deviceMemory ?? null,
      dpr: window.devicePixelRatio || 1,
      gpu,
      hardwareConcurrency: navigator.hardwareConcurrency ?? null,
      heap: memory
        ? {
            limitMb: Math.round(memory.jsHeapSizeLimit / 1048576),
            totalMb: Math.round(memory.totalJSHeapSize / 1048576),
            usedMb: Math.round(memory.usedJSHeapSize / 1048576),
          }
        : null,
      online: navigator.onLine,
      touch: navigator.maxTouchPoints > 0,
      userAgent: navigator.userAgent,
      viewport: [window.innerWidth, window.innerHeight],
    },
    memoryEstimate: {
      geometryMb: mb(sources.geometryBytes),
      note: 'WebGL exposes no GPU-memory total; this sums unique loaded geometry/texture buffer bytes (CPU-side estimate, not driver allocation).',
      textureMb: mb(sources.textureBytes),
      totalMb: mb(sources.geometryBytes + sources.textureBytes),
    },
    save,
  };
}

/** Sum the unique geometry + texture buffer bytes currently loaded in the scene (CPU-side estimate). */
function sceneBufferBytes(game: Game): { geometryBytes: number; textureBytes: number } {
  const geometries = new Set<Mesh['geometry']>();
  const textures = new Set<Texture>();
  game.getScene().traverse((node) => {
    if (!('isMesh' in node) || !(node as Mesh).isMesh) {
      return;
    }
    const mesh = node as Mesh;
    geometries.add(mesh.geometry);
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      for (const value of Object.values(material as unknown as Record<string, unknown>)) {
        if (value instanceof Texture) {
          textures.add(value);
        }
      }
    }
  });
  const buffers = new Set<ArrayBufferLike>();
  const count = (array: ArrayBufferView | undefined): number => {
    if (!array || buffers.has(array.buffer)) {
      return 0;
    }
    buffers.add(array.buffer);

    return array.byteLength;
  };
  let geometryBytes = 0;
  for (const geometry of geometries) {
    for (const attribute of Object.values(geometry.attributes)) {
      geometryBytes += count(attribute.array as ArrayBufferView);
    }
    geometryBytes += count(geometry.index?.array as ArrayBufferView | undefined);
  }
  let textureBytes = 0;
  for (const texture of textures) {
    const mipmaps = (texture as Texture & { mipmaps?: { data: ArrayBufferView }[] }).mipmaps;
    if (mipmaps && mipmaps.length > 0) {
      textureBytes += mipmaps.reduce((sum, mipmap) => sum + mipmap.data.byteLength, 0);
      continue;
    }
    const image = texture.image as undefined | { data?: ArrayBufferView; height?: number; width?: number };
    textureBytes += image?.data?.byteLength ?? (image?.width ?? 0) * (image?.height ?? 0) * 4;
  }

  return { geometryBytes, textureBytes };
}
