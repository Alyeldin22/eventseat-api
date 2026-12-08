import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { AppError, ErrorCode } from '../errors/index.js';
import type { Clock } from '../time/clock.js';

/** Registered claims every token carries. */
export interface RegisteredClaims {
  sub: string;
  iss: string;
  aud: string;
  iat: number;
  exp: number;
  jti: string;
}

export type JwtPayload = RegisteredClaims & Record<string, unknown>;

export interface JwtOptions {
  secret: string;
  issuer: string;
  audience: string;
  /** Allowed clock skew between servers, in seconds. */
  clockToleranceSeconds?: number;
}

const HEADER = { alg: 'HS256', typ: 'JWT' } as const;
const ENCODED_HEADER = encodeSegment(HEADER);

function encodeSegment(value: unknown): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

function decodeSegment(segment: string): unknown {
  try {
    return JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));
  } catch {
    return undefined;
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function invalid(reason: string): AppError {
  return new AppError(ErrorCode.TOKEN_INVALID, 'Access token is invalid', { details: { reason } });
}

/**
 * Minimal HS256 JSON Web Token implementation on `node:crypto` (RFC 7519).
 * Only HS256 is accepted, which closes the classic `alg: none` and
 * algorithm-confusion attacks; signatures are compared in constant time.
 */
export class JwtService {
  private readonly key: Buffer;
  private readonly tolerance: number;

  constructor(
    private readonly options: JwtOptions,
    private readonly clock: Clock,
  ) {
    this.key = Buffer.from(options.secret, 'utf8');
    this.tolerance = options.clockToleranceSeconds ?? 5;
  }

  sign(subject: string, claims: Record<string, unknown>, ttlSeconds: number): string {
    const iat = Math.floor(this.clock.now().getTime() / 1000);
    const payload: JwtPayload = {
      ...claims,
      sub: subject,
      iss: this.options.issuer,
      aud: this.options.audience,
      iat,
      exp: iat + ttlSeconds,
      jti: randomUUID(),
    };
    const unsigned = `${ENCODED_HEADER}.${encodeSegment(payload)}`;
    return `${unsigned}.${this.signature(unsigned)}`;
  }

  /** Returns the payload or throws TOKEN_INVALID / TOKEN_EXPIRED. */
  verify(token: string): JwtPayload {
    const parts = token.split('.');
    if (parts.length !== 3) {
      throw invalid('malformed');
    }
    const [encodedHeader = '', encodedPayload = '', signature = ''] = parts;

    const header = decodeSegment(encodedHeader);
    if (!isObject(header) || header.alg !== HEADER.alg) {
      throw invalid('unsupported algorithm');
    }

    const expected = Buffer.from(this.signature(`${encodedHeader}.${encodedPayload}`), 'utf8');
    const actual = Buffer.from(signature, 'utf8');
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      throw invalid('bad signature');
    }

    const payload = decodeSegment(encodedPayload);
    if (
      !isObject(payload) ||
      typeof payload.sub !== 'string' ||
      typeof payload.exp !== 'number' ||
      typeof payload.iat !== 'number'
    ) {
      throw invalid('malformed claims');
    }
    if (payload.iss !== this.options.issuer || payload.aud !== this.options.audience) {
      throw invalid('wrong issuer or audience');
    }

    const now = Math.floor(this.clock.now().getTime() / 1000);
    if (payload.iat > now + this.tolerance) {
      throw invalid('issued in the future');
    }
    if (payload.exp <= now - this.tolerance) {
      throw new AppError(ErrorCode.TOKEN_EXPIRED, 'Access token has expired');
    }
    return payload as JwtPayload;
  }

  private signature(unsigned: string): string {
    return createHmac('sha256', this.key).update(unsigned).digest('base64url');
  }
}
