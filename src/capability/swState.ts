// Records the outcome of the service worker registration so the capability
// check can report it (a failure is shown, not swallowed).
export interface SwState {
  state: 'not-attempted' | 'pending' | 'ok' | 'error';
  error?: string;
}

export const swState: SwState = { state: 'not-attempted' };

export function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return;
  swState.state = 'pending';
  navigator.serviceWorker
    .register('/sw.js')
    .then(() => {
      swState.state = 'ok';
    })
    .catch((err: unknown) => {
      swState.state = 'error';
      swState.error = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    });
}
