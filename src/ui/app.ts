import { DEFAULT_SETTINGS, type Settings } from '../core/settings';
import { loadSettings, saveSettings } from '../platform/store';
import { watchForUpdate } from '../platform/update';
import { compassScreen } from './compass';
import { exportScreen } from './export';
import { habitatScreen } from './habitat';
import { listenScreen } from './listen';
import { printsScreen, trackScreen } from './track';
import { notesScreen } from './notes';
import {
  bootScreen,
  checkScreen,
  gateScreen,
  homeScreen,
  settingsScreen,
  setupScreen,
  type App,
  type ScreenId,
} from './screens';

export async function startApp(root: HTMLElement): Promise<void> {
  const stored = await loadSettings();
  let leaveHandlers: (() => void)[] = [];
  let current: ScreenId = 'boot';
  let updateReady = false;

  const app: App = {
    settings: stored ?? DEFAULT_SETTINGS,
    firstRun: stored === null,
    fpsOn: false,
    onLeave: (fn) => leaveHandlers.push(fn),
    async save(settings: Settings) {
      await saveSettings(settings);
      app.settings = settings;
    },
    go(screen) {
      // A new version is picked up the next time he lands on Home.
      if (screen === 'home' && updateReady) {
        window.location.reload();
        return;
      }
      leaveHandlers.forEach((fn) => fn());
      leaveHandlers = [];
      current = screen;
      const builders: Record<ScreenId, () => HTMLElement> = {
        boot: () => bootScreen(app),
        setup: () => setupScreen(app),
        home: () => homeScreen(app),
        gate: () => gateScreen(app),
        settings: () => settingsScreen(app),
        check: () => checkScreen(app),
        compass: () => compassScreen(app),
        notes: () => notesScreen(app),
        listen: () => listenScreen(app),
        habitat: () => habitatScreen(app),
        export: () => exportScreen(app),
        track: () => trackScreen(app),
        prints: () => printsScreen(app),
      };
      root.replaceChildren(builders[screen]());
    },
  };

  watchForUpdate(() => {
    updateReady = true;
    if (current === 'boot' || current === 'home') window.location.reload();
  });
  // Makes :active styles work on older iOS Safari.
  document.addEventListener('touchstart', () => undefined, { passive: true });
  app.go('boot');
}
