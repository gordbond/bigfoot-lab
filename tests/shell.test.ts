import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CSP, buildServiceWorker, collectFiles, cspMeta, hashFiles, shellPaths } from '../vite-plugin-shell';

const dirs: string[] = [];
const makeDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'bigfoot-shell-'));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop() as string, { recursive: true, force: true });
});

describe('shellPaths', () => {
  it('maps files to URL paths and adds the root for index.html', () => {
    expect(shellPaths(['index.html', 'assets/app.js'])).toEqual(['/', '/index.html', '/assets/app.js']);
  });

  it('excludes the service worker itself and dotfiles', () => {
    const paths = shellPaths(['index.html', 'sw.js', '.DS_Store', 'assets/.hidden', 'icon.png']);
    expect(paths).toEqual(['/', '/index.html', '/icon.png']);
  });

  it('does not add the root when there is no index.html', () => {
    expect(shellPaths(['a.js'])).toEqual(['/a.js']);
  });
});

describe('buildServiceWorker', () => {
  const template = "const VERSION = '__VERSION__';\nconst FILES = __FILES__;";

  it('fills in the version and the file list as valid JavaScript', () => {
    const out = buildServiceWorker(template, ['/', '/a"b.js'], 'abc123');
    expect(out).toContain("const VERSION = 'abc123';");
    expect(out).toContain('const FILES = ["/","/a\\"b.js"];');
  });

  it('throws if a placeholder is missing instead of shipping a broken worker', () => {
    expect(() => buildServiceWorker('const VERSION = 1;', [], 'v')).toThrow(/placeholder/);
    expect(() => buildServiceWorker("'__VERSION__'", [], 'v')).toThrow(/placeholder/);
  });
});

describe('collectFiles / hashFiles', () => {
  it('lists nested files with posix paths, sorted', () => {
    const dir = makeDir();
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'index.html'), 'x');
    writeFileSync(join(dir, 'assets', 'b.js'), 'b');
    writeFileSync(join(dir, 'assets', 'a.js'), 'a');
    expect(collectFiles(dir)).toEqual(['assets/a.js', 'assets/b.js', 'index.html']);
  });

  it('changes the version when any file content changes', () => {
    const dir = makeDir();
    writeFileSync(join(dir, 'index.html'), 'one');
    const first = hashFiles(dir, ['index.html']);
    expect(first).toMatch(/^[0-9a-f]{12}$/);
    expect(hashFiles(dir, ['index.html'])).toBe(first);
    writeFileSync(join(dir, 'index.html'), 'two');
    expect(hashFiles(dir, ['index.html'])).not.toBe(first);
  });
});

describe('Content-Security-Policy', () => {
  it('allows only same-origin loads and forbids inline script and plugins', () => {
    expect(CSP).toContain("default-src 'self'");
    expect(CSP).toContain("script-src 'self'");
    expect(CSP).toContain("object-src 'none'");
    expect(CSP).not.toContain('unsafe-inline');
    expect(CSP).not.toContain('unsafe-eval');
    expect(CSP).not.toMatch(/https?:/);
  });

  it('wraps the policy in a meta tag', () => {
    expect(cspMeta()).toBe(`<meta http-equiv="Content-Security-Policy" content="${CSP}" />`);
  });
});
