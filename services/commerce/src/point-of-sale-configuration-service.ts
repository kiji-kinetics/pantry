import { parsePointOfSaleConfiguration } from "@kiji-kinetics/commerce-client";
import type { PointOfSaleConfiguration } from "@kiji-kinetics/commerce-contracts";

import type { CommerceDatabase } from "./database.ts";
import {
  publishPointOfSaleConfiguration,
  readPublishedPointOfSaleConfiguration,
} from "./point-of-sale-configuration-persistence.ts";

type PointOfSaleConfigurationError =
  | Readonly<{ code: "invalid_configuration"; field: string }>
  | Readonly<{ code: "merchant_not_found"; merchantId: string }>
  | Readonly<{
      code: "revision_conflict";
      expectedRevision: number | null;
      actualRevision: number | null;
    }>;

export type PointOfSaleConfigurationResult<TValue> =
  | Readonly<{ ok: true; value: TValue }>
  | Readonly<{ ok: false; error: PointOfSaleConfigurationError }>;

export type PublishPointOfSaleConfiguration = Readonly<{
  merchantId: string;
  expectedRevision: number | null;
  publishedAt: string;
  publishedBy: string;
  configuration: Readonly<Record<string, unknown>>;
}>;

export class PointOfSaleConfigurationService {
  readonly #database: CommerceDatabase;

  constructor(database: CommerceDatabase) {
    this.#database = database;
  }

  publish(
    input: PublishPointOfSaleConfiguration,
  ): PointOfSaleConfigurationResult<PointOfSaleConfiguration> {
    return this.#database.transaction(
      publishTransaction.bind(undefined, this.#database, input),
    );
  }

  readPublished(
    merchantId: string,
    pantryLocationId: string,
  ): PointOfSaleConfiguration | undefined {
    return readPublishedPointOfSaleConfiguration(
      this.#database,
      merchantId,
      pantryLocationId,
    );
  }

  listPublished(merchantId: string): readonly PointOfSaleConfiguration[] {
    const rows = this.#database
      .prepare(
        `SELECT configuration_json AS configurationJson
       FROM point_of_sale_configuration
       WHERE merchant_id = ? AND lifecycle_state = 'published'
       ORDER BY pantry_location_id ASC`,
      )
      .all<Readonly<{ configurationJson: string }>>(merchantId);
    return rows.map((row) =>
      parsePointOfSaleConfiguration(JSON.parse(row.configurationJson)),
    );
  }
}

function publishTransaction(
  database: CommerceDatabase,
  input: PublishPointOfSaleConfiguration,
): PointOfSaleConfigurationResult<PointOfSaleConfiguration> {
  const merchant = database
    .prepare(
      "SELECT merchant_id AS merchantId FROM merchant WHERE merchant_id = ?",
    )
    .get<Readonly<{ merchantId: string }>>(input.merchantId);
  if (merchant === undefined) {
    return {
      ok: false,
      error: { code: "merchant_not_found", merchantId: input.merchantId },
    };
  }
  const pantryLocationId = input.configuration.pantryLocationId;
  if (typeof pantryLocationId !== "string" || pantryLocationId.length === 0) {
    return {
      ok: false,
      error: {
        code: "invalid_configuration",
        field: "pointOfSaleConfiguration.pantryLocationId",
      },
    };
  }
  const current = readPublishedPointOfSaleConfiguration(
    database,
    input.merchantId,
    pantryLocationId,
  );
  const actualRevision = current?.revision ?? null;
  if (actualRevision !== input.expectedRevision) {
    return {
      ok: false,
      error: {
        code: "revision_conflict",
        expectedRevision: input.expectedRevision,
        actualRevision,
      },
    };
  }

  let configuration: PointOfSaleConfiguration;
  try {
    configuration = parsePointOfSaleConfiguration({
      ...input.configuration,
      merchantId: input.merchantId,
      revision: (actualRevision ?? 0) + 1,
      lifecycle: {
        state: "published",
        publishedAt: input.publishedAt,
        publishedBy: input.publishedBy,
      },
    });
  } catch (cause) {
    return {
      ok: false,
      error: {
        code: "invalid_configuration",
        field:
          cause instanceof Error ? cause.message : "pointOfSaleConfiguration",
      },
    };
  }
  publishPointOfSaleConfiguration(
    database,
    input.merchantId,
    configuration,
    input.publishedAt,
  );
  return { ok: true, value: configuration };
}
