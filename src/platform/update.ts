// A new deploy installs a new service worker in the background. When it takes
// over, the page that is open is still the old one, so tell the app to reload.
export function watchForUpdate(onReady: () => void): void {
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return;
  // The first install also fires "controllerchange", and needs no reload.
  const hadController = navigator.serviceWorker.controller !== null;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) onReady();
  });
}
