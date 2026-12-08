import type { RequestHandler } from 'express';
import { requireAuthContext } from '../../middleware/authenticate.js';
import { sendSuccess } from '../../shared/http/apiResponse.js';
import { parseOrThrow } from '../../shared/http/validate.js';
import { changeRoleSchema, userIdParamsSchema } from './user.schemas.js';
import type { UserService } from './user.service.js';

export class UserController {
  constructor(private readonly users: UserService) {}

  getById: RequestHandler = async (req, res) => {
    const { id } = parseOrThrow(userIdParamsSchema, req.params);
    sendSuccess(res, { user: await this.users.getById(id) });
  };

  changeRole: RequestHandler = async (req, res) => {
    const { id } = parseOrThrow(userIdParamsSchema, req.params);
    const { role } = parseOrThrow(changeRoleSchema, req.body);
    sendSuccess(res, { user: await this.users.changeRole(requireAuthContext(res), id, role) });
  };
}
