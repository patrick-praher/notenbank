import { HttpErrorResponse } from '@angular/common/http';

/** A file download that did not deliver the file. */
export class FileLoadError extends Error {
  constructor(readonly status: number, readonly reason: 'status' | 'login' = 'status') {
    super(reason === 'login' ? `login page instead of the file (HTTP ${status})` : `HTTP ${status}`);
    this.name = 'FileLoadError';
  }
}

export interface LoadProblem {
  /** what the musician reads */
  message: string;
  /** technical detail to pass on when reporting it */
  detail: string;
}

/** Turns whatever went wrong while opening sheet music into a message that names the cause. */
export function describeLoadError(e: unknown, fileBytes?: number): LoadProblem {
  const detail = technical(e);
  const status = e instanceof HttpErrorResponse ? e.status : e instanceof FileLoadError ? e.status : undefined;
  if (e instanceof FileLoadError && e.reason === 'login') return { message: loginExpired(), detail };
  if (status !== undefined) {
    if (status === 0) return { message: noConnection(), detail };
    if (status === 401 || status === 403) return { message: loginExpired(), detail };
    if (status === 404) return { message: $localize`Die Datei wurde auf dem Server nicht gefunden.`, detail };
    if (status === 413 || status >= 500) return { message: $localize`Der Server hat einen Fehler gemeldet (${status}:status:). Bitte später noch einmal versuchen.`, detail };
  }
  const name = e instanceof Error ? e.name : '';
  const text = e instanceof Error ? e.message : String(e);
  if (name === 'TypeError' && /fetch|network|load failed/i.test(text)) return { message: noConnection(), detail };
  if (isMemoryError(e)) {
    const size = fileBytes ? ` (${(fileBytes / 1024 / 1024).toFixed(0)} MB)` : '';
    return { message: $localize`Die Datei${size}:size: ist zu groß für den Speicher dieses Geräts.`, detail };
  }
  if (name === 'PasswordException') return { message: $localize`Die PDF ist mit einem Passwort geschützt.`, detail };
  if (name === 'InvalidPDFException' || name === 'FormatError') {
    return { message: $localize`Die PDF ist beschädigt oder kein gültiges PDF.`, detail };
  }
  if (name === 'MissingPDFException') return { message: $localize`Die Datei wurde auf dem Server nicht gefunden.`, detail };
  return { message: $localize`Die Noten konnten nicht geladen werden.`, detail };
}

/** The device ran out of memory (a too large file or canvas). */
export function isMemoryError(e: unknown): boolean {
  return e instanceof RangeError || (e instanceof Error && /allocation|out of memory/i.test(e.message));
}

function loginExpired(): string {
  return $localize`Die Anmeldung ist abgelaufen. Bitte die Seite neu laden und wieder anmelden.`;
}

function noConnection(): string {
  return $localize`Keine Verbindung zum Server, und das Stück ist nicht offline gespeichert.`;
}

function technical(e: unknown): string {
  const text = e instanceof HttpErrorResponse ? `HTTP ${e.status} ${e.statusText}`.trim()
    : e instanceof Error ? `${e.name}: ${e.message}` : String(e);
  return text.length > 200 ? `${text.slice(0, 200)}…` : text;
}
