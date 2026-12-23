export interface SeedMergeResult<T> {
  items: T[];
  nextSeenSeedIds: string[];
  addedCount: number;
}

/**
 * Merges new seed items into an existing user list by `id` without overwriting
 * user-modified items or resurrecting seed items the user previously deleted.
 */
export function mergeSeedItemsById<T extends { id: string }>(
  current: T[],
  seeds: T[],
  seenSeedIds: string[]
): SeedMergeResult<T> {
  const existingIds = new Set(current.map((item) => item.id));
  const seenSet = new Set(seenSeedIds);
  const toAdd: T[] = [];

  for (const seed of seeds) {
    if (!existingIds.has(seed.id) && !seenSet.has(seed.id)) {
      toAdd.push(seed);
    }
    seenSet.add(seed.id);
  }

  return {
    items: toAdd.length > 0 ? [...current, ...toAdd] : current,
    nextSeenSeedIds: Array.from(seenSet),
    addedCount: toAdd.length,
  };
}
