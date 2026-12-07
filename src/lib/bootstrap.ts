/**
 * One-shot bootstrap: guarantees demo data exists before first login.
 * Called from instrumentation (server start) and auth flows.
 * Uses dynamic imports to avoid module cycles (seed -> accounting -> db).
 */

let pending: Promise<void> | null = null;

export function ensureSeeded(): Promise<void> {
  // Production accounts must be created by the registration/onboarding flow.
  // Demo identities use known credentials and must never be bootstrapped silently.
  if (process.env.NODE_ENV === 'production' && process.env.BFO_ENABLE_DEMO_SEED !== 'true') {
    return Promise.resolve();
  }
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
