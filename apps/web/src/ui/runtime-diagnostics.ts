import type { Game } from '@opensa/game';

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
    save,
  };
}
