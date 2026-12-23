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
  pixelRatio: number;
  points: number;
  textures: number;
  triangles: number;
  worstFrameMs: number;
}
