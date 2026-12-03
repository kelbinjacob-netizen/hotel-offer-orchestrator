import type { Request, Response } from 'express';
import type { HotelOrchestrator } from '../services/hotel-orchestrator.js';
import { HttpError } from '../utils/http-error.js';

export function createHotelsController(orchestrator: HotelOrchestrator) {
  return {
    async list(_req: Request, res: Response): Promise<void> {
      const query = res.locals.hotelsQuery;
      if (!query) {
        throw new HttpError(500, 'INTERNAL', 'Query was not validated');
      }
      const result = await orchestrator.getHotels({
        city: query.city,
        minPrice: query.minPrice,
        maxPrice: query.maxPrice,
        requestId: res.locals.requestId ?? 'unknown',
      });
      res.setHeader('X-Cache', result.cache);
      if (result.workflowId) {
        res.setHeader('X-Workflow-Id', result.workflowId);
      }
      if (result.failedSuppliers.length > 0) {
        res.setHeader('X-Failed-Suppliers', result.failedSuppliers.join(','));
      }
      res.status(200).json(result.offers);
    },
  };
}
