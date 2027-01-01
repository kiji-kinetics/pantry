type Load = (specifier: string) => Promise<unknown>;
type ModuleContext = { __vite_ssr_dynamic_import__: Load };
type RunModule = (
  context: ModuleContext,
  ...rest: readonly unknown[]
) => Promise<unknown>;
type Evaluator = { runInlinedModule: RunModule };

const evaluator = (
  globalThis as {
    __vitest_mocker__?: { moduleRunner?: { evaluator?: Evaluator } };
  }
).__vitest_mocker__?.moduleRunner?.evaluator;
if (!evaluator)
  throw new Error("Vitest has no evaluator: read own-context-imports.ts");
const runModule = evaluator.runInlinedModule.bind(evaluator);
evaluator.runInlinedModule = runWithOwnContextImports;

function runWithOwnContextImports(
  context: ModuleContext,
  ...rest: readonly unknown[]
): Promise<unknown> {
  const load = context.__vite_ssr_dynamic_import__;
  context.__vite_ssr_dynamic_import__ = (specifier) =>
    settleInOwnContext(load(specifier));
  return runModule(context, ...rest);
}

async function settleInOwnContext<T>(loading: Promise<T>): Promise<T> {
  let settled = false;
  const settle = () => {
    settled = true;
  };
  loading.then(settle, settle);
  while (!settled) await scheduler.wait(1);
  return loading;
}
