export class DurableObject<Bindings> {
  protected readonly ctx: DurableObjectState;
  protected readonly env: Bindings;

  constructor(ctx: DurableObjectState, env: Bindings) {
    this.ctx = ctx;
    this.env = env;
  }
}

export class WorkerEntrypoint {}

export class WorkflowEntrypoint {}

export const tracing = {
  enterSpan<Value>(
    _name: string,
    step: (span: { readonly isTraced: false; setAttribute(): void }) => Value,
  ): Value {
    return step({ isTraced: false, setAttribute: () => undefined });
  },
};
