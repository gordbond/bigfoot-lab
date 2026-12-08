import { batchLabel, batches, formatBytes, storageLevel } from '../core/export';
import { isQuotaError } from '../core/notes';
import { downloadFiles, canShareFiles, shareFiles } from '../platform/share';
import { clearStore, loadFiles, storageEstimate, storeStats, type DataStore, type Estimate, type StoreStats } from '../platform/storage';
import { el } from './dom';
import type { App } from './screens';

function button(label: string, className: string, onClick: () => void): HTMLButtonElement {
  const node = el('button', `lab-btn ${className} lab-export-btn`, label);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

/** One kind of saved thing: how much there is, buttons to send it away in batches, and delete-all. */
function section(
  store: DataStore,
  title: string,
  unit: string,
  stats: StoreStats,
  message: HTMLElement,
  onChanged: () => void,
): HTMLElement {
  const node = el('div', 'lab-export-section');
  node.append(el('h3', 'lab-export-title', title));
  const count = stats.keys.length;
  node.append(el('p', 'lab-export-sum', count === 0 ? 'NOTHING SAVED YET' : `${count} ${unit} · ${formatBytes(stats.bytes)}`));
  if (count === 0) return node;

  for (const batch of batches(count)) {
    const keys = stats.keys.slice(batch.start, batch.end);
    let files: File[] | null = null;
    const send = button(`PACK ${unit} ${batchLabel(batch)}`, 'dim', () => {
      if (!files) {
        // First tap: get the files ready, so the second tap can open the share sheet straight away (iOS needs that).
        send.disabled = true;
        send.textContent = 'PACKING...';
        message.textContent = '';
        loadFiles(store, keys)
          .then((loaded) => {
            files = loaded;
            const size = formatBytes(loaded.reduce((sum, f) => sum + f.size, 0));
            send.textContent = `${canShareFiles(loaded) ? 'SHARE' : 'SAVE'} ${loaded.length} FILES · ${size}`;
            send.classList.remove('dim');
            send.classList.add('green');
            send.disabled = false;
          })
          .catch((err: unknown) => {
            send.disabled = false;
            send.textContent = `PACK ${unit} ${batchLabel(batch)}`;
            message.textContent = `COULD NOT PACK: ${err instanceof Error ? err.message : String(err)}`;
          });
        return;
      }
      if (canShareFiles(files)) {
        shareFiles(files)
          .then((result) => {
            message.textContent = result === 'shared' ? 'SENT! YOU CAN SEND THEM AGAIN IF YOU NEED TO.' : '';
          })
          .catch((err: unknown) => {
            message.textContent = `COULD NOT SHARE: ${err instanceof Error ? err.message : String(err)}`;
          });
      } else {
        downloadFiles(files);
        message.textContent = 'SAVING FILES. LOOK IN YOUR DOWNLOADS.';
      }
    });
    node.append(send);
  }

  // Delete-all is two steps, with a plain warning in between.
  const holder = el('div', 'lab-export-delete');
  const askDelete = button(`DELETE ALL ${unit}`, 'red', () => {
    holder.replaceChildren(
      el('p', 'lab-export-warn', `DELETE ALL ${count} ${unit}? THIS CANNOT BE UNDONE. SEND THEM TO A COMPUTER FIRST IF YOU WANT TO KEEP THEM.`),
      button('NO, KEEP THEM', 'green', () => holder.replaceChildren(askDelete)),
      button('YES, DELETE', 'red', () => {
        clearStore(store)
          .then(() => {
            message.textContent = `ALL ${unit} DELETED.`;
            onChanged();
          })
          .catch((err: unknown) => {
            message.textContent = isQuotaError(err) ? 'COULD NOT DELETE.' : `COULD NOT DELETE: ${err instanceof Error ? err.message : String(err)}`;
          });
      }),
    );
  });
  holder.append(askDelete);
  node.append(holder);
  return node;
}

export function exportScreen(app: App): HTMLElement {
  const screen = el('div', 'lab-screen lab-plain lab-export-screen');
  const close = el('button', 'lab-close', 'X');
  close.type = 'button';
  close.setAttribute('aria-label', 'Back to settings');
  close.addEventListener('click', () => app.go('settings'));
  const bar = el('div', 'lab-bar');
  bar.append(el('span', 'lab-bar-title', 'EXPORT'), close);
  const content = el('div', 'lab-export-content');
  const message = el('p', 'lab-cap-msg');
  message.setAttribute('role', 'alert');
  screen.append(bar, content, message);

  const meter = (estimate: Estimate): HTMLElement => {
    const box = el('div', 'lab-export-section');
    box.append(el('h3', 'lab-export-title', 'STORAGE'));
    if (estimate.usage !== undefined && estimate.quota !== undefined) {
      box.append(el('p', 'lab-export-sum', `USED ${formatBytes(estimate.usage)} OF ABOUT ${formatBytes(estimate.quota)}`));
    } else {
      box.append(el('p', 'lab-export-sum', 'THIS DEVICE DID NOT SAY HOW MUCH ROOM IS LEFT'));
    }
    if (storageLevel(estimate.usage, estimate.quota) === 'low') {
      box.append(el('p', 'lab-export-warn', 'STORAGE IS ALMOST FULL. SEND THINGS TO A COMPUTER, THEN DELETE SOME.'));
    }
    if (estimate.persisted !== undefined) {
      box.append(el('p', 'lab-export-sum', estimate.persisted ? 'KEPT SAFE: YES' : 'KEPT SAFE: NOT PROMISED. EXPORT NOW AND THEN.'));
    }
    return box;
  };

  const load = (): void => {
    Promise.all([storeStats('notes'), storeStats('prints'), storageEstimate()])
      .then(([notes, prints, estimate]) => {
        content.replaceChildren(
          meter(estimate),
          section('notes', 'VOICE NOTES', 'NOTES', notes, message, load),
          section('prints', 'PHOTOS OF PRINTS', 'PRINTS', prints, message, load),
        );
      })
      .catch((err: unknown) => {
        message.textContent = `COULD NOT READ WHAT IS SAVED: ${err instanceof Error ? err.message : String(err)}`;
      });
  };
  load();
  return screen;
}
