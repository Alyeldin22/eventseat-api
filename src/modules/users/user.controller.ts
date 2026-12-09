import type { RequestHandler } from 'express';
import { AppError } from '../../shared/errors/index.js';
import { sendSuccess } from '../../shared/http/apiResponse.js';
import { parseOrThrow } from '../../shared/http/validate.js';
import { updateRoleSchema } from '../auth/auth.schemas.js';
import type { UserService } from './user.service.js';

export class UserController {
  constructor(private readonly userService: UserService) {}

  changeRole: RequestHandler<{ id: string }> = async (req, res) => {
    const { auth } = res.locals;
    if (!auth) throw AppError.unauthorized();
    const { role } = parseOrThrow(updateRoleSchema, req.body);
    sendSuccess(res, await this.userService.changeRole(auth.userId, req.params.id, role));
  };
}
