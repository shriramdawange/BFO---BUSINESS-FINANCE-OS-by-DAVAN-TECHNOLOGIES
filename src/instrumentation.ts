export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { ensureSeeded } = await import('./lib/bootstrap');
    try {
      await ensureSeeded();
    } catch (e) {
      console.error('[bfo] bootstrap seed failed', e);
    }
  }
}
