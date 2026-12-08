import { randomUUID } from 'node:crypto';
import { AppError, ErrorCode } from '../../shared/errors/index.js';
import type { JwtService } from '../../shared/security/jwt.js';
import { generateOpaqueToken, hashOpaqueToken } from '../../shared/security/opaqueToken.js';
import type { PasswordHasher } from '../../shared/security/passwordHasher.js';
import type { Clock } from '../../shared/time/clock.js';
import { isRole, type User, type UserRepository } from '../users/user.types.js';
import type { LoginInput, RegisterInput } from './auth.schemas.js';
import type { AuthConfig, AuthContext, AuthSession, ClientInfo } from './auth.types.js';
import type { RefreshTokenRecord, RefreshTokenRepository } from './refreshToken.types.js';

const DAY_MS = 86_400_000;

/**
 * Authentication use cases: register, login, refresh-token rotation with
 * reuse detection, logout and access-token verification. Framework-free:
 * cookies and headers are the controller's concern.
 */
export class AuthService {
  /** Lazily computed hash used to keep login timing equal for unknown emails. */
  private dummyHash: Promise<string> | undefined;

  constructor(
    private readonly users: UserRepository,
    private readonly refreshTokens: RefreshTokenRepository,
    private readonly hasher: PasswordHasher,
    private readonly jwt: JwtService,
    private readonly clock: Clock,
    private readonly config: AuthConfig,
  ) {}

  async register(input: RegisterInput, client: ClientInfo): Promise<AuthSession> {
    const passwordHash = await this.hasher.hash(input.password);
    const user = await this.users.create({
      email: input.email,
      name: input.name,
      role: input.role,
      passwordHash,
    });
    return this.startSession(user, randomUUID(), client);
  }

  async login(input: LoginInput, client: ClientInfo): Promise<AuthSession> {
    const credentials = await this.users.findCredentialsByEmail(input.email);
    if (!credentials) {
      // Spend the same time as a real check so response timing does not reveal which emails exist.
      this.dummyHash ??= this.hasher.hash(randomUUID());
      await this.hasher.verify(input.password, await this.dummyHash);
      throw this.invalidCredentials();
    }
    const valid = await this.hasher.verify(input.password, credentials.passwordHash);
    if (!valid) {
      throw this.invalidCredentials();
    }
    return this.startSession(credentials.user, randomUUID(), client);
  }

  /**
   * Rotates a refresh token. Each token works exactly once: presenting one
   * that was already rotated revokes its whole family (every session that
   * descends from the same login), because only a thief or a replay would
   * still hold it.
   */
  async refresh(rawToken: string | undefined, client: ClientInfo): Promise<AuthSession> {
    if (!rawToken) {
      throw new AppError(ErrorCode.TOKEN_INVALID, 'Refresh token is missing');
    }
    const now = this.clock.now();
    const record = await this.refreshTokens.findByHash(hashOpaqueToken(rawToken));
    if (!record) {
      throw new AppError(ErrorCode.TOKEN_INVALID, 'Refresh token is invalid');
    }
    if (record.rotatedAt) {
      throw await this.reuseDetected(record, now);
    }
    if (record.revokedAt) {
      throw new AppError(ErrorCode.TOKEN_INVALID, 'Session has ended');
    }
    if (record.expiresAt.getTime() <= now.getTime()) {
      throw new AppError(ErrorCode.TOKEN_EXPIRED, 'Session has expired');
    }

    const user = await this.users.findById(record.userId);
    if (!user) {
      await this.refreshTokens.revokeFamily(record.familyId, now);
      throw new AppError(ErrorCode.TOKEN_INVALID, 'Session has ended');
    }

    // Compare-and-set: if a concurrent request rotated it first, this is a replay.
    if (!(await this.refreshTokens.markRotated(record.id, now))) {
      throw await this.reuseDetected(record, now);
    }
    return this.startSession(user, record.familyId, client);
  }

  /** Ends the session family of the given refresh token. Idempotent. */
  async logout(rawToken: string | undefined): Promise<void> {
    if (!rawToken) {
      return;
    }
    const record = await this.refreshTokens.findByHash(hashOpaqueToken(rawToken));
    if (record) {
      await this.refreshTokens.revokeFamily(record.familyId, this.clock.now());
    }
  }

  /** Signs the user out on every device. */
  logoutEverywhere(userId: string): Promise<number> {
    return this.refreshTokens.revokeAllForUser(userId, this.clock.now());
  }

  async currentUser(auth: AuthContext): Promise<User> {
    const user = await this.users.findById(auth.userId);
    if (!user) {
      throw AppError.notFound('User', auth.userId);
    }
    return user;
  }

  /** Verifies an access token and returns the caller's identity. */
  verifyAccessToken(token: string): AuthContext {
    const payload = this.jwt.verify(token);
    if (!isRole(payload.role)) {
      throw new AppError(ErrorCode.TOKEN_INVALID, 'Access token is invalid');
    }
    return { userId: payload.sub, role: payload.role };
  }

  private async startSession(
    user: User,
    familyId: string,
    client: ClientInfo,
  ): Promise<AuthSession> {
    const now = this.clock.now();
    const { accessTokenTtlSeconds, refreshTokenTtlDays } = this.config;

    const refreshToken = generateOpaqueToken();
    const refreshTokenExpiresAt = new Date(now.getTime() + refreshTokenTtlDays * DAY_MS);
    await this.refreshTokens.create({
      userId: user.id,
      familyId,
      tokenHash: hashOpaqueToken(refreshToken),
      expiresAt: refreshTokenExpiresAt,
      userAgent: client.userAgent?.slice(0, 300) ?? null,
    });

    return {
      user,
      accessToken: this.jwt.sign(user.id, { role: user.role }, accessTokenTtlSeconds),
      accessTokenExpiresAt: new Date(now.getTime() + accessTokenTtlSeconds * 1000),
      refreshToken,
      refreshTokenExpiresAt,
    };
  }

  private async reuseDetected(record: RefreshTokenRecord, now: Date): Promise<AppError> {
    await this.refreshTokens.revokeFamily(record.familyId, now);
    return new AppError(
      ErrorCode.REFRESH_TOKEN_REUSED,
      'This session was used from somewhere else and has been closed. Please sign in again.',
    );
  }

  private invalidCredentials(): AppError {
    return new AppError(ErrorCode.INVALID_CREDENTIALS, 'Email or password is incorrect');
  }
}
