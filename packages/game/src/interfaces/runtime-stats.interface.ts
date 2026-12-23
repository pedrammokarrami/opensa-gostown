/** Per-render-pass profiling snapshot (draw calls, triangles and CPU time of the last render). */
export interface PassStats {
  calls: number;
  ms: number;
  triangles: number;
}

/** Live runtime measurement from the last rendered frames (for on-device performance tests). */
export interface RuntimeStats {
  /** Canvas backing-store size in pixels (CSS size × pixel ratio). */
  canvas: [number, number];
  drawCalls: number;
  /** Average frames per second over the recent frame window. */
  fps: number;
  /** Frames currently in the rolling measurement window. */
  frameCount: number;
  geometries: number;
  lines: number;
  /** 1% low FPS: frames per second at the 99th-percentile (slowest 1%) frame time. */
  low1Fps: number;
  /** 95th-percentile frame time in milliseconds. */
  p95FrameMs: number;
  /** Per-pass stats of the post-FX composer (scene, normal, SSAO, god rays, bloom, tone map, SMAA). */
  passes: Record<string, PassStats>;
  pixelRatio: number;
  points: number;
  textures: number;
  triangles: number;
  worstFrameMs: number;
}
