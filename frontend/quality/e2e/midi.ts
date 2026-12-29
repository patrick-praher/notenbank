import { Page } from '@playwright/test';

/**
 * A piano for the tests: Web MIDI answered by a fake input. `window.midiSend([..bytes])`
 * plays into it, as a Bluetooth or USB piano would.
 */
export async function fakePiano(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const input = {
      id: 'piano-1', name: 'Testpiano', type: 'input', state: 'connected',
      onmidimessage: null as null | ((e: { data: Uint8Array }) => void),
    };
    const access = { inputs: new Map([[input.id, input]]), outputs: new Map(), onstatechange: null, sysexEnabled: false };
    Object.defineProperty(navigator, 'requestMIDIAccess', { value: () => Promise.resolve(access) });
    (window as unknown as { midiSend(bytes: number[]): void }).midiSend = (bytes) => input.onmidimessage?.({ data: new Uint8Array(bytes) });
  });
}

export function send(page: Page, bytes: number[]): Promise<void> {
  return page.evaluate((b) => (window as unknown as { midiSend(bytes: number[]): void }).midiSend(b), bytes);
}
