import { errorDetail } from './report';
import { deleteDb, getValue, openDb, putValue } from './idb';
import { swState } from './swState';
import type { CapabilityTest, RunContext, TestOutcome } from './types';

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const MB = 1024 * 1024;

type AudioContextCtor = typeof AudioContext;

interface PermissionEventCtor {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

export function isStandalone(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
}

export function collectEnv(): Record<string, unknown> {
  return {
    userAgent: navigator.userAgent,
    origin: location.origin,
    secureContext: window.isSecureContext,
    standalone: isStandalone(),
    screen: `${screen.width}x${screen.height}`,
    viewport: `${window.innerWidth}x${window.innerHeight}`,
    devicePixelRatio: window.devicePixelRatio,
    language: navigator.language,
    online: navigator.onLine,
  };
}

function stopStream(stream: MediaStream | null): void {
  stream?.getTracks().forEach((track) => track.stop());
}

const envTest: CapabilityTest = {
  id: 'env',
  title: 'Environment',
  hint: 'Run this first, in Safari and again from the home-screen icon. It records whether the app is running installed.',
  async run() {
    const env = collectEnv();
    return { status: env.secureContext ? 'info' : 'fail', detail: env };
  },
};

const swTest: CapabilityTest = {
  id: 'serviceWorker',
  title: 'Service worker and offline cache',
  hint: 'Run after the page has loaded once online. Then turn on airplane mode, close the app, and reopen it.',
  async run() {
    const supported = 'serviceWorker' in navigator;
    if (!supported) return { status: 'fail', detail: { supported } };
    const registration = await navigator.serviceWorker.getRegistration();
    const cacheNames = 'caches' in window ? await caches.keys() : [];
    const ok = swState.state === 'ok' && registration?.active != null;
    return {
      status: ok ? 'pass' : 'warn',
      detail: {
        supported,
        registerState: swState.state,
        registerError: swState.error ?? null,
        scope: registration?.scope ?? null,
        activeState: registration?.active?.state ?? null,
        controlledByWorker: navigator.serviceWorker.controller != null,
        cacheNames,
      },
    };
  },
};

const idbTest: CapabilityTest = {
  id: 'indexedDb',
  title: 'IndexedDB stores a 2 MB file',
  hint: 'Writes and reads back a 2 MB Blob, then deletes it.',
  async run() {
    const name = 'bigfoot-capability-idb';
    let db: IDBDatabase | null = null;
    try {
      db = await openDb(name);
      const bytes = new Uint8Array(2 * MB);
      for (let i = 0; i < bytes.length; i += 1) bytes[i] = i % 251;
      await putValue(db, 'test', new Blob([bytes], { type: 'application/octet-stream' }));
      const back = await getValue(db, 'test');
      const sizeOk = back?.size === bytes.length;
      return { status: sizeOk ? 'pass' : 'fail', detail: { wroteBytes: bytes.length, readBytes: back?.size ?? null } };
    } finally {
      db?.close();
      await deleteDb(name);
    }
  },
};

const storageTest: CapabilityTest = {
  id: 'storageCapacity',
  title: 'Storage capacity (takes a while)',
  hint: 'Writes 10 MB files until it fails or reaches 200 MB, then deletes them. Wait for the result.',
  async run() {
    const name = 'bigfoot-capability-capacity';
    const detail: Record<string, unknown> = {};
    const storage = navigator.storage as StorageManager | undefined;
    if (storage?.estimate) {
      const estimate = await storage.estimate();
      detail.estimateQuotaMB = estimate.quota != null ? Math.round(estimate.quota / MB) : null;
      detail.estimateUsageMB = estimate.usage != null ? Math.round(estimate.usage / MB) : null;
    }
    if (storage?.persist) {
      try {
        detail.persistGranted = await storage.persist();
      } catch (err) {
        detail.persistError = errorDetail(err);
      }
    }
    let db: IDBDatabase | null = null;
    let writtenMB = 0;
    const chunks = 20;
    try {
      await deleteDb(name); // clear anything an earlier aborted run left behind
      db = await openDb(name);
      const shared = new Uint8Array(10 * MB);
      for (let i = 0; i < chunks; i += 1) {
        const header = new Uint8Array(8);
        new DataView(header.buffer).setUint32(0, i);
        await putValue(db, `chunk-${i}`, new Blob([header, shared]));
        writtenMB += 10;
      }
      detail.stoppedBecause = 'reached the 200 MB cap';
    } catch (err) {
      detail.stoppedBecause = errorDetail(err);
    }
    db?.close();
    try {
      await deleteDb(name);
    } catch (err) {
      detail.cleanupError = errorDetail(err);
    }
    detail.writtenMB = writtenMB;
    return { status: writtenMB >= 50 ? 'pass' : 'warn', detail };
  },
};

const cameraTest: CapabilityTest = {
  id: 'camera',
  title: 'Back camera and photo capture',
  hint: 'Allow the camera. Point it at something for a moment.',
  async run(ctx: RunContext) {
    if (!navigator.mediaDevices?.getUserMedia) {
      return { status: 'fail', detail: { getUserMedia: false, standalone: isStandalone() } };
    }
    let stream: MediaStream | null = null;
    const video = document.createElement('video');
    video.playsInline = true;
    video.muted = true;
    video.className = 'preview-video';
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      video.srcObject = stream;
      ctx.preview.append(video);
      await video.play();
      for (let i = 0; i < 30 && video.videoWidth === 0; i += 1) await sleep(100);
      await sleep(1000);
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      canvas.getContext('2d')?.drawImage(video, 0, 0);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
      const settings = stream.getVideoTracks()[0]?.getSettings();
      return {
        status: blob && blob.size > 0 ? 'pass' : 'fail',
        detail: {
          standalone: isStandalone(),
          videoWidth: video.videoWidth,
          videoHeight: video.videoHeight,
          facingMode: settings?.facingMode ?? null,
          frameRate: settings?.frameRate ?? null,
          jpegBytes: blob?.size ?? 0,
        },
      };
    } catch (err) {
      return { status: 'fail', detail: { standalone: isStandalone(), error: errorDetail(err) } };
    } finally {
      stopStream(stream);
      video.remove();
    }
  },
};

const micTest: CapabilityTest = {
  id: 'microphone',
  title: 'Microphone, Web Audio and MediaRecorder',
  hint: 'Allow the mic, then make some noise (clap or talk) for about 4 seconds.',
  async run() {
    if (!navigator.mediaDevices?.getUserMedia) {
      return { status: 'fail', detail: { getUserMedia: false, standalone: isStandalone() } };
    }
    let stream: MediaStream | null = null;
    let audioCtx: AudioContext | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        video: false,
      });
      const Ctor: AudioContextCtor | undefined =
        window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext;
      if (!Ctor) return { status: 'fail', detail: { error: 'no AudioContext' } };
      audioCtx = new Ctor();
      await audioCtx.resume();
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 2048;
      source.connect(analyser);
      const samples = new Float32Array(analyser.fftSize);

      const mimes = ['audio/mp4', 'audio/mp4;codecs=mp4a.40.2', 'audio/aac', 'audio/webm', 'audio/webm;codecs=opus'];
      const hasRecorder = typeof MediaRecorder !== 'undefined';
      const supportedMimes = hasRecorder ? mimes.filter((m) => MediaRecorder.isTypeSupported(m)) : [];
      let recorded: Blob | null = null;
      let recorder: MediaRecorder | null = null;
      const chunks: Blob[] = [];
      let recorderError: unknown = null;
      if (hasRecorder) {
        try {
          const mime = supportedMimes[0];
          recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
          recorder.ondataavailable = (e) => {
            if (e.data.size > 0) chunks.push(e.data);
          };
          recorder.start();
        } catch (err) {
          recorderError = errorDetail(err);
        }
      }

      let peakRms = 0;
      const start = performance.now();
      while (performance.now() - start < 4000) {
        analyser.getFloatTimeDomainData(samples);
        let sum = 0;
        for (const s of samples) sum += s * s;
        peakRms = Math.max(peakRms, Math.sqrt(sum / samples.length));
        await sleep(50);
      }

      if (recorder && recorder.state !== 'inactive') {
        const stopped = new Promise<void>((resolve) => {
          recorder!.onstop = () => resolve();
        });
        recorder.stop();
        await stopped;
        recorded = new Blob(chunks, { type: recorder.mimeType });
      }

      return {
        status: peakRms > 0.001 ? 'pass' : 'warn',
        detail: {
          standalone: isStandalone(),
          sampleRate: audioCtx.sampleRate,
          contextState: audioCtx.state,
          hasAudioWorklet: audioCtx.audioWorklet != null,
          hasScriptProcessor: typeof audioCtx.createScriptProcessor === 'function',
          unprefixedAudioContext: typeof window.AudioContext !== 'undefined',
          peakRms: Number(peakRms.toFixed(4)),
          hasMediaRecorder: hasRecorder,
          supportedMimes,
          recorderMime: recorder?.mimeType ?? null,
          recordedBytes: recorded?.size ?? 0,
          recorderError,
        },
      };
    } catch (err) {
      return { status: 'fail', detail: { standalone: isStandalone(), error: errorDetail(err) } };
    } finally {
      stopStream(stream);
      await audioCtx?.close();
    }
  },
};

const speechTest: CapabilityTest = {
  id: 'speech',
  title: 'Read-aloud (speech synthesis)',
  hint: 'Turn the ringer switch on and the volume up. You should hear "Bigfoot lab test".',
  async run() {
    if (!('speechSynthesis' in window)) {
      return { status: 'fail', detail: { speechSynthesis: false } };
    }
    const synth = window.speechSynthesis;
    let voices = synth.getVoices();
    if (voices.length === 0) await sleep(1000);
    voices = synth.getVoices();
    const outcome = await new Promise<string>((resolve) => {
      const utterance = new SpeechSynthesisUtterance('Bigfoot lab test');
      utterance.onend = () => resolve('ended');
      utterance.onerror = (e) => resolve(`error: ${e.error}`);
      setTimeout(() => resolve('timeout'), 6000);
      synth.speak(utterance);
    });
    return {
      status: outcome === 'ended' ? 'pass' : 'warn',
      detail: {
        voiceCount: voices.length,
        englishVoices: voices.filter((v) => v.lang.startsWith('en')).length,
        outcome,
        hasSpeechRecognition: 'webkitSpeechRecognition' in window || 'SpeechRecognition' in window,
      },
    };
  },
};

const motionTest: CapabilityTest = {
  id: 'motion',
  title: 'Motion, orientation and compass',
  hint: 'Allow motion access, then slowly turn the device around for 3 seconds.',
  async run() {
    // requestPermission must be called synchronously from the tap, so it is
    // the first thing this function does (no await before it).
    const motionCtor = DeviceMotionEvent as unknown as PermissionEventCtor;
    const orientCtor = DeviceOrientationEvent as unknown as PermissionEventCtor;
    const motionPermission = motionCtor.requestPermission ? motionCtor.requestPermission() : Promise.resolve('not-required');
    const detail: Record<string, unknown> = {};
    try {
      detail.motionPermission = await motionPermission;
      detail.orientationPermission = orientCtor.requestPermission
        ? await orientCtor.requestPermission()
        : 'not-required';
    } catch (err) {
      return { status: 'fail', detail: { ...detail, error: errorDetail(err) } };
    }

    let motionEvents = 0;
    let orientationEvents = 0;
    let lastMotion: Record<string, unknown> | null = null;
    let lastOrientation: Record<string, unknown> | null = null;
    const onMotion = (e: DeviceMotionEvent): void => {
      motionEvents += 1;
      const g = e.accelerationIncludingGravity;
      lastMotion = {
        accelGravity: g ? [g.x, g.y, g.z] : null,
        rotationRate: e.rotationRate ? [e.rotationRate.alpha, e.rotationRate.beta, e.rotationRate.gamma] : null,
        intervalMs: e.interval,
      };
    };
    const onOrientation = (e: DeviceOrientationEvent): void => {
      orientationEvents += 1;
      const compass = e as DeviceOrientationEvent & {
        webkitCompassHeading?: number;
        webkitCompassAccuracy?: number;
      };
      lastOrientation = {
        alpha: e.alpha,
        beta: e.beta,
        gamma: e.gamma,
        webkitCompassHeading: compass.webkitCompassHeading ?? null,
        webkitCompassAccuracy: compass.webkitCompassAccuracy ?? null,
      };
    };
    window.addEventListener('devicemotion', onMotion);
    window.addEventListener('deviceorientation', onOrientation);
    await sleep(3000);
    window.removeEventListener('devicemotion', onMotion);
    window.removeEventListener('deviceorientation', onOrientation);

    detail.motionEventsPer3s = motionEvents;
    detail.orientationEventsPer3s = orientationEvents;
    detail.lastMotion = lastMotion;
    detail.lastOrientation = lastOrientation;
    const hasCompass =
      lastOrientation != null && (lastOrientation as Record<string, unknown>).webkitCompassHeading != null;
    detail.hasCompassHeading = hasCompass;
    return { status: motionEvents > 0 && orientationEvents > 0 && hasCompass ? 'pass' : 'warn', detail };
  },
};

const featuresTest: CapabilityTest = {
  id: 'features',
  title: 'Browser feature checklist',
  hint: 'Just run it. No permissions needed.',
  async run() {
    const nav = navigator as Navigator & { canShare?: unknown; wakeLock?: unknown };
    const detail: Record<string, unknown> = {
      wakeLock: 'wakeLock' in navigator,
      share: typeof nav.share === 'function',
      canShare: typeof nav.canShare === 'function',
      structuredClone: typeof structuredClone === 'function',
      randomUUID: typeof crypto.randomUUID === 'function',
      offscreenCanvas: typeof OffscreenCanvas !== 'undefined',
      createImageBitmap: typeof createImageBitmap === 'function',
      blobArrayBuffer: typeof Blob.prototype.arrayBuffer === 'function',
      audioWorklet: typeof AudioWorkletNode !== 'undefined',
      mediaRecorder: typeof MediaRecorder !== 'undefined',
      resizeObserver: typeof ResizeObserver !== 'undefined',
      cssPixelated: CSS.supports('image-rendering', 'pixelated'),
      cssAspectRatio: CSS.supports('aspect-ratio', '1 / 1'),
      cssEnvSafeArea: CSS.supports('padding-top', 'env(safe-area-inset-top)'),
      fileSystemAccess: 'showSaveFilePicker' in window,
      opfs: typeof navigator.storage?.getDirectory === 'function',
    };
    return { status: 'info', detail };
  },
};

const downloadTest: CapabilityTest = {
  id: 'saveDownload',
  title: 'Save a file: download link',
  hint: 'Tap Run. Then look for a download prompt or a file in the Files app (Downloads). Tell Claude what happened.',
  async run() {
    const blob = new Blob(['Bigfoot Lab download test\n'], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'bigfoot-download-test.txt';
    document.body.append(link);
    link.click();
    link.remove();
    await sleep(2000);
    URL.revokeObjectURL(url);
    return {
      status: 'info',
      detail: { standalone: isStandalone(), note: 'Click was dispatched. Confirm on screen whether a file was saved.' },
    };
  },
};

const shareTest: CapabilityTest = {
  id: 'saveShare',
  title: 'Save a file: share sheet',
  hint: 'Tap Run. A share sheet should appear. Choose Save to Files, or cancel it.',
  async run() {
    const nav = navigator as Navigator & {
      canShare?: (data: ShareData) => boolean;
      share?: (data: ShareData) => Promise<void>;
    };
    if (typeof nav.share !== 'function') return { status: 'warn', detail: { share: false } };
    const file = new File(['Bigfoot Lab share test\n'], 'bigfoot-share-test.txt', { type: 'text/plain' });
    const canShareFiles = typeof nav.canShare === 'function' ? nav.canShare({ files: [file] }) : false;
    if (!canShareFiles) return { status: 'warn', detail: { share: true, canShareFiles } };
    try {
      await nav.share({ files: [file], title: 'Bigfoot Lab test' });
      return { status: 'pass', detail: { canShareFiles, result: 'shared' } };
    } catch (err) {
      const detail = errorDetail(err);
      return { status: detail.name === 'AbortError' ? 'info' : 'fail', detail: { canShareFiles, error: detail } };
    }
  },
};

const fpsTest: CapabilityTest = {
  id: 'canvasFps',
  title: 'Canvas animation speed',
  hint: 'Runs a 3 second drawing test.',
  async run(ctx: RunContext) {
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 480;
    canvas.className = 'preview-canvas';
    ctx.preview.append(canvas);
    const g = canvas.getContext('2d');
    if (!g) {
      canvas.remove();
      return { status: 'fail', detail: { error: 'no 2d context' } };
    }
    const frameTimes: number[] = [];
    await new Promise<void>((resolve) => {
      const begin = performance.now();
      let last = begin;
      const tick = (now: number): void => {
        frameTimes.push(now - last);
        last = now;
        g.fillStyle = '#0b1410';
        g.fillRect(0, 0, canvas.width, canvas.height);
        for (let i = 0; i < 300; i += 1) {
          g.fillStyle = i % 2 === 0 ? '#f5a623' : '#6fcf3f';
          g.fillRect((i * 37 + now / 8) % canvas.width, (i * 53) % canvas.height, 16, 16);
        }
        if (now - begin < 3000) requestAnimationFrame(tick);
        else resolve();
      };
      requestAnimationFrame(tick);
    });
    canvas.remove();
    const usable = frameTimes.slice(1);
    const avg = usable.reduce((a, b) => a + b, 0) / Math.max(usable.length, 1);
    const worst = Math.max(...usable, 0);
    const fps = avg > 0 ? 1000 / avg : 0;
    return {
      status: fps >= 25 ? 'pass' : 'warn',
      detail: { averageFps: Number(fps.toFixed(1)), worstFrameMs: Number(worst.toFixed(1)), frames: usable.length },
    };
  },
};

const networkTest: CapabilityTest = {
  id: 'network',
  title: 'Third-party requests check',
  hint: 'Lists every resource the page loaded. It should all be from this site.',
  async run() {
    const entries = performance.getEntriesByType('resource');
    const crossOrigin = entries.map((e) => e.name).filter((name) => new URL(name).origin !== location.origin);
    return {
      status: crossOrigin.length === 0 ? 'pass' : 'fail',
      detail: { resourcesLoaded: entries.length, crossOriginCount: crossOrigin.length, crossOrigin: crossOrigin.slice(0, 10) },
    };
  },
};

export const capabilityTests: CapabilityTest[] = [
  envTest,
  swTest,
  idbTest,
  storageTest,
  cameraTest,
  micTest,
  speechTest,
  motionTest,
  featuresTest,
  downloadTest,
  shareTest,
  fpsTest,
  networkTest,
];

export type { TestOutcome };
