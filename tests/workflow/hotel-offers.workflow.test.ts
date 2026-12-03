import { fileURLToPath } from 'node:url';
import { ApplicationFailure } from '@temporalio/common';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { Worker } from '@temporalio/worker';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { HotelActivities, SupplierHotel } from '../../src/types/hotel.js';

const workflowsPath = fileURLToPath(
  new URL('../../src/temporal/workflows/index.ts', import.meta.url),
);
const taskQueue = 'hotel-offers-test';

const holtinA: SupplierHotel = {
  hotelId: 'a1',
  name: 'Holtin',
  price: 6000,
  city: 'delhi',
  commissionPct: 10,
};
const holtinB: SupplierHotel = {
  hotelId: 'b1',
  name: 'Holtin',
  price: 5340,
  city: 'delhi',
  commissionPct: 20,
};
const oberoi: SupplierHotel = {
  hotelId: 'a4',
  name: 'The Oberoi',
  price: 15000,
  city: 'delhi',
  commissionPct: 12,
};

describe('hotelOffersWorkflow', () => {
  let env: TestWorkflowEnvironment;

  beforeAll(async () => {
    env = await TestWorkflowEnvironment.createTimeSkipping();
  }, 120_000);

  afterAll(async () => {
    await env?.teardown();
  });

  it('dedupes overlapping hotels and keeps a single-supplier hotel', async () => {
    const saved: unknown[] = [];
    const result = await execute(
      env,
      activities({
        supplierA: [holtinA, oberoi],
        supplierB: [holtinB],
        saved,
      }),
      'both-ok',
    );

    expect(result.failedSuppliers).toEqual([]);
    expect(result.offers).toEqual([
      { name: 'Holtin', price: 5340, supplier: 'Supplier B', commissionPct: 20 },
      { name: 'The Oberoi', price: 15000, supplier: 'Supplier A', commissionPct: 12 },
    ]);
    expect(saved).toHaveLength(1);
    const description = await env.client.workflow.getHandle('both-ok').describe();
    expect(description.memo).toMatchObject({ city: 'delhi' });
  }, 60_000);

  it('returns a partial result when one supplier fails', async () => {
    const result = await execute(
      env,
      activities({
        supplierA: new Error('supplier A down'),
        supplierB: [holtinB],
      }),
      'partial',
    );

    expect(result.failedSuppliers).toEqual(['supplierA']);
    expect(result.offers).toEqual([
      { name: 'Holtin', price: 5340, supplier: 'Supplier B', commissionPct: 20 },
    ]);
  }, 60_000);

  it('fails when both suppliers fail', async () => {
    await expect(
      execute(
        env,
        activities({
          supplierA: new Error('supplier A down'),
          supplierB: new Error('supplier B down'),
        }),
        'both-down',
      ),
    ).rejects.toMatchObject({
      cause: expect.objectContaining({ type: 'SuppliersUnavailable' }),
    });
  }, 60_000);
});

function activities(input: {
  supplierA: SupplierHotel[] | Error;
  supplierB: SupplierHotel[] | Error;
  saved?: unknown[];
}): HotelActivities {
  return {
    async fetchSupplierA() {
      return valueOrThrow(input.supplierA);
    },
    async fetchSupplierB() {
      return valueOrThrow(input.supplierB);
    },
    async saveDedupedOffers(payload) {
      input.saved?.push(payload);
    },
  };
}

function valueOrThrow(value: SupplierHotel[] | Error): SupplierHotel[] {
  if (value instanceof Error) {
    throw ApplicationFailure.retryable(value.message, 'SupplierUnavailable');
  }
  return value;
}

async function execute(
  env: TestWorkflowEnvironment,
  hotelActivities: HotelActivities,
  workflowId: string,
) {
  const worker = await Worker.create({
    connection: env.nativeConnection,
    workflowsPath,
    activities: hotelActivities,
    taskQueue,
  });
  return worker.runUntil(
    env.client.workflow.execute('hotelOffersWorkflow', {
      taskQueue,
      workflowId,
      args: [{ city: 'delhi', requestId: 'req-1' }],
    }),
  );
}
