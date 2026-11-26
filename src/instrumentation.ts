export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { bootWorker } = await import('./lib/worker');
    bootWorker();
  }
}
