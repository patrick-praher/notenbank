import { HttpErrorResponse } from '@angular/common/http';
import { describeLoadError, FileLoadError } from './load-error';

function named(name: string, message: string): Error {
  const e = new Error(message);
  e.name = name;
  return e;
}

describe('describeLoadError', () => {
  it('names an expired login', () => {
    expect(describeLoadError(new HttpErrorResponse({ status: 401 })).message).toContain('Anmeldung');
    expect(describeLoadError(new FileLoadError(200, 'login')).message).toContain('Anmeldung');
  });

  it('names a missing connection and a missing file', () => {
    expect(describeLoadError(new HttpErrorResponse({ status: 0 })).message).toContain('Keine Verbindung');
    expect(describeLoadError(new TypeError('Failed to fetch')).message).toContain('Keine Verbindung');
    expect(describeLoadError(new FileLoadError(404)).message).toContain('nicht gefunden');
  });

  it('names a file too large for the device, with its size', () => {
    const p = describeLoadError(new RangeError('Array buffer allocation failed'), 180 * 1024 * 1024);
    expect(p.message).toContain('180 MB');
    expect(p.message).toContain('Speicher');
    expect(p.detail).toBe('RangeError: Array buffer allocation failed');
  });

  it('names damaged and protected PDFs', () => {
    expect(describeLoadError(named('InvalidPDFException', 'Invalid PDF structure.')).message).toContain('beschädigt');
    expect(describeLoadError(named('PasswordException', 'No password given')).message).toContain('Passwort');
  });

  it('falls back to the general message, with the detail', () => {
    const p = describeLoadError(new Error('something odd'));
    expect(p.message).toBe('Die Noten konnten nicht geladen werden.');
    expect(p.detail).toBe('Error: something odd');
  });

  it('reports server errors with their status', () => {
    expect(describeLoadError(new HttpErrorResponse({ status: 502, statusText: 'Bad Gateway' })).message).toContain('502');
  });
});
