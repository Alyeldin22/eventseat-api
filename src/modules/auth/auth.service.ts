import { randomUUID } from 'node:crypto';
import { AppError, ErrorCode } from '../../shared/errors/index.js';
import type { Clock } from '../../shared/time/clock.js';
import type { UserRepository } from '../users/user.repository.js';
import { type PublicUser, type User, normalizeEmail, toPublicUser } from '../users/user.types.js';
import type { LoginInput, RegisterInput } from './auth.schemas.js';
import type { AuthSession, ClientContext } from './auth.types.js';
import type { RefreshTokenRecord, RefreshTokenRepository } from './refreshToken.repository.js';
import type { AccessTokenService } from './security/AccessTokenService.js';
import { generateOpaqueToken, hashToken } from './security/opaqueToken.js';
import type { PasswordHasher } from './security/PasswordHasher.js';

export interface AuthServiceOptions {
  refreshTokenTtlMs: number;
}

const DAY_MS = 24 * 60 * 60 * 1_000;

/**
 * Registration, login and the refresh-token lifecycle.
 *
 * Refresh tokens rotate on every use: the presented token is revoked and a new
 * one from the same *family* is issued. Presenting a token that was already
 * rotated means it was copied, so the whole family is revoked and the user
 * must sign in again (OAuth 2.0 Security BCP, "refresh token rotation").
 */
export class AuthService {
  private dummyHash: Promise<string> | undefined;

  constructor(
    private readonly users: UserRepository,
    private readonly refreshTokens: RefreshTokenRepository,
    private readonly passwords: PasswordHasher,
    private readonly accessTokens: AccessTokenService,
    private readonly clock: Clock,
    private readonly options: AuthServiceOptions = { refreshTokenTtlMs: 7 * DAY_MS },
  ) {}

  async register(input: RegisterInput, context: ClientContext): Promise<AuthSession> {
    const existing = await this.users.findByEmail(input.email);
    if (existing) {
      throw new AppError(
        ErrorCode.EMAIL_ALREADY_REGISTERED,
        'An account with this email already exists',
      );
    }

    const user = await this.users.create({
      name: input.name,
      email: normalizeEmail(input.email),
      role: input.role,
      passwordHash: await this.passwords.hash(input.password),
    });
    return this.startSession(user, randomUUID(), context);
  }

  async login(input: LoginInput, context: ClientContext): Promise<AuthSession> {
    const user = await this.users.findByEmail(input.email);

    // Always run one hash verification so response time does not reveal
    // whether the email is registered.
    const passwordMatches = await this.passwords.verify(
      input.password,
      user?.passwordHash ?? (await this.getDummyHash()),
    );
    if (!user || !passwordMatches) {
      throw new AppError(ErrorCode.INVALID_CREDENTIALS, 'Email or password is incorrect');
    }
    return this.startSession(user, randomUUID(), context);
  }

  async refresh(rawToken: string | undefined, context: ClientContext): Promise<AuthSession> {
    const record = await this.findUsableToken(rawToken);

    const user = await this.users.findById(record.userId);
    if (!user) {
      await this.refreshTokens.revokeFamily(record.familyId, this.clock.now());
      throw new AppError(ErrorCode.INVALID_TOKEN, 'Refresh token is invalid');
    }

    const nextToken = generateOpaqueToken();
    const rotated = await this.refreshTokens.markRotated(
      record.id,
      hashToken(nextToken),
      this.clock.now(),
    );
    if (!rotated) {
      // Lost a race with another request using the same token: treat as reuse.
      throw await this.reuseDetected(record);
    }
    return this.issueSession(user, record.familyId, nextToken, context);
  }

  /** Ends the session on this device. Idempotent: unknown tokens are ignored. */
  async logout(rawToken: string | undefined): Promise<void> {
    if (!rawToken) return;
    const record = await this.refreshTokens.findByHash(hashToken(rawToken));
    if (record) {
      await this.refreshTokens.revokeFamily(record.familyId, this.clock.now());
    }
  }

  async getProfile(userId: string): Promise<PublicUser> {
    const user = await this.users.findById(userId);
    if (!user) {
      throw AppError.notFound('User', userId);
    }
    return toPublicUser(user);
  }

  private async findUsableToken(rawToken: string | undefined): Promise<RefreshTokenRecord> {
    if (!rawToken) {
      throw new AppError(ErrorCode.INVALID_TOKEN, 'Refresh token is missing');
    }
    const record = await this.refreshTokens.findByHash(hashToken(rawToken));
    if (!record) {
      throw new AppError(ErrorCode.INVALID_TOKEN, 'Refresh token is invalid');
    }
    if (record.revokedAt) {
      throw await this.reuseDetected(record);
    }
    if (record.expiresAt.getTime() <= this.clock.now().getTime()) {
      throw new AppError(ErrorCode.TOKEN_EXPIRED, 'Refresh token has expired');
    }
    return record;
  }

  private async reuseDetected(record: RefreshTokenRecord): Promise<AppError> {
    const revoked = await this.refreshTokens.revokeFamily(record.familyId, this.clock.now());
    return new AppError(
      ErrorCode.REFRESH_TOKEN_REUSED,
      'Refresh token was already used; please sign in again',
      { details: { familyId: record.familyId, revokedTokens: revoked } },
    );
  }

  private startSession(user: User, familyId: string, context: ClientContext): Promise<AuthSession> {
    return this.issueSession(user, familyId, generateOpaqueToken(), context);
  }

  private async issueSession(
    user: User,
    familyId: string,
    refreshToken: string,
    context: ClientContext,
  ): Promise<AuthSession> {
    const refreshTokenExpiresAt = new Date(
      this.clock.now().getTime() + this.options.refreshTokenTtlMs,
    );
    await this.refreshTokens.create({
      userId: user.id,
      familyId,
      tokenHash: hashToken(refreshToken),
      expiresAt: refreshTokenExpiresAt,
      userAgent: context.userAgent?.slice(0, 512) ?? null,
    });

    const access = this.accessTokens.sign({ sub: user.id, role: user.role });
    return {
      user: toPublicUser(user),
      accessToken: access.token,
      accessTokenExpiresIn: access.expiresInSeconds,
      refreshToken,
      refreshTokenExpiresAt,
    };
  }

  private getDummyHash(): Promise<string> {
    this.dummyHash ??= this.passwords.hash(generateOpaqueToken());
    return this.dummyHash;
  }
}
