import { Router, type Request, type Response } from 'express';
import swaggerUi from 'swagger-ui-express';
import { openApiDocument } from '../docs/openapi.js';
import { asyncHandler } from '../utils/async-handler.js';
import { createAdminController } from '../controllers/admin.controller.js';
import { createHealthController } from '../controllers/health.controller.js';
import { createHotelsController } from '../controllers/hotels.controller.js';
import { createSuppliersController } from '../controllers/suppliers.controller.js';
import {
  validateHotelsQuery,
  validateOutageBody,
  validateSupplierQuery,
} from '../middlewares/validate.js';
import type { HealthService } from '../services/health.service.js';
import type { HotelOrchestrator } from '../services/hotel-orchestrator.js';
import type { SupplierKey } from '../types/hotel.js';
import { prometheusContentType, renderMetrics } from '../utils/metrics.js';
import type { SupplierService } from '../services/supplier.service.js';

export interface RouteDeps {
  orchestrator: HotelOrchestrator;
  suppliers: SupplierService;
  health: HealthService;
}

export function createRouter(deps: RouteDeps): Router {
  const router = Router();
  const hotels = createHotelsController(deps.orchestrator);
  const suppliers = createSuppliersController(deps.suppliers);
  const health = createHealthController(deps.health);
  const admin = createAdminController(deps.suppliers);

  router.get('/', (_req, res) => {
    res.status(200).json({
      name: 'Hotel Offer Orchestrator',
      docs: '/docs',
      health: '/health',
      ready: '/ready',
      hotels: '/api/hotels?city=delhi',
    });
  });

  router.get('/openapi.json', (_req, res) => {
    res.status(200).json(openApiDocument);
  });
  router.use('/docs', swaggerUi.serve, swaggerUi.setup(openApiDocument));

  router.get(
    '/health',
    asyncHandler((req, res) => health.live(req, res)),
  );
  router.get(
    '/ready',
    asyncHandler((req, res) => health.ready(req, res)),
  );

  router.get(
    '/supplierA/hotels',
    validateSupplierQuery,
    asyncHandler((req, res) => suppliers.list(req, res, 'supplierA')),
  );
  router.get(
    '/supplierB/hotels',
    validateSupplierQuery,
    asyncHandler((req, res) => suppliers.list(req, res, 'supplierB')),
  );
  router.post('/supplierA/outage', validateOutageBody, markOutage(admin, 'supplierA'));
  router.post('/supplierB/outage', validateOutageBody, markOutage(admin, 'supplierB'));

  router.get(
    '/api/hotels',
    validateHotelsQuery,
    asyncHandler((req, res) => hotels.list(req, res)),
  );

  router.get(
    '/metrics',
    asyncHandler(async (_req, res) => {
      res.setHeader('content-type', prometheusContentType);
      res.status(200).send(await renderMetrics());
    }),
  );

  router.get('/api/admin/suppliers', (req, res) => {
    admin.list(req, res);
  });

  return router;
}

function markOutage(
  admin: { setOutage(req: Request, res: Response): void },
  supplier: SupplierKey,
) {
  return (req: Request, res: Response): void => {
    res.locals.supplierParams = { supplier };
    admin.setOutage(req, res);
  };
}
