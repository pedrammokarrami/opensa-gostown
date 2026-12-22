/**
 * Split a build group (textures/models/…) into roughly equal ~50MB chunks so a dropped download
 * re-fetches one chunk, not the whole 500MB archive (the loader caches per chunk).
 *
 * Assignment is a **stable hash bucket** (`fnv1a(name) % N`, `N = ceil(total / target)`): an entry's
 * bucket depends only on its own name + N, so changing one file leaves the other chunks byte-identical
 * (their content hash — hence filename — stays the same and the browser cache survives a version bump).
 * A greedy fill of a sorted list would shift every boundary on a single insert and bust the cache.
 */

/** Target chunk size: ~16MB so every chunk stays under jsDelivr's 20MB per-file limit (CDN-fast downloads). */
export const TARGET_CHUNK_BYTES = 16 * 1024 * 1024;

/** Largest chunk we allow before re-hashing (19MB < jsDelivr's 20MB per-file limit). */
export const MAX_CHUNK_BYTES = 19 * 1024 * 1024;

/**
 * Group entries into hash buckets by `fnv1a(name) % N`, dropping empty buckets, and add buckets
 * until the largest one is within `maxBytes` (a single entry larger than that stays alone).
 * Sizes come out ~equal (many entries); the grouping is stable under add/remove of other entries.
 */
export function chunkByHash<T extends { name: string; size: number }>(
  entries: readonly T[],
  targetBytes = TARGET_CHUNK_BYTES,
  maxBytes = MAX_CHUNK_BYTES,
): T[][] {
  // An entry larger than maxBytes cannot be balanced with others: give it a chunk of its own, otherwise its
  // hash bucket stays overweight until it lands alone, splitting the group into hundreds of tiny chunks.
  const oversized = entries.filter((entry) => entry.size > maxBytes).map((entry) => [entry]);
  const regular = entries.filter((entry) => entry.size <= maxBytes);
  if (regular.length === 0) {
    return oversized;
  }
  const total = regular.reduce((sum, entry) => sum + entry.size, 0);
  const bucketsFor = (count: number): T[][] => {
    const buckets: T[][] = Array.from({ length: count }, () => []);
    for (const entry of regular) {
      buckets[fnv1a(entry.name) % count].push(entry);
    }

    return buckets;
  };
  const sizeOf = (bucket: T[]): number => bucket.reduce((sum, entry) => sum + entry.size, 0);
  let count = chunkCount(total, targetBytes);
  let buckets = bucketsFor(count);
  for (;;) {
    const overweight = buckets.filter((bucket) => sizeOf(bucket) > maxBytes);
    // A bucket holding one oversized entry cannot be split by name — leave it for its own URL.
    const unsplittable = overweight.every((bucket) => bucket.length === 1);
    if (overweight.length === 0 || unsplittable || count >= regular.length) {
      break;
    }
    count = Math.min(regular.length, count + Math.max(1, Math.ceil(count / 4)));
    buckets = bucketsFor(count);
  }

  return [...oversized, ...buckets.filter((bucket) => bucket.length > 0)];
}

/** Number of chunks for a group of `totalBytes` (at least one). */
export function chunkCount(totalBytes: number, targetBytes = TARGET_CHUNK_BYTES): number {
  return Math.max(1, Math.ceil(totalBytes / targetBytes));
}

/** 32-bit FNV-1a hash of `text` (unsigned). Deterministic across runs/platforms. */
export function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }

  return hash >>> 0;
}
