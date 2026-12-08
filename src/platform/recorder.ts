// Records the microphone with MediaRecorder (AAC in an .m4a on iOS) and
// exposes an analyser so the screen can draw a live waveform.

export interface RecordingResult {
  blob: Blob;
  mime: string;
  durationMs: number;
}

export interface ActiveRecording {
  analyser: AnalyserNode;
  /** Stops, releases the microphone and returns the recording. */
  stop(): Promise<RecordingResult>;
}

const MIME_CHOICES = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'];

export async function startRecording(): Promise<ActiveRecording> {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    throw new Error('This device cannot record sound');
  }
  const mime = MIME_CHOICES.find((type) => MediaRecorder.isTypeSupported(type));
  if (!mime) throw new Error('This device has no sound format to record with');

  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const release = (context?: AudioContext): void => {
    stream.getTracks().forEach((track) => track.stop());
    void context?.close();
  };

  let context: AudioContext | undefined;
  try {
    context = new AudioContext();
    await context.resume();
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    // The microphone goes to the analyser only, never to the speaker.
    context.createMediaStreamSource(stream).connect(analyser);

    const recorder = new MediaRecorder(stream, { mimeType: mime });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    const started = performance.now();
    recorder.start();
    const owned = context;

    return {
      analyser,
      stop: () =>
        new Promise<RecordingResult>((resolve, reject) => {
          const durationMs = performance.now() - started;
          recorder.onerror = () => {
            release(owned);
            reject(new Error('The recording failed'));
          };
          recorder.onstop = () => {
            release(owned);
            resolve({ blob: new Blob(chunks, { type: recorder.mimeType || mime }), mime: recorder.mimeType || mime, durationMs });
          };
          recorder.stop();
        }),
    };
  } catch (err) {
    release(context);
    throw err;
  }
}
