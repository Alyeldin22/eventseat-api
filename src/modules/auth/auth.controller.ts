import type { CookieOptions, Request, RequestHandler, Response } from 'express';
import { requireAuthContext } from '../../middleware/authenticate.js';
import { sendSuccess } from '../../shared/http/apiResponse.js';
import { parseCookies } from '../../shared/http/cookies.js';
import { parseOrThrow } from '../../shared/http/validate.js';
import { loginSchema, registerSchema } from './auth.schemas.js';
import type { AuthService } from './auth.service.js';
import type { AuthSession, ClientInfo } from './auth.types.js';

export interface RefreshCookieConfig {
  name: string;
  secure: boolean;
  sameSite: 'strict' | 'lax' | 'none';
  /** Scoped to the auth routes so the cookie is not sent with every API call. */
  path: string;
}

function clientInfo(req: Request): ClientInfo {
  return { userAgent: req.get('user-agent') ?? null };
}

/**
 * HTTP adapter for AuthService. The refresh token only ever travels in an
 * httpOnly cookie (unreadable by JavaScript, so XSS cannot steal it); the
 * short-lived access token goes in the JSON body and lives in memory.
 */
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly cookie: RefreshCookieConfig,
  ) {}

  register: RequestHandler = async (req, res) => {
    const input = parseOrThrow(registerSchema, req.body);
    this.sendSession(res, await this.auth.register(input, clientInfo(req)), 201);
  };

  login: RequestHandler = async (req, res) => {
    const input = parseOrThrow(loginSchema, req.body);
    this.sendSession(res, await this.auth.login(input, clientInfo(req)));
  };

  refresh: RequestHandler = async (req, res) => {
    try {
      this.sendSession(res, await this.auth.refresh(this.readRefreshToken(req), clientInfo(req)));
    } catch (error) {
      // A dead refresh token should not linger in the browser.
      this.clearCookie(res);
      throw error;
    }
  };

  logout: RequestHandler = async (req, res) => {
    await this.auth.logout(this.readRefreshToken(req));
    this.clearCookie(res);
    sendSuccess(res, { signedOut: true });
  };

  logoutEverywhere: RequestHandler = async (_req, res) => {
    const { userId } = requireAuthContext(res);
    const sessionsRevoked = await this.auth.logoutEverywhere(userId);
    this.clearCookie(res);
    sendSuccess(res, { signedOut: true, sessionsRevoked });
  };

  me: RequestHandler = async (_req, res) => {
    const user = await this.auth.currentUser(requireAuthContext(res));
    sendSuccess(res, { user });
  };

  private sendSession(res: Response, session: AuthSession, status = 200): void {
    res.cookie(this.cookie.name, session.refreshToken, {
      ...this.cookieOptions(),
      expires: session.refreshTokenExpiresAt,
    });
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(
      res,
      {
        user: session.user,
        accessToken: session.accessToken,
        accessTokenExpiresAt: session.accessTokenExpiresAt.toISOString(),
      },
      { status },
    );
  }

  private readRefreshToken(req: Request): string | undefined {
    return parseCookies(req.headers.cookie)[this.cookie.name];
  }

  private clearCookie(res: Response): void {
    res.clearCookie(this.cookie.name, this.cookieOptions());
  }

  private cookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      secure: this.cookie.secure,
      sameSite: this.cookie.sameSite,
      path: this.cookie.path,
    };
  }
}
