import { describe, expect, it } from 'vitest';
import {
  formatShortCode,
  generateShortCode,
  normalizeShortCode,
  TicketCodec,
} from '../../../../src/modules/tickets/security/TicketCodec.js';
import { QrCodeRenderer } from '../../../../src/modules/tickets/TicketQrRenderer.js';

const SECRET = 'ticket-secret-that-is-at-least-32-characters';
const TICKET_ID = '6759a1b2c3d4e5f601234567';

describe('TicketCodec', () => {
  const codec = new TicketCodec(SECRET);

  it('round-trips a signed QR payload', () => {
    const payload = codec.encode(TICKET_ID);
    expect(payload).toMatch(/^ES1\.6759a1b2c3d4e5f601234567\.[\w-]{22}$/);
    expect(codec.decode(payload)).toEqual({ kind: 'signed', ticketId: TICKET_ID });
    expect(codec.decode(`  ${payload}\n`)).toEqual({ kind: 'signed', ticketId: TICKET_ID });
  });

  it('rejects a payload for another ticket, a tampered signature or another secret', () => {
    const payload = codec.encode(TICKET_ID);
    const [, , signature] = payload.split('.');
    expect(codec.decode(`ES1.6759a1b2c3d4e5f601234568.${signature}`)).toEqual({
      kind: 'invalid',
    });
    const flipped = signature!.startsWith('A')
      ? `B${signature!.slice(1)}`
      : `A${signature!.slice(1)}`;
    expect(codec.decode(`ES1.${TICKET_ID}.${flipped}`)).toEqual({ kind: 'invalid' });
    expect(new TicketCodec(`${SECRET}-rotated`).decode(payload)).toEqual({ kind: 'invalid' });
  });

  it('rejects malformed signed payloads', () => {
    for (const bad of [
      'ES1.',
      'ES1..sig',
      `ES1.${TICKET_ID}.`,
      `ES1.${TICKET_ID}.a.b`,
      'ES1.x.short',
    ]) {
      expect(codec.decode(bad)).toEqual({ kind: 'invalid' });
    }
  });

  it('recognises typed short codes', () => {
    expect(codec.decode('abcde-12345')).toEqual({ kind: 'short', shortCode: 'ABCDE12345' });
    expect(codec.decode('nope')).toEqual({ kind: 'invalid' });
  });

  it('refuses a short secret', () => {
    expect(() => new TicketCodec('short')).toThrow(RangeError);
  });
});

describe('short codes', () => {
  it('are 10 characters of Crockford base32', () => {
    for (let i = 0; i < 50; i += 1) {
      expect(generateShortCode()).toMatch(/^[0-9A-HJKMNP-TV-Z]{10}$/);
    }
  });

  it('come from the injected random source', () => {
    let n = 0;
    expect(generateShortCode(() => n++ % 32)).toBe('0123456789');
    expect(generateShortCode(() => 31)).toBe('ZZZZZZZZZZ');
  });

  it('normalise what people type', () => {
    expect(normalizeShortCode('abcde-12345')).toBe('ABCDE12345');
    expect(normalizeShortCode(' ABC DE 1234 5 ')).toBe('ABCDE12345');
    // Crockford look-alikes.
    expect(normalizeShortCode('OOOOO-IIIII')).toBe('0000011111');
    expect(normalizeShortCode('lllll-00000')).toBe('1111100000');
    expect(normalizeShortCode('ABCDE1234')).toBeNull();
    expect(normalizeShortCode('ABCDE-1234U')).toBeNull();
    expect(normalizeShortCode('ABCDE-1234!')).toBeNull();
  });

  it('format with a dash in the middle', () => {
    expect(formatShortCode('ABCDE12345')).toBe('ABCDE-12345');
  });
});

describe('QrCodeRenderer', () => {
  it('renders a PNG data URL', async () => {
    const url = await new QrCodeRenderer(128).toDataUrl('ES1.abc.def');
    expect(url.startsWith('data:image/png;base64,')).toBe(true);
    expect(Buffer.from(url.split(',')[1]!, 'base64').subarray(1, 4).toString()).toBe('PNG');
  });
});
