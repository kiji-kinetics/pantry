import type { WorkflowSubjectReads } from "@kiji-kinetics/authority/access-control/subject-reads";
import type { WorkflowAutomationRecords } from "@kiji-kinetics/tenancy/organisation-access/automation-records";

type PresentRow = { readonly present: 1 };

export const WORKFLOW_SUBJECT_READS: WorkflowSubjectReads = {
  subjectSources: [
    {
      reference: `SELECT 'workflow', subscription_id, NULL, version FROM cue_subscription
       WHERE organisation_id = ? AND enabled = 1`,
      option: `SELECT 'workflow', subscription_id, NULL, version, 'Event automation'
        FROM cue_subscription WHERE organisation_id = ? AND enabled = 1`,
    },
    {
      reference: `SELECT 'workflow', binding_id, NULL, revision FROM schedule_binding
       WHERE organisation_id = ? AND enabled = 1`,
      option: `SELECT 'workflow', binding_id, NULL, revision, 'Scheduled automation'
        FROM schedule_binding WHERE organisation_id = ? AND enabled = 1`,
    },
  ],

  async cueSubscriptionAuthorityIsLive(db, authority) {
    const row = await db
      .prepare(
        `SELECT 1 AS present
       FROM organisation AS organisation
       JOIN cue_subscription AS subscription
         ON subscription.organisation_id = organisation.organisation_id
       WHERE organisation.organisation_id = ?
         AND organisation.status = 'active'
         AND subscription.subscription_id = ?
         AND subscription.version = ?
         AND subscription.enabled = 1
       LIMIT 1`,
      )
      .bind(
        authority.organisationId,
        authority.workflowId,
        authority.workflowRevision,
      )
      .first<PresentRow>();
    return row?.present === 1;
  },

  async scheduleBindingAuthorityIsLive(db, authority) {
    const row = await db
      .prepare(
        `SELECT 1 AS present
       FROM organisation AS organisation
       JOIN schedule_binding AS binding
         ON binding.organisation_id = organisation.organisation_id
       WHERE organisation.organisation_id = ?
         AND organisation.status = 'active'
         AND binding.binding_id = ?
         AND binding.revision = ?
         AND binding.enabled = 1
       LIMIT 1`,
      )
      .bind(
        authority.organisationId,
        authority.workflowId,
        authority.workflowRevision,
      )
      .first<PresentRow>();
    return row?.present === 1;
  },

  async cueSubscriptionIsCurrent(db, organisationId, subject) {
    const row = await db
      .prepare(
        `SELECT 1 AS present FROM cue_subscription
      WHERE organisation_id = ? AND subscription_id = ? AND version = ? AND enabled = 1 LIMIT 1`,
      )
      .bind(organisationId, subject.workflowId, subject.workflowRevision)
      .first<PresentRow>();
    return row?.present === 1;
  },

  async scheduleBindingIsCurrent(db, organisationId, subject) {
    const row = await db
      .prepare(
        `SELECT 1 AS present FROM schedule_binding
      WHERE organisation_id = ? AND binding_id = ? AND revision = ? AND enabled = 1 LIMIT 1`,
      )
      .bind(organisationId, subject.workflowId, subject.workflowRevision)
      .first<PresentRow>();
    return row?.present === 1;
  },
};

export const WORKFLOW_AUTOMATION_RECORDS: WorkflowAutomationRecords = {
  workflowIsCurrent: (authority) => ({
    sql: `EXISTS (SELECT 1 FROM cue_subscription
          WHERE organisation_id = ? AND subscription_id = ? AND version = ? AND enabled = 1)
        OR EXISTS (SELECT 1 FROM schedule_binding
          WHERE organisation_id = ? AND binding_id = ? AND revision = ? AND enabled = 1)`,
    bindings: [
      authority.organisationId,
      authority.workflowId,
      authority.workflowRevision,
      authority.organisationId,
      authority.workflowId,
      authority.workflowRevision,
    ],
  }),
};
