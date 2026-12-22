import type { Vec3 } from '@opensa/game/interfaces/world-adapter.interface';

import type { GameId } from './game-config';

/** The saved player/world state restored on the next page load (one slot per game). */
export interface SavedGame {
  /** Follow-camera orbit azimuth (yaw, radians). */
  cameraAzimuth: number;
  /** In-game clock (minutes since midnight). */
  clockMinutes: number;
  /** Player facing (yaw about GTA +Z, radians). */
  facing: number;
  game: GameId;
  /** Player world position (Z-up). */
  player: Vec3;
  /** Real time the state was saved (ms). */
  savedAt: number;
  version: 1;
  /** Timecyc weather index. */
  weather: number;
}

const SAVE_VERSION = 1;

export function clearSavedGame(game: GameId): void {
  try {
    localStorage.removeItem(saveKey(game));
  } catch {
    // Storage unavailable (private mode / blocked) — nothing to clear.
  }
}

/** Read the saved state for a game; null when absent, malformed or from another save version. */
export function readSavedGame(game: GameId): null | SavedGame {
  let raw: null | string = null;
  try {
    raw = localStorage.getItem(saveKey(game));
  } catch {
    return null;
  }
  if (!raw) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isSavedGame(parsed) || parsed.game !== game) {
    return null;
  }

  return parsed;
}

/** Store the game state in localStorage; returns false when storage is unavailable. */
export function writeSavedGame(state: Omit<SavedGame, 'version'>): boolean {
  const saved: SavedGame = { ...state, version: SAVE_VERSION };
  try {
    localStorage.setItem(saveKey(state.game), JSON.stringify(saved));

    return true;
  } catch {
    return false;
  }
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isSavedGame(value: unknown): value is SavedGame {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  const player = record.player;
  const playerOk =
    Array.isArray(player) && player.length === 3 && player.every((coordinate) => isFiniteNumber(coordinate));

  return (
    record.version === SAVE_VERSION &&
    typeof record.game === 'string' &&
    isFiniteNumber(record.savedAt) &&
    isFiniteNumber(record.clockMinutes) &&
    isFiniteNumber(record.weather) &&
    isFiniteNumber(record.facing) &&
    isFiniteNumber(record.cameraAzimuth) &&
    playerOk
  );
}

function saveKey(game: GameId): string {
  return `opensa.save.v${SAVE_VERSION}.${game}`;
}
