/**
 * The schema versions of the four Actors. This module holds constants only,
 * so a Worker that reads one version loads nothing else, and the Actor router
 * needs no import of the Session schema.
 */
/**
 * 11: Refactor 19 step 5 dropped the commerce read copy (`commerce_cue`
 * version 1). A Platform from before cannot start an upgraded Organisation.
 */
export const ORGANISATION_ACTOR_SCHEMA_VERSION = 11;
export const CASE_ACTOR_SCHEMA_VERSION = 2;
export const CONNECTOR_ACTOR_SCHEMA_VERSION = 2;
/** The Session schema is in agent-session-schema.ts: change both together. */
export const CANONICAL_SESSION_SCHEMA_VERSION = 33;
