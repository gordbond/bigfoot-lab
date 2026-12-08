import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import type { Plugin } from 'vite';

// Content-Security-Policy applied to production builds only (the dev server
// needs inline helpers). Everything is same-origin; nothing is allowed to
// load from a third party.
export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' blob:",
  "media-src 'self' blob:",
  "connect-src 'self'",
  "manifest-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

export function cspMeta(): string {
  return `<meta http-equiv="Content-Security-Policy" content="${CSP}" />`;
}

/** Recursively list files under dir as posix paths relative to dir. */
export function collectFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (current: string): void => {
    for (const name of readdirSync(current).sort()) {
      const full = join(current, name);
      if (statSync(full).isDirectory()) walk(full);
      else out.push(relative(dir, full).split(sep).join('/'));
    }
  };
  walk(dir);
  return out;
}

/** URL paths to precache: every file except the service worker itself and dotfiles. */
export function shellPaths(files: string[]): string[] {
  const paths = files
    .filter((f) => f !== 'sw.js' && !f.split('/').some((part) => part.startsWith('.')))
    .map((f) => `/${f}`);
  if (paths.includes('/index.html')) paths.unshift('/');
  return paths;
}

export function hashFiles(dir: string, files: string[]): string {
  const hash = createHash('sha256');
  for (const f of files) {
    hash.update(f);
    hash.update(readFileSync(join(dir, f)));
  }
  return hash.digest('hex').slice(0, 12);
}

export function buildServiceWorker(template: string, paths: string[], version: string): string {
  if (!template.includes('__VERSION__') || !template.includes('__FILES__')) {
    throw new Error('sw template is missing the __VERSION__ or __FILES__ placeholder');
  }
  return template.replace('__VERSION__', version).replace('__FILES__', JSON.stringify(paths));
}

export function shellPlugin(): Plugin {
  let outDir = 'dist';
  let isBuild = false;
  return {
    name: 'bigfoot-shell',
    configResolved(config) {
      outDir = config.build.outDir;
      isBuild = config.command === 'build';
    },
    transformIndexHtml(html) {
      return html.replace('<!--CSP-->', isBuild ? cspMeta() : '');
    },
    closeBundle() {
      if (!isBuild) return;
      const files = collectFiles(outDir).filter((f) => f !== 'sw.js');
      const version = hashFiles(outDir, files);
      const template = readFileSync('sw.template.js', 'utf8');
      writeFileSync(join(outDir, 'sw.js'), buildServiceWorker(template, shellPaths(files), version));
    },
  };
}
