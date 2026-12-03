export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export type OrchestrationCode = 'SUPPLIERS_UNAVAILABLE' | 'ORCHESTRATION_FAILED';

export class OrchestrationError extends Error {
  constructor(
    message: string,
    readonly code: OrchestrationCode,
  ) {
    super(message);
    this.name = 'OrchestrationError';
  }
}

export class OfferStoreError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OfferStoreError';
  }
}
