import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { scan } from '../scripts/check-security.mts';

const appRoot = join(__dirname, '..');

function app(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'sec-'));
  for (const [path, content] of Object.entries(files)) {
    const full = join(root, path);
    mkdirSync(join(full, '..'), { recursive: true });
    writeFileSync(full, content);
  }
  return root;
}

const kinds = (root: string): string[] => scan(root).map((f) => f.kind);

describe('the real app', () => {
  it('has nothing that sends data away, runs third-party code, or hides a secret', () => {
    expect(scan(appRoot)).toEqual([]);
  });
});

describe('the scanner catches what it should', () => {
  it('network calls', () => {
    expect(kinds(app({ 'src/a.ts': "fetch('/x');" }))).toContain('network');
    expect(kinds(app({ 'src/a.ts': 'const s = new WebSocket(u);' }))).toContain('network');
    expect(kinds(app({ 'src/a.ts': 'navigator.sendBeacon(u, d);' }))).toContain('network');
    expect(kinds(app({ 'src/a.ts': 'const x = new XMLHttpRequest();' }))).toContain('network');
  });

  it('allows fetch only in the service worker', () => {
    expect(kinds(app({ 'sw.template.js': 'return fetch(request);' }))).toEqual([]);
    expect(kinds(app({ 'src/a.ts': 'return fetch(request);' }))).toContain('network');
  });

  it('external addresses, but not the SVG namespace or a comment', () => {
    expect(kinds(app({ 'src/a.ts': "const u = 'https://example.com/x.js';" }))).toContain('external-url');
    expect(kinds(app({ 'src/a.ts': "const NS = 'http://www.w3.org/2000/svg';" }))).toEqual([]);
    expect(kinds(app({ 'src/a.ts': '// see https://example.com/docs\nconst a = 1;' }))).toEqual([]);
    expect(kinds(app({ 'src/a.ts': '/* https://example.com */ const a = 1;' }))).toEqual([]);
  });

  it('dangerous APIs and other storage', () => {
    for (const code of ["eval('1')", 'new Function("x")', 'el.innerHTML = x', 'document.write(x)', "a.href = 'javascript:alert(1)'"]) {
      expect(kinds(app({ 'src/a.ts': code })), code).toContain('dangerous');
    }
    expect(kinds(app({ 'src/a.ts': "localStorage.setItem('a','b')" }))).toContain('storage');
    expect(kinds(app({ 'src/a.ts': 'document.cookie = x' }))).toContain('storage');
  });

  it('secrets', () => {
    expect(kinds(app({ 'src/a.ts': "const k = 'ghp_" + 'a'.repeat(30) + "';" }))).toContain('secret');
    expect(kinds(app({ 'src/a.ts': 'const k = "AKIA' + 'A'.repeat(16) + '";' }))).toContain('secret');
    expect(kinds(app({ 'src/a.ts': "const apiKey = 'abcdefghijklmnop';" }))).toContain('secret');
    expect(kinds(app({ 'src/a.ts': '-----BEGIN RSA PRIVATE KEY-----' }))).toContain('secret');
  });

  it('runtime dependencies', () => {
    expect(kinds(app({ 'package.json': '{"dependencies":{"left-pad":"1.0.0"},"devDependencies":{"vite":"1"}}' }))).toContain('dependency');
    expect(kinds(app({ 'package.json': '{"devDependencies":{"vite":"1"}}' }))).toEqual([]);
  });

  it('actions that are not pinned to a commit', () => {
    expect(kinds(app({ '.github/workflows/a.yml': '    steps:\n      - uses: actions/checkout@v4\n' }))).toContain('unpinned-action');
    const pinned = 'actions/checkout@' + 'a'.repeat(40) + ' # v4';
    expect(kinds(app({ '.github/workflows/a.yml': `    steps:\n      - uses: ${pinned}\n` }))).toEqual([]);
  });

  it('a weakened or missing security policy in the built site', () => {
    const goodCsp = "default-src 'self'; script-src 'self'; connect-src 'self'; object-src 'none'";
    const page = (csp: string, body = ''): string => `<html><head><meta http-equiv="Content-Security-Policy" content="${csp}" />${body}</head></html>`;
    expect(kinds(app({ 'dist/index.html': page(goodCsp) }))).toEqual([]);
    expect(kinds(app({ 'dist/index.html': '<html></html>' }))).toContain('csp');
    expect(kinds(app({ 'dist/index.html': page(goodCsp + " 'unsafe-inline'") }))).toContain('csp');
    expect(kinds(app({ 'dist/index.html': page(goodCsp.replace("connect-src 'self'; ", '')) }))).toContain('csp');
    expect(kinds(app({ 'dist/index.html': page(goodCsp, '<script>alert(1)</script>') }))).toContain('inline-script');
    expect(kinds(app({ 'dist/index.html': page(goodCsp, '<script src="/a.js"></script>') }))).toEqual([]);
  });

  it('external code in the built site', () => {
    const goodCsp = "default-src 'self'; script-src 'self'; connect-src 'self'; object-src 'none'";
    const html = `<html><head><meta http-equiv="Content-Security-Policy" content="${goodCsp}" /></head></html>`;
    expect(kinds(app({ 'dist/index.html': html, 'dist/assets/a.js': 'import("https://cdn.example/x.js")' }))).toContain('external-url');
    expect(kinds(app({ 'dist/index.html': html, 'dist/assets/a.js': 'fetch("/x")' }))).toContain('network');
    expect(kinds(app({ 'dist/index.html': html, 'dist/sw.js': 'return fetch(request)' }))).toEqual([]);
  });
});
