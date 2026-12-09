import type { CookieOptions, Request, RequestHandler, Response } from 'express';
import { AppError } from '../../shared/errors/index.js';
import { sendSuccess } from '../../shared/http/apiResponse.js';
import { parseOrThrow } from '../../shared/http/validate.js';
import { loginSchema, registerSchema } from './auth.schemas.js';
import type { AuthService } from './auth.service.js';
import type { AuthSession, ClientContext } from './auth.types.js';

export const REFRESH_COOKIE = 'eventseat_rt';

export interface RefreshCookieOptions {
  secure: boolean;
  sameSite: 'strict' | 'lax' | 'none';
  /** Limit the cookie to the auth routes so it is not sent with every API call. */
  path: string;
}

/** Body returned for every successful auth call. The refresh token stays in the cookie. */
interface SessionBody {
  user: AuthSession['user'];
  accessToken: string;
  expiresIn: number;
}

export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly cookie: RefreshCookieOptions,
  ) {}

  register: RequestHandler = async (req, res) => {
    const input = parseOrThrow(registerSchema, req.body);
    const session = await this.authService.register(input, clientContext(req));
    this.sendSession(res, session, 201);
  };

  login: RequestHandler = async (req, res) => {
    const input = parseOrThrow(loginSchema, req.body);
    const session = await this.authService.login(input, clientContext(req));
    this.sendSession(res, session);
  };

  refresh: RequestHandler = async (req, res) => {
    try {
      const session = await this.authService.refresh(readRefreshCookie(req), clientContext(req));
      this.sendSession(res, session);
    } catch (error) {
      // A dead refresh token is useless to the browser: drop it.
      if (AppError.isAppError(error) && error.statusCode === 401) {
        this.clearCookie(res);
      }
      throw error;
    }
  };

  logout: RequestHandler = async (req, res) => {
    await this.authService.logout(readRefreshCookie(req));
    this.clearCookie(res);
    res.status(204).end();
  };

  me: RequestHandler = async (_req, res) => {
    const { auth } = res.locals;
    if (!auth) throw AppError.unauthorized();
    sendSuccess(res, await this.authService.getProfile(auth.userId));
  };

  private sendSession(res: Response, session: AuthSession, status = 200): void {
    res.cookie(REFRESH_COOKIE, session.refreshToken, {
      ...this.cookieOptions(),
      expires: session.refreshTokenExpiresAt,
    });
    res.setHeader('Cache-Control', 'no-store');
    const body: SessionBody = {
      user: session.user,
      accessToken: session.accessToken,
      expiresIn: session.accessTokenExpiresIn,
    };
    sendSuccess(res, body, { status });
  }

  private clearCookie(res: Response): void {
    res.clearCookie(REFRESH_COOKIE, this.cookieOptions());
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

function readRefreshCookie(req: Request): string | undefined {
  const cookies = req.cookies as Record<string, unknown> | undefined;
  const value = cookies?.[REFRESH_COOKIE];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function clientContext(req: Request): ClientContext {
  return { userAgent: req.get('user-agent') ?? null };
}
