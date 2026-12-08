import './style.css';
import './ui/ui.css';
import { registerServiceWorker } from './capability/swState';
import { startApp } from './ui/app';

const root = document.getElementById('lab');
if (root) {
  startApp(root)
    .then(() => document.getElementById('diag')?.remove())
    .catch((err: unknown) => {
      const note = document.createElement('p');
      note.className = 'lab-fatal';
      note.textContent = `Something went wrong: ${err instanceof Error ? err.message : String(err)}`;
      root.replaceChildren(note);
    });
}
registerServiceWorker();
