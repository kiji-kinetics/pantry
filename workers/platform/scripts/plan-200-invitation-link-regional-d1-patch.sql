-- Regional database patch: the trigger organisation_invitation_closed changes.
--
-- Plan 200: a person makes the link of an open invitation in a step of its own
-- (New link). The token hash of an open invitation can change now. Each other
-- column stays fixed, and a closed invitation stays closed.
--
-- Apply to each deployed REGIONAL database BEFORE the Worker upload. The Worker
-- before this release never changes the token hash, so it works with both forms.
--   wrangler d1 execute <regional database> --env production --remote --file workers/platform/scripts/plan-200-invitation-link-regional-d1-patch.sql
-- A second run gives the same trigger.
DROP TRIGGER IF EXISTS organisation_invitation_closed;
CREATE TRIGGER organisation_invitation_closed BEFORE UPDATE ON organisation_invitation
WHEN OLD.state <> 'pending' OR NEW.organisation_id <> OLD.organisation_id
  OR NEW.invitation_id <> OLD.invitation_id OR NEW.email <> OLD.email OR NEW.role <> OLD.role
  OR (NEW.token_hash <> OLD.token_hash AND NEW.state <> 'pending')
  OR NEW.created_at <> OLD.created_at OR NEW.expires_at <> OLD.expires_at
BEGIN SELECT RAISE(ABORT, 'organisation_invitation_closed'); END;
