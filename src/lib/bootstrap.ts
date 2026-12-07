/**
 * One-shot bootstrap: guarantees demo data exists before first login.
 * Called from instrumentation (server start) and auth flows.
 * Uses dynamic imports to avoid module cycles (seed -> accounting -> db).
 */

let pending: Promise<void> | null = null;

export function ensureSeeded(): Promise<void> {
  if (!pending) {
    pending = (async () => {
      const { runSeedIfEmpty } = await import('./seed');
      runSeedIfEmpty();
    })().catch((e) => {
      console.error('[bfo] seed failed:', e);
      pending = null;
      throw e;
    });
  }
  return pending;
}
