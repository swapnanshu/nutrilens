import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const WEB_ROOT = resolve(__dirname, '../..');

function collectFiles(dir: string, exts: string[]): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'node_modules' || entry.name === 'dist') {
        continue;
      }
      results.push(...collectFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

describe('M1A CSP, Zero-CDN, and Safety Copy Guardrails', () => {
  it('has zero inline style attributes in web source files and index.html', () => {
    const files = [
      join(WEB_ROOT, 'index.html'),
      ...collectFiles(join(WEB_ROOT, 'src'), ['.ts', '.tsx']),
    ];

    for (const file of files) {
      const content = readFileSync(file, 'utf-8');
      expect(content, `Inline style detected in ${file}`).not.toMatch(/\bstyle\s*=\s*[{"']/);
    }
  });

  it('has zero external CDN links in index.html and static stylesheets', () => {
    const files = [
      join(WEB_ROOT, 'index.html'),
      ...collectFiles(join(WEB_ROOT, 'src'), ['.css']),
    ];

    for (const file of files) {
      const content = readFileSync(file, 'utf-8');
      expect(content, `External CDN URL detected in ${file}`).not.toMatch(
        /https?:\/\/(fonts\.googleapis|fonts\.gstatic|cdn\.tailwindcss|unpkg\.com|cdn\.jsdelivr|cdnjs\.cloudflare)/i,
      );
    }
  });

  it('contains zero forbidden clinical/safety claims in apps/web/src', () => {
    const files = collectFiles(join(WEB_ROOT, 'src'), ['.ts', '.tsx']);
    const forbidden = /safe\s+to\s+eat|safe\s+for\s+diabetics/i;

    for (const file of files) {
      const content = readFileSync(file, 'utf-8');
      expect(content, `Forbidden copy found in ${file}`).not.toMatch(forbidden);
    }
  });

  it('enforces strict Cloudflare Pages CSP and security headers in public/_headers', () => {
    const headers = readFileSync(join(WEB_ROOT, 'public/_headers'), 'utf-8');
    expect(headers).toContain("default-src 'self'");
    expect(headers).toContain("script-src 'self' 'wasm-unsafe-eval'");
    expect(headers).toContain("style-src 'self'");
    expect(headers).toContain('https://huggingface.co https://*.hf.co');
    expect(headers).not.toContain("'unsafe-inline'");
    expect(headers).toContain("object-src 'none'");
    expect(headers).toContain("frame-ancestors 'none'");
    expect(headers).toContain('X-Content-Type-Options: nosniff');
    expect(headers).toContain('Referrer-Policy: no-referrer');
    expect(headers).toContain('Permissions-Policy: camera=(self), microphone=(self), geolocation=()');
  });

  it('keeps @huggingface/transformers strictly inside the lazy siglipEngine boundary', () => {
    const files = collectFiles(join(WEB_ROOT, 'src'), ['.ts', '.tsx']);
    for (const file of files) {
      if (file.endsWith('siglipEngine.ts')) continue;
      const content = readFileSync(file, 'utf-8');
      expect(
        content,
        `Static @huggingface/transformers import outside siglipEngine.ts in ${file}`,
      ).not.toMatch(/from\s+['"]@huggingface\/transformers['"]/);
    }
  });

  it('keeps FreshnessScreen lazy-loaded and exposes zero camera inputs in cooked-food Timers tab', () => {
    const appSource = readFileSync(join(WEB_ROOT, 'src/App.tsx'), 'utf-8');
    expect(appSource).toMatch(/lazy\(\(\)\s*=>\s*import\(['"]\.\/features\/freshness\/FreshnessScreen\.js['"]\)\)/);
    expect(appSource).not.toMatch(/^import\s+\{?\s*FreshnessScreen/m);

    const freshnessSource = readFileSync(
      join(WEB_ROOT, 'src/features/freshness/FreshnessScreen.tsx'),
      'utf-8',
    );
    const timersSectionStart = freshnessSource.indexOf('{tab === \'timers\'');
    const datesSectionStart = freshnessSource.indexOf('{tab === \'dates\'');
    expect(timersSectionStart).toBeGreaterThan(-1);
    expect(datesSectionStart).toBeGreaterThan(timersSectionStart);
    const timersSection = freshnessSource.slice(timersSectionStart, datesSectionStart);
    expect(timersSection).not.toMatch(/type="file"|capture=|getUserMedia|inspectRawProduce/);
  });
});
