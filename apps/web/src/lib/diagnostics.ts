/**
 * Strictly local, zero-PII diagnostic ring buffer for troubleshooting on-device failures
 * (SigLIP downloads, WASM init, catalog seeding, cloud relay errors).
 * Never sends data off-device; automatically redacts tokens/keys/base64 payloads.
 */

export type DiagnosticLevel = 'info' | 'warn' | 'error';

export interface DiagnosticEntry {
  id: string;
  ts: string;
  level: DiagnosticLevel;
  area: string;
  message: string;
  detail?: string;
}

const STORAGE_KEY = 'nutrilens_diag_logs_v1';
const MAX_ENTRIES = 60;

let memoryEntries: DiagnosticEntry[] | null = null;

function sanitizeText(raw: string): string {
  return raw
    .replace(/(Bearer\s+|AIza|fam-[A-Za-z0-9_-]{4})[A-Za-z0-9._-]+/gi, '[REDACTED]')
    .replace(/data:image\/[a-z+]+;base64,[A-Za-z0-9+/=]+/gi, '[IMAGE_BASE64_REDACTED]')
    .slice(0, 1200);
}

function loadEntries(): DiagnosticEntry[] {
  if (memoryEntries) return memoryEntries;
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          memoryEntries = parsed.slice(-MAX_ENTRIES) as DiagnosticEntry[];
          return memoryEntries;
        }
      }
    }
  } catch {
    // Ignore storage read errors in restricted contexts
  }
  memoryEntries = [];
  return memoryEntries;
}

function persistEntries(entries: DiagnosticEntry[]): void {
  memoryEntries = entries.slice(-MAX_ENTRIES);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(memoryEntries));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function formatErrorDetail(err: unknown): string {
  if (err instanceof Error) {
    const parts = [`${err.name}: ${err.message}`];
    if ('cause' in err && err.cause !== undefined) {
      parts.push(`Cause: ${String(err.cause)}`);
    }
    if (err.stack) {
      parts.push(err.stack);
    }
    return sanitizeText(parts.join('\n'));
  }
  return sanitizeText(typeof err === 'string' ? err : JSON.stringify(err));
}

export function logDiagnostic(
  level: DiagnosticLevel,
  area: string,
  message: string,
  detail?: unknown,
): DiagnosticEntry {
  const entry: DiagnosticEntry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    ts: new Date().toISOString(),
    level,
    area,
    message: sanitizeText(message),
    ...(detail !== undefined ? { detail: formatErrorDetail(detail) } : {}),
  };

  const next = [...loadEntries(), entry];
  persistEntries(next);
  return entry;
}

export function getDiagnosticLogs(): DiagnosticEntry[] {
  return [...loadEntries()].reverse();
}

export function clearDiagnosticLogs(): void {
  persistEntries([]);
}

export function formatDiagnosticReport(): string {
  const entries = getDiagnosticLogs();
  const envInfo = [
    `NutriLens Diagnostic Log (${new Date().toISOString()})`,
    `UA: ${typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown'}`,
    `Online: ${typeof navigator !== 'undefined' ? String(navigator.onLine) : 'unknown'}`,
    `URL: ${typeof location !== 'undefined' ? location.origin : 'unknown'}`,
    `Entries: ${entries.length}`,
    '---',
  ];

  if (entries.length === 0) {
    return [...envInfo, 'No diagnostic entries recorded.'].join('\n');
  }

  const lines = entries.map((e) => {
    const header = `[${e.ts}] [${e.level.toUpperCase()}] [${e.area}] ${e.message}`;
    return e.detail ? `${header}\n${e.detail}` : header;
  });

  return [...envInfo, ...lines].join('\n\n');
}

let globalHandlersInstalled = false;

export function installGlobalErrorDiagnostics(): void {
  if (globalHandlersInstalled || typeof window === 'undefined') return;
  globalHandlersInstalled = true;

  window.addEventListener('error', (event) => {
    logDiagnostic(
      'error',
      'window.error',
      event.message || 'Uncaught window error',
      event.error ?? `${event.filename}:${event.lineno}:${event.colno}`,
    );
  });

  window.addEventListener('unhandledrejection', (event) => {
    logDiagnostic('error', 'unhandledrejection', 'Unhandled promise rejection', event.reason);
  });

  document.addEventListener('securitypolicyviolation', (event) => {
    logDiagnostic(
      'error',
      'csp',
      `CSP blocked ${event.effectiveDirective}: ${event.blockedURI || '(inline)'}`,
      `violatedDirective=${event.violatedDirective} sourceFile=${event.sourceFile}:${event.lineNumber}`,
    );
  });
}
