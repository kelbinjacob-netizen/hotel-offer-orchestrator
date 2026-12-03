import {
  ApplicationFailure,
  WorkflowExecutionAlreadyStartedError,
  WorkflowFailedError,
} from '@temporalio/client';
import type { Client } from '@temporalio/client';
import { SUPPLIERS_UNAVAILABLE, WORKFLOW_TYPE } from '../config/constants.js';
import {
  normalizeCity,
  type HotelWorkflowInput,
  type HotelWorkflowResult,
} from '../types/hotel.js';
import { OrchestrationError } from '../utils/http-error.js';

export interface WorkflowGateway {
  start(workflowId: string, input: HotelWorkflowInput): Promise<HotelWorkflowResult>;
  awaitExisting(workflowId: string): Promise<HotelWorkflowResult>;
}

export async function runWithDedupedWorkflow(
  input: HotelWorkflowInput,
  gateway: WorkflowGateway,
): Promise<HotelWorkflowResult & { workflowId: string }> {
  const workflowId = `hotel-offers-${normalizeCity(input.city)}`;
  try {
    const result = await gateway.start(workflowId, input);
    return { ...result, workflowId };
  } catch (error) {
    if (!isAlreadyStarted(error)) {
      throw mapOrRethrow(error);
    }
    try {
      const result = await gateway.awaitExisting(workflowId);
      return { ...result, workflowId };
    } catch (followUp) {
      throw mapOrRethrow(followUp);
    }
  }
}

export function createTemporalGateway(
  workflow: Client['workflow'],
  taskQueue: string,
): WorkflowGateway {
  return {
    async start(workflowId, input) {
      const handle = await workflow.start(WORKFLOW_TYPE, {
        taskQueue,
        workflowId,
        workflowIdReusePolicy: 'ALLOW_DUPLICATE',
        workflowExecutionTimeout: '40 seconds',
        memo: { city: input.city },
        args: [input],
      });
      return handle.result();
    },
    async awaitExisting(workflowId) {
      return workflow.getHandle(workflowId).result();
    },
  };
}

export class TemporalHotelRunner {
  constructor(private readonly gateway: WorkflowGateway) {}

  run(input: HotelWorkflowInput): Promise<HotelWorkflowResult & { workflowId: string }> {
    return runWithDedupedWorkflow(input, this.gateway);
  }
}

function isAlreadyStarted(error: unknown): boolean {
  return error instanceof WorkflowExecutionAlreadyStartedError;
}

function mapOrRethrow(error: unknown): Error {
  const mapped = mapWorkflowFailure(error);
  return mapped ?? (error instanceof Error ? error : new Error('Workflow failed'));
}

export function mapWorkflowFailure(error: unknown): OrchestrationError | undefined {
  if (!(error instanceof WorkflowFailedError)) {
    return undefined;
  }
  const cause = error.cause;
  if (cause instanceof ApplicationFailure && cause.type === SUPPLIERS_UNAVAILABLE) {
    return new OrchestrationError('Both suppliers are unavailable', 'SUPPLIERS_UNAVAILABLE');
  }
  return new OrchestrationError('Failed to aggregate hotel offers', 'ORCHESTRATION_FAILED');
}
