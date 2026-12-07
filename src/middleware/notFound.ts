import type { RequestHandler } from 'express';
import { AppError, ErrorCode } from '../shared/errors/index.js';

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new AppError(ErrorCode.ROUTE_NOT_FOUND, `Route ${req.method} ${req.path} was not found`));
};
