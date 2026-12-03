import type { Request, Response } from 'express';
import type { HealthService } from '../services/health.service.js';

export function createHealthController(health: HealthService) {
  return {
    async live(_req: Request, res: Response): Promise<void> {
      const report = await health.live();
      res.status(report.httpStatus).json({ status: report.status, checks: report.checks });
    },
    async ready(_req: Request, res: Response): Promise<void> {
      const report = await health.ready();
      res.status(report.httpStatus).json({ status: report.status, checks: report.checks });
    },
  };
}
