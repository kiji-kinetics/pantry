import type {
  SimulatedDurableObject,
  Simulation,
} from "@kiji-kinetics/std/simulation";

type Shop = Readonly<{
  simulation: Simulation;
  object: Pick<SimulatedDurableObject<never>, "name" | "stopped">;
}>;

type ExpectedError = Readonly<{
  error: RegExp;
  fault: "the shop stopped" | "KOMOJU's answer was lost";
}>;

const EXPECTED_ERRORS: readonly ExpectedError[] = [
  {
    error: /^commerce\.komoju_webhook_failed merchant stopped$/u,
    fault: "the shop stopped",
  },
  {
    error: /^POST \/v1\/providers\/komoju\/webhooks\/\S+ answered 500 /u,
    fault: "the shop stopped",
  },
  {
    error: /^POST \/v1\/providers\/komoju\/webhooks\/\S+ answered 500 /u,
    fault: "KOMOJU's answer was lost",
  },
];

const HAPPENED: Readonly<
  Record<ExpectedError["fault"], (shop: Shop, sinceMs: number) => boolean>
> = {
  "the shop stopped": ({ simulation, object }, sinceMs) =>
    object.stopped || simulation.disturbedSince(object.name, sinceMs),
  "KOMOJU's answer was lost": ({ simulation }, sinceMs) =>
    simulation.disturbedSince("komoju", sinceMs),
};

export function isExpectedError(
  shop: Shop,
  error: string,
  sinceMs: number,
): boolean {
  return EXPECTED_ERRORS.some(
    (expected) =>
      expected.error.test(error) && HAPPENED[expected.fault](shop, sinceMs),
  );
}
