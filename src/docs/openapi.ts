export const openApiDocument = {
  openapi: '3.0.3',
  info: {
    title: 'Hotel Offer Orchestrator',
    version: '1.0.0',
    description:
      'Aggregates hotel offers from Supplier A and Supplier B, deduplicates them with Temporal, stores them in Redis, and filters by price with ZRANGEBYSCORE.',
  },
  servers: [{ url: 'http://localhost:4317' }],
  tags: [{ name: 'Hotels' }, { name: 'Suppliers' }, { name: 'Health' }, { name: 'Admin' }],
  paths: {
    '/api/hotels': {
      get: {
        tags: ['Hotels'],
        summary: 'Best offer per hotel for a city',
        parameters: [
          { $ref: '#/components/parameters/city' },
          { $ref: '#/components/parameters/minPrice' },
          { $ref: '#/components/parameters/maxPrice' },
        ],
        responses: {
          '200': {
            description:
              'Deduplicated offers. Partial supplier failures stay a JSON array and are named in X-Failed-Suppliers.',
            headers: {
              'X-Cache': { schema: { type: 'string', enum: ['HIT', 'MISS'] } },
              'X-Workflow-Id': { schema: { type: 'string' } },
              'X-Failed-Suppliers': {
                schema: { type: 'string' },
                description: 'Comma-separated supplier keys when a supplier failed.',
              },
              'x-request-id': { schema: { type: 'string' } },
            },
            content: {
              'application/json': {
                schema: { type: 'array', items: { $ref: '#/components/schemas/HotelOffer' } },
              },
            },
          },
          '400': { $ref: '#/components/responses/Error' },
          '502': { $ref: '#/components/responses/Error' },
          '503': { $ref: '#/components/responses/Error' },
        },
      },
    },
    '/supplierA/hotels': supplierPath('Supplier A'),
    '/supplierB/hotels': supplierPath('Supplier B'),
    '/health': {
      get: {
        tags: ['Health'],
        summary: 'Liveness of suppliers, Redis, and Temporal',
        responses: {
          '200': { description: 'All dependencies are up', content: healthContent() },
          '503': { description: 'One or more dependencies are down', content: healthContent() },
        },
      },
    },
    '/ready': {
      get: {
        tags: ['Health'],
        summary: 'Readiness of Redis and Temporal',
        responses: {
          '200': { description: 'Ready to serve traffic' },
          '503': { description: 'Redis or Temporal is unavailable' },
        },
      },
    },
    '/supplierA/outage': outagePath('Supplier A'),
    '/supplierB/outage': outagePath('Supplier B'),
    '/api/admin/suppliers': {
      get: {
        tags: ['Admin'],
        summary: 'Current simulated supplier outages',
        responses: { '200': { description: 'Outage flags' } },
      },
    },
    '/api/admin/suppliers/{supplier}/outage': {
      post: {
        tags: ['Admin'],
        summary: 'Simulate a supplier outage',
        parameters: [
          {
            name: 'supplier',
            in: 'path',
            required: true,
            schema: { type: 'string', enum: ['supplierA', 'supplierB'] },
          },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['down'],
                properties: { down: { type: 'boolean' } },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Outage updated' },
          '400': { $ref: '#/components/responses/Error' },
        },
      },
    },
  },
  components: {
    parameters: {
      city: {
        name: 'city',
        in: 'query',
        required: true,
        schema: { type: 'string', example: 'delhi' },
      },
      minPrice: {
        name: 'minPrice',
        in: 'query',
        required: false,
        schema: { type: 'integer', minimum: 0, example: 5000 },
      },
      maxPrice: {
        name: 'maxPrice',
        in: 'query',
        required: false,
        schema: { type: 'integer', minimum: 0, example: 8000 },
      },
    },
    responses: {
      Error: {
        description: 'Error',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/Error' },
          },
        },
      },
    },
    schemas: {
      HotelOffer: {
        type: 'object',
        required: ['name', 'price', 'supplier', 'commissionPct'],
        properties: {
          name: { type: 'string', example: 'Holtin' },
          price: { type: 'integer', example: 5340 },
          supplier: { type: 'string', enum: ['Supplier A', 'Supplier B'], example: 'Supplier B' },
          commissionPct: { type: 'integer', example: 20 },
        },
      },
      SupplierHotel: {
        type: 'object',
        required: ['hotelId', 'name', 'price', 'city', 'commissionPct'],
        properties: {
          hotelId: { type: 'string', example: 'a1' },
          name: { type: 'string', example: 'Holtin' },
          price: { type: 'integer', example: 6000 },
          city: { type: 'string', example: 'delhi' },
          commissionPct: { type: 'integer', example: 10 },
        },
      },
      Error: {
        type: 'object',
        required: ['error'],
        properties: {
          error: {
            type: 'object',
            required: ['code', 'message'],
            properties: {
              code: { type: 'string' },
              message: { type: 'string' },
              details: {},
              requestId: { type: 'string' },
            },
          },
        },
      },
    },
  },
};

function supplierPath(label: string): {
  get: {
    tags: string[];
    summary: string;
    parameters: Array<{ $ref: string }>;
    responses: Record<string, unknown>;
  };
} {
  return {
    get: {
      tags: ['Suppliers'],
      summary: `${label} hotels for a city`,
      parameters: [{ $ref: '#/components/parameters/city' }],
      responses: {
        '200': {
          description: 'Static supplier catalog',
          content: {
            'application/json': {
              schema: { type: 'array', items: { $ref: '#/components/schemas/SupplierHotel' } },
            },
          },
        },
        '400': { $ref: '#/components/responses/Error' },
        '503': { $ref: '#/components/responses/Error' },
      },
    },
  };
}

function outagePath(label: string): { post: Record<string, unknown> } {
  return {
    post: {
      tags: ['Suppliers'],
      summary: `Mark ${label} down or back up`,
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['down'],
              properties: { down: { type: 'boolean' } },
            },
          },
        },
      },
      responses: {
        '200': { description: 'Outage flag updated' },
        '400': { $ref: '#/components/responses/Error' },
      },
    },
  };
}

function healthContent(): { 'application/json': { schema: { type: 'object' } } } {
  return { 'application/json': { schema: { type: 'object' } } };
}
