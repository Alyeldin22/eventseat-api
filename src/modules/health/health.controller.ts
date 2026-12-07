import type { RequestHandler } from 'express';
import { AppError } from '../../shared/errors/index.js';
import { sendSuccess } from '../../shared/http/apiResponse.js';
import type { HealthService } from './health.service.js';

export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  liveness: RequestHandler = (_req, res) => {
    sendSuccess(res, this.healthService.liveness());
  };

  readiness: RequestHandler = async (_req, res) => {
    const report = await this.healthService.readiness();
    if (report.status !== 'ready') {
      throw AppError.serviceUnavailable('Service is not ready', report);
    }
    sendSuccess(res, report);
  };
}
