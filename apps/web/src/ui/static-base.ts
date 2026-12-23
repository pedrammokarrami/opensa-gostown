/** Whether a static base or a direct manifest URL was configured (at build time or runtime). */
export function hasStaticSource(): boolean {
  return Boolean(staticBase() || manifestOverride());
}

/** A `?manifest=` URL pointing straight at a game's manifest.json (e.g. a GitHub Release asset). */
export function manifestOverride(): string {
  try {
    return (new URLSearchParams(window.location.search).get('manifest') || '').trim();
  } catch {
    return '';
  }
}

/**
 * Where the built game archives (`static/games/<game>-<version>/`) are served from.
 *
 * `VITE_STATIC_URL` is the build-time base. A `?static=` query parameter or a saved
 * `opensa.static-url` value overrides it at runtime, so a page can point at the hosted
 * chunks without rebuilding (e.g. when the archives live on a CDN). Empty ⇒ same origin.
 */
export function staticBase(): string {
  let override = '';
  try {
    override = new URLSearchParams(window.location.search).get('static') || '';
    if (!override && typeof localStorage !== 'undefined') {
      override = localStorage.getItem('opensa.static-url') || '';
    }
  } catch {
    override = '';
  }
  const env = import.meta.env as undefined | { VITE_STATIC_URL?: string };
  const base = override || env?.VITE_STATIC_URL || DEFAULT_STATIC_URL;

  return base.trim().replace(/\/+$/, '');
}

/**
 * No hosted game archives are configured by default: the publicly hosted Gostown chunks were disabled
 * pending the Gostown Paradise Team's written permission. Supply a licensed static base through
 * `VITE_STATIC_URL`, `?static=` or a saved `opensa.static-url` to enable a fetch game.
 */
const DEFAULT_STATIC_URL = '';
