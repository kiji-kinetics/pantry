import { parsePointOfSaleConfiguration } from "@kiji-kinetics/commerce-client";
import type { PointOfSaleConfiguration } from "@kiji-kinetics/commerce-contracts";

import type { CommerceDatabase } from "./database.ts";

export function readPublishedPointOfSaleConfiguration(
  database: CommerceDatabase,
  merchantId: string,
  pantryLocationId: string,
): PointOfSaleConfiguration | undefined {
  const row = database
    .prepare(
      `SELECT configuration_json AS configurationJson
     FROM point_of_sale_configuration
     WHERE merchant_id = ? AND pantry_location_id = ? AND lifecycle_state = 'published'`,
    )
    .get<Readonly<{ configurationJson: string }>>(merchantId, pantryLocationId);
  return row === undefined
    ? undefined
    : parsePointOfSaleConfiguration(JSON.parse(row.configurationJson));
}

export function readPointOfSaleConfigurationForCheckout(
  database: CommerceDatabase,
  merchantId: string,
  pantryLocationId: string,
  revision: number,
): PointOfSaleConfiguration | undefined {
  const row = database
    .prepare(
      `SELECT configuration_json AS configurationJson
     FROM point_of_sale_configuration
     WHERE merchant_id = ? AND pantry_location_id = ? AND revision = ?`,
    )
    .get<Readonly<{ configurationJson: string }>>(
      merchantId,
      pantryLocationId,
      revision,
    );
  return row === undefined
    ? undefined
    : parsePointOfSaleConfiguration(JSON.parse(row.configurationJson));
}

export function publishPointOfSaleConfiguration(
  database: CommerceDatabase,
  merchantId: string,
  configuration: PointOfSaleConfiguration,
  recordedAt: string,
): void {
  database
    .prepare(
      `UPDATE point_of_sale_configuration
     SET lifecycle_state = 'retired'
     WHERE merchant_id = ? AND pantry_location_id = ? AND lifecycle_state = 'published'`,
    )
    .run(merchantId, configuration.pantryLocationId);
  database
    .prepare(
      `INSERT INTO point_of_sale_configuration (
       merchant_id, configuration_id, revision, pantry_location_id,
       lifecycle_state, configuration_json, recorded_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (merchant_id, configuration_id, revision) DO UPDATE SET
       lifecycle_state = excluded.lifecycle_state,
       configuration_json = excluded.configuration_json,
       recorded_at = excluded.recorded_at`,
    )
    .run(
      merchantId,
      configuration.configurationId,
      configuration.revision,
      configuration.pantryLocationId,
      configuration.lifecycle.state,
      JSON.stringify(configuration),
      recordedAt,
    );
}
