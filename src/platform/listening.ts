// Opens the microphone for the Listening Device: an unbroken stream of samples
// for scoring (through an AudioWorklet) and an analyser for the spectrogram.

export interface Listening {
  sampleRate: number;
  analyser: AnalyserNode;
  /** Closes the microphone. Safe to call more than once. */
  stop(): void;
}

export async function startListening(
  onSamples: (samples: Float32Array) => void,
  onStopped: (reason: 'interrupted' | 'ended') => void,
): Promise<Listening> {
  if (!navigator.mediaDevices?.getUserMedia || typeof AudioWorkletNode === 'undefined') {
    throw new Error('This device cannot listen');
  }
  // Echo cancelling, noise removal and auto-volume would flatten the very sounds we want.
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
  let context: AudioContext | undefined;
  let closed = false;
  const stop = (): void => {
    if (closed) return;
    closed = true;
    stream.getTracks().forEach((track) => track.stop());
    void context?.close();
  };

  try {
    context = new AudioContext();
    await context.resume();
    await context.audioWorklet.addModule('/listen-worklet.js');
    const source = context.createMediaStreamSource(stream);
    const tap = new AudioWorkletNode(context, 'bigfoot-tap');
    tap.port.onmessage = (event: MessageEvent<Float32Array>) => {
      if (!closed) onSamples(event.data);
    };
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.4;
    source.connect(analyser);
    source.connect(tap);
    // Safari only runs a node that leads to the output, so end in a silent gain: nothing is played.
    const silent = context.createGain();
    silent.gain.value = 0;
    tap.connect(silent).connect(context.destination);

    context.onstatechange = () => {
      if (!closed && context && context.state !== 'running') {
        stop();
        onStopped('interrupted');
      }
    };
    const track = stream.getAudioTracks()[0];
    if (track) {
      track.onended = () => {
        if (!closed) {
          stop();
          onStopped('ended');
        }
      };
    }
    return { sampleRate: context.sampleRate, analyser, stop };
  } catch (err) {
    stop();
    throw err;
  }
}
