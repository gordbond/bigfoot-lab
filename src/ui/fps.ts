// Debug readout of the animation frame rate, switched on from Settings.
let box: HTMLDivElement | null = null;
let frame = 0;

export function setFpsVisible(visible: boolean): void {
  if (!visible) {
    if (box) {
      cancelAnimationFrame(frame);
      box.remove();
      box = null;
    }
    return;
  }
  if (box) return;
  const readout = document.createElement('div');
  readout.className = 'fps';
  document.body.append(readout);
  box = readout;
  let frames = 0;
  let last = performance.now();
  const tick = (now: number): void => {
    frames += 1;
    if (now - last >= 1000) {
      readout.textContent = `${Math.round((frames * 1000) / (now - last))} FPS`;
      frames = 0;
      last = now;
    }
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
}
