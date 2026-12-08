import {
  MAX_NOTE_MS,
  MIN_NOTE_MS,
  clockFromIso,
  isPermissionError,
  isQuotaError,
  noteTitle,
  recTime,
  shortDuration,
  stepIndex,
} from '../core/notes';
import { levelFromBytes, pushLevel } from '../core/waveform';
import { getNote, noteKeys, saveNote, type StoredNote } from '../platform/notes';
import { startRecording, type ActiveRecording } from '../platform/recorder';
import { el } from './dom';
import { arrowIcon, micIcon, playIcon, stopIcon } from './icons';
import type { App } from './screens';

const BAR_WIDTH = 6;
const BAR_GAP = 3;

type State = 'idle' | 'starting' | 'recording' | 'saving';

export function notesScreen(app: App): HTMLElement {
  const screen = el('div', 'lab-screen lab-plain lab-notes');
  const count = el('span', 'lab-notes-count', '');
  const close = el('button', 'lab-close', 'X');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close');
  close.addEventListener('click', () => app.go('home'));
  const bar = el('div', 'lab-bar lab-bar-red');
  bar.append(el('span', 'lab-bar-title', 'VOICE NOTES'), count, close);

  const record = el('button', 'lab-rec');
  record.type = 'button';
  const recStatus = el('div', 'lab-rec-status', 'TAP TO RECORD');
  const canvas = el('canvas', 'lab-wave');
  const message = el('p', 'lab-notes-msg');
  message.setAttribute('role', 'alert');

  const last = el('div', 'lab-last');
  const lastText = el('div', 'lab-last-text');
  const controls = el('div', 'lab-last-controls');
  const older = el('button', 'lab-step');
  older.type = 'button';
  older.setAttribute('aria-label', 'Older note');
  older.append(arrowIcon('left'));
  const newer = el('button', 'lab-step');
  newer.type = 'button';
  newer.setAttribute('aria-label', 'Newer note');
  newer.append(arrowIcon('right'));
  const play = el('button', 'lab-play');
  play.type = 'button';
  play.setAttribute('aria-label', 'Play this note');
  controls.append(older, play, newer);
  last.append(lastText, controls);
  last.hidden = true;

  screen.append(bar, record, recStatus, canvas, message, last);

  // ---- state ----
  let state: State = 'idle';
  let recording: ActiveRecording | null = null;
  let startedAt = 0;
  let history: number[] = [];
  let frame = 0;
  let clock = 0;
  let audio: HTMLAudioElement | null = null;
  let audioUrl = '';
  let keys: string[] = [];
  let index = 0;
  let lastNote: StoredNote | null = null;

  const setRecordFace = (mode: 'idle' | 'recording'): void => {
    record.replaceChildren(mode === 'recording' ? stopIcon('#f2e8c9') : micIcon());
    record.classList.toggle('recording', mode === 'recording');
    record.setAttribute('aria-label', mode === 'recording' ? 'Stop recording' : 'Record a note');
  };
  setRecordFace('idle');

  const setPlayFace = (playing: boolean): void => {
    play.replaceChildren(playing ? stopIcon() : playIcon());
  };
  setPlayFace(false);

  const stopPlayback = (): void => {
    if (audio) {
      audio.pause();
      audio = null;
    }
    if (audioUrl) {
      URL.revokeObjectURL(audioUrl);
      audioUrl = '';
    }
    setPlayFace(false);
  };

  const showNote = async (): Promise<void> => {
    lastNote = keys.length > 0 ? await getNote(keys[index] ?? '') : null;
    count.textContent = `${keys.length} ${keys.length === 1 ? 'NOTE' : 'NOTES'}`;
    last.hidden = lastNote === null;
    older.disabled = index <= 0;
    newer.disabled = index >= keys.length - 1;
    if (lastNote) {
      lastText.replaceChildren(
        el('div', 'lab-last-title', noteTitle(index, keys.length)),
        el('div', 'lab-last-detail', `${clockFromIso(lastNote.createdAt)} \u00b7 ${shortDuration(lastNote.durationMs)}`),
      );
    }
  };

  /** Reloads the list; `newest` jumps to the latest note (after saving one, and on opening). */
  const refreshNotes = async (newest: boolean): Promise<void> => {
    keys = await noteKeys();
    index = newest ? Math.max(0, keys.length - 1) : stepIndex(index, 0, keys.length);
    await showNote();
  };

  const step = (delta: number): void => {
    const next = stepIndex(index, delta, keys.length);
    if (next === index) return;
    stopPlayback();
    index = next;
    showNote().catch((err: unknown) => {
      message.textContent = failMessage(err);
    });
  };
  older.addEventListener('click', () => step(-1));
  newer.addEventListener('click', () => step(1));

  // ---- waveform ----
  const drawWave = (): void => {
    const ratio = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
    const height = Math.max(1, Math.round(canvas.clientHeight * ratio));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#f0553a';
    const step = (BAR_WIDTH + BAR_GAP) * ratio;
    const middle = height / 2;
    history.forEach((level, i) => {
      const barHeight = Math.max(ratio * 3, level * height);
      ctx.fillRect(Math.round(i * step), Math.round(middle - barHeight / 2), BAR_WIDTH * ratio, Math.round(barHeight));
    });
  };

  const tick = (): void => {
    if (!recording) return;
    const bytes = new Uint8Array(recording.analyser.fftSize);
    recording.analyser.getByteTimeDomainData(bytes);
    const maxBars = Math.max(1, Math.floor((canvas.clientWidth * (window.devicePixelRatio || 1)) / ((BAR_WIDTH + BAR_GAP) * (window.devicePixelRatio || 1))));
    history = pushLevel(history, levelFromBytes(bytes), maxBars);
    drawWave();
    frame = requestAnimationFrame(tick);
  };

  // ---- recording ----
  const failMessage = (err: unknown): string => {
    if (isPermissionError(err)) return 'THE MIC IS OFF. GROWN-UPS: CLOSE THE APP, OPEN IT AGAIN AND TAP ALLOW.';
    if (isQuotaError(err)) return 'NO ROOM LEFT TO SAVE. A GROWN-UP NEEDS TO FREE UP SPACE.';
    return `SOMETHING WENT WRONG: ${err instanceof Error ? err.message : String(err)}`;
  };

  const finish = async (reason?: string): Promise<void> => {
    if (state !== 'recording' || !recording) return;
    const active = recording;
    state = 'saving';
    recording = null;
    cancelAnimationFrame(frame);
    window.clearInterval(clock);
    recStatus.textContent = 'SAVING...';
    try {
      const result = await active.stop();
      history = [];
      drawWave();
      if (result.durationMs < MIN_NOTE_MS) {
        message.textContent = 'TOO SHORT. HOLD ON A BIT LONGER.';
      } else {
        await saveNote(result.blob, result.mime, result.durationMs);
        message.textContent = reason ?? 'SAVED!';
        await refreshNotes(true);
      }
    } catch (err) {
      message.textContent = failMessage(err);
    } finally {
      state = 'idle';
      setRecordFace('idle');
      recStatus.textContent = 'TAP TO RECORD';
    }
  };

  const begin = async (): Promise<void> => {
    state = 'starting';
    message.textContent = '';
    recStatus.textContent = 'STARTING...';
    stopPlayback();
    try {
      recording = await startRecording();
    } catch (err) {
      state = 'idle';
      recStatus.textContent = 'TAP TO RECORD';
      message.textContent = failMessage(err);
      return;
    }
    state = 'recording';
    startedAt = performance.now();
    history = [];
    setRecordFace('recording');
    recStatus.textContent = 'REC 00:00';
    clock = window.setInterval(() => {
      const elapsed = performance.now() - startedAt;
      recStatus.textContent = `REC ${recTime(elapsed)}`;
      if (elapsed >= MAX_NOTE_MS) void finish('SAVED! THAT WAS A LONG ONE.');
    }, 200);
    frame = requestAnimationFrame(tick);
  };

  record.addEventListener('click', () => {
    if (state === 'idle') void begin();
    else if (state === 'recording') void finish();
  });

  // The phone sleeping or another app coming forward stops the microphone, so keep what was said.
  const onHidden = (): void => {
    if (document.visibilityState === 'hidden' && state === 'recording') void finish('SAVED WHEN THE SCREEN WENT AWAY.');
  };
  document.addEventListener('visibilitychange', onHidden);

  // ---- playback ----
  play.addEventListener('click', () => {
    if (audio) {
      stopPlayback();
      return;
    }
    if (!lastNote) return;
    message.textContent = '';
    audioUrl = URL.createObjectURL(lastNote.blob);
    audio = new Audio(audioUrl);
    audio.addEventListener('ended', stopPlayback);
    setPlayFace(true);
    audio.play().catch((err: unknown) => {
      stopPlayback();
      message.textContent = `COULD NOT PLAY: ${err instanceof Error ? err.message : String(err)}`;
    });
  });

  app.onLeave(() => {
    document.removeEventListener('visibilitychange', onHidden);
    stopPlayback();
    // Leaving mid-note keeps it (and closes the microphone).
    if (state === 'recording') void finish().catch((err: unknown) => console.error(err));
  });

  refreshNotes(true).catch((err: unknown) => {
    message.textContent = failMessage(err);
  });
  return screen;
}
