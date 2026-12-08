// Checks the rules this app must keep: nothing leaves the device, nothing third-party
// runs, no secrets, and the deploy is pinned.
//
//   npm run check:security            (run it after `npm run build` to check the built site too)
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Finding {
  kind: string;
  file: string;
  detail: string;
}

/** The only web address allowed anywhere: the SVG namespace, which is a name, not a request. */
const ALLOWED_URLS = new Set(['http://www.w3.org/2000/svg']);

const RULES: { kind: string; pattern: RegExp; allowIn?: string[] }[] = [
  // Only the service worker may call fetch (same-origin cache fallback).
  { kind: 'network', pattern: /\b(fetch|XMLHttpRequest|WebSocket|EventSource|importScripts)\b\s*\(/, allowIn: ['sw.template.js', 'sw.js'] },
  { kind: 'network', pattern: /\bnew\s+(XMLHttpRequest|WebSocket|EventSource)\b/ },
  { kind: 'network', pattern: /sendBeacon/ },
  { kind: 'dangerous', pattern: /\beval\s*\(/ },
  { kind: 'dangerous', pattern: /\bnew\s+Function\b/ },
  { kind: 'dangerous', pattern: /document\.write\s*\(/ },
  { kind: 'dangerous', pattern: /\.(innerHTML|outerHTML)\s*=/ },
  { kind: 'dangerous', pattern: /insertAdjacentHTML/ },
  { kind: 'dangerous', pattern: /javascript:/ },
  { kind: 'storage', pattern: /\b(localStorage|sessionStorage)\b|document\.cookie/ },
  { kind: 'secret', pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { kind: 'secret', pattern: /\bgh[pousr]_[A-Za-z0-9]{20,}/ },
  { kind: 'secret', pattern: /\bAKIA[0-9A-Z]{16}\b/ },
  { kind: 'secret', pattern: /\b(api[_-]?key|secret|token|password)\b\s*[:=]\s*['"][^'"]{8,}['"]/i },
];

const URL_PATTERN = /https?:\/\/[^\s'"`)<>\\]+/g;

function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

/** Drops comments so a link in a note is not mistaken for a request. */
function stripComments(code: string): string {
  return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[\s;{}])\/\/.*$/gm, '$1');
}

function scanText(rel: string, code: string, base: string, findings: Finding[]): void {
  const text = stripComments(code);
  for (const rule of RULES) {
    if (rule.allowIn?.includes(base)) continue;
    const match = rule.pattern.exec(text);
    if (match) findings.push({ kind: rule.kind, file: rel, detail: match[0].slice(0, 60) });
  }
  for (const url of text.match(URL_PATTERN) ?? []) {
    if (!ALLOWED_URLS.has(url)) findings.push({ kind: 'external-url', file: rel, detail: url.slice(0, 80) });
  }
}

/** Scans an app folder. The built site (dist/) is checked too when it exists. */
export function scan(root: string): Finding[] {
  const findings: Finding[] = [];

  const sources = [...walk(join(root, 'src')), ...walk(join(root, 'public')).filter((f) => /\.(js|html|webmanifest)$/.test(f))];
  for (const extra of ['sw.template.js', 'index.html']) if (existsSync(join(root, extra))) sources.push(join(root, extra));
  for (const file of sources.filter((f) => /\.(ts|js|html|webmanifest)$/.test(f))) {
    scanText(relative(root, file), readFileSync(file, 'utf8'), file.split('/').pop() ?? '', findings);
  }

  // Nothing third-party ships: every dependency is a build tool.
  const pkgPath = join(root, 'package.json');
  if (existsSync(pkgPath)) {
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { dependencies?: Record<string, string> };
    if (pkg.dependencies && Object.keys(pkg.dependencies).length > 0) {
      findings.push({ kind: 'dependency', file: 'package.json', detail: `runtime dependencies: ${Object.keys(pkg.dependencies).join(', ')}` });
    }
  }

  // The deploy runs only actions pinned to an exact commit.
  for (const file of walk(join(root, '.github', 'workflows')).filter((f) => /\.ya?ml$/.test(f))) {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const uses = /^\s*-?\s*uses:\s*(\S+)/.exec(line);
      if (uses && !/@[0-9a-f]{40}\b/.test(uses[1] as string)) {
        findings.push({ kind: 'unpinned-action', file: relative(root, file), detail: uses[1] as string });
      }
    }
  }

  // The built site: the security policy is intact and there is no inline or external code.
  const dist = join(root, 'dist');
  if (existsSync(dist)) {
    const htmlPath = join(dist, 'index.html');
    const html = existsSync(htmlPath) ? readFileSync(htmlPath, 'utf8') : '';
    const csp = /<meta http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(html)?.[1] ?? '';
    if (!csp) findings.push({ kind: 'csp', file: 'dist/index.html', detail: 'no Content-Security-Policy' });
    for (const needed of ["default-src 'self'", "connect-src 'self'", "script-src 'self'", "object-src 'none'"]) {
      if (csp && !csp.includes(needed)) findings.push({ kind: 'csp', file: 'dist/index.html', detail: `missing ${needed}` });
    }
    if (/unsafe-inline|unsafe-eval|\*/.test(csp)) findings.push({ kind: 'csp', file: 'dist/index.html', detail: 'CSP is weakened' });
    if (/<script(?![^>]*\bsrc=)/i.test(html)) findings.push({ kind: 'inline-script', file: 'dist/index.html', detail: 'an inline <script>' });
    for (const file of walk(dist).filter((f) => /\.(js|css|html|webmanifest)$/.test(f))) {
      scanText(relative(root, file), readFileSync(file, 'utf8'), file.split('/').pop() ?? '', findings);
    }
  }
  return findings;
}

const isMain = process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const findings = scan(root);
  if (findings.length === 0) {
    console.log(`security check passed${existsSync(join(root, 'dist')) ? ' (source and built site)' : ' (source only: run npm run build first to check the built site too)'}`);
  } else {
    for (const f of findings) console.error(`${f.kind.padEnd(14)} ${f.file}: ${f.detail}`);
    console.error(`\n${findings.length} finding(s)`);
    process.exit(1);
  }
}
