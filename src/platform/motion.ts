// Orientation readings (tilt and turn) for the capture coach.
export interface Orientation {
  beta: number;
  gamma: number;
  alpha: number;
}

interface PermissionApi {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

/** Call straight from a tap: iOS only allows the question from a tap. Resolves true when readings are allowed. */
export function requestOrientationAccess(): Promise<boolean> {
  const request = (DeviceOrientationEvent as unknown as PermissionApi).requestPermission;
  if (typeof request !== 'function') return Promise.resolve(true);
  return request
    .call(DeviceOrientationEvent)
    .then((state) => state === 'granted')
    .catch(() => false);
}

/** Calls `onReading` for each orientation event. Returns a function that stops listening. */
export function watchOrientation(onReading: (reading: Orientation) => void): () => void {
  const handler = (event: Event): void => {
    const e = event as DeviceOrientationEvent;
    onReading({ beta: e.beta ?? NaN, gamma: e.gamma ?? NaN, alpha: e.alpha ?? 0 });
  };
  window.addEventListener('deviceorientation', handler);
  return () => window.removeEventListener('deviceorientation', handler);
}
