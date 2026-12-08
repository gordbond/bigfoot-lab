import { APP_VERSION } from '../version';
import { buildReport, errorDetail, formatReport, summarize } from './report';
import { capabilityTests, collectEnv } from './tests';
import type { CapabilityTest, TestRecord } from './types';

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function renderCapabilityApp(root: HTMLElement): void {
  const results: Record<string, TestRecord> = {};

  const header = el('header', 'top');
  header.append(el('h1', undefined, 'Bigfoot Lab'), el('p', 'sub', `Capability check v${APP_VERSION}`));
  const intro = el(
    'p',
    'intro',
    'Tap Run on each card, one at a time, and allow any permission prompts. Then copy the report and send it to Claude.',
  );
  const summary = el('p', 'summary', 'No tests run yet.');
  const cards = el('main', 'cards');
  const reportBox = el('pre', 'report', '');
  const copyButton = el('button', 'big', 'Copy report');
  const copyNote = el('p', 'sub', '');

  const refreshReport = (): void => {
    const counts = summarize(results);
    summary.textContent = `Run ${counts.total} of ${capabilityTests.length}. Pass ${counts.pass}, warn ${counts.warn}, fail ${counts.fail}, info ${counts.info}.`;
    reportBox.textContent = formatReport(buildReport(collectEnv(), results, APP_VERSION, new Date()));
  };

  const addCard = (test: CapabilityTest): void => {
    const card = el('section', 'card');
    const title = el('h2', undefined, test.title);
    const badge = el('span', 'badge', 'not run');
    const titleRow = el('div', 'row');
    titleRow.append(title, badge);
    const hint = el('p', 'hint', test.hint);
    const button = el('button', 'big', 'Run');
    const preview = el('div', 'preview');
    const output = el('pre', 'out', '');
    card.append(titleRow, hint, button, preview, output);

    const runTest = async (): Promise<void> => {
      button.disabled = true;
      badge.textContent = 'running';
      badge.className = 'badge running';
      output.textContent = '';
      const started = performance.now();
      let record: TestRecord;
      try {
        const outcome = await test.run({ preview });
        record = { ...outcome, durationMs: Math.round(performance.now() - started), at: new Date().toISOString() };
      } catch (err) {
        record = {
          status: 'fail',
          detail: { error: errorDetail(err) },
          durationMs: Math.round(performance.now() - started),
          at: new Date().toISOString(),
        };
      }
      results[test.id] = record;
      badge.textContent = record.status;
      badge.className = `badge ${record.status}`;
      output.textContent = JSON.stringify(record.detail, null, 2);
      button.disabled = false;
      button.textContent = 'Run again';
      refreshReport();
    };

    // test.run() starts synchronously inside the tap, so permission prompts
    // that need a user gesture (motion, share) are allowed.
    button.addEventListener('click', () => {
      void runTest();
    });
    cards.append(card);
  };

  capabilityTests.forEach(addCard);

  copyButton.addEventListener('click', () => {
    const text = reportBox.textContent ?? '';
    const fallback = (): void => {
      const range = document.createRange();
      range.selectNodeContents(reportBox);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      copyNote.textContent = 'The report is selected. Use Copy in the pop-up menu.';
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(
        () => {
          copyNote.textContent = 'Copied.';
        },
        fallback,
      );
    } else {
      fallback();
    }
  });

  refreshReport();
  const footer = el('footer', 'bottom');
  footer.append(el('h2', undefined, 'Report'), copyButton, copyNote, reportBox);
  root.append(header, intro, summary, cards, footer);
}
