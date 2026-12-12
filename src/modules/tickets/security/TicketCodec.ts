import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';

/** Crockford base32: no I, L, O or U, so codes survive being read aloud or typed. */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const SHORT_CODE_LENGTH = 10;
const PREFIX = 'ES1';
const SIGNATURE_BYTES = 16;

export type DecodedTicketCode =
  | { kind: 'signed'; ticketId: string }
  | { kind: 'short'; shortCode: string }
  | { kind: 'invalid' };

/**
 * What a ticket's QR code says, and how the door checks it.
 *
 * The QR payload is `ES1.<ticketId>.<signature>`, where the signature is an
 * HMAC-SHA256 of `ES1.<ticketId>` with a server secret. A forged or altered
 * code is rejected before any database lookup, and a ticket id alone (seen
 * in a URL, say) is not enough to get in. Comparison is constant-time.
 *
 * Short codes are the manual fallback: 10 random Crockford base32 characters
 * (50 bits), shown as `XXXXX-XXXXX`, unique per event.
 */
export class TicketCodec {
  constructor(private readonly secret: string) {
    if (secret.length < 32) throw new RangeError('Ticket signing secret must be 32+ characters');
  }

  /** The QR payload for a ticket. */
  encode(ticketId: string): string {
    return `${PREFIX}.${ticketId}.${this.sign(ticketId)}`;
  }

  /** Classifies a scanned or typed code. Never throws. */
  decode(raw: string): DecodedTicketCode {
    const code = raw.trim();
    if (code.startsWith(`${PREFIX}.`)) {
      const [, ticketId, signature, ...rest] = code.split('.');
      if (!ticketId || !signature || rest.length > 0) return { kind: 'invalid' };
      return this.verify(ticketId, signature) ? { kind: 'signed', ticketId } : { kind: 'invalid' };
    }
    const shortCode = normalizeShortCode(code);
    return shortCode ? { kind: 'short', shortCode } : { kind: 'invalid' };
  }

  private sign(ticketId: string): string {
    return createHmac('sha256', this.secret)
      .update(`${PREFIX}.${ticketId}`)
      .digest()
      .subarray(0, SIGNATURE_BYTES)
      .toString('base64url');
  }

  private verify(ticketId: string, signature: string): boolean {
    const expected = Buffer.from(this.sign(ticketId));
    const actual = Buffer.from(signature);
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  }
}

/** A fresh random short code (stored without the dash). */
export function generateShortCode(random: (max: number) => number = randomInt): string {
  let code = '';
  for (let i = 0; i < SHORT_CODE_LENGTH; i += 1) code += ALPHABET[random(ALPHABET.length)];
  return code;
}

/**
 * Accepts what people type: any case, spaces or dashes, and the letters
 * Crockford base32 maps to digits (O → 0, I/L → 1). Null if it cannot be one.
 */
export function normalizeShortCode(input: string): string | null {
  const code = input
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  if (code.length !== SHORT_CODE_LENGTH) return null;
  for (const char of code) if (!ALPHABET.includes(char)) return null;
  return code;
}

/** `ABCDE12345` → `ABCDE-12345`, for display. */
export function formatShortCode(code: string): string {
  const half = SHORT_CODE_LENGTH / 2;
  return `${code.slice(0, half)}-${code.slice(half)}`;
}
