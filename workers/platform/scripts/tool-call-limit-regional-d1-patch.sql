-- Regional database patch: a new shop starts with 60 tool calls for a run
-- (FND-06), not with 20.
--   Trigger provision_workspace_ai_budget writes the limit itself.
-- A shop that exists keeps its limits. Change them with the operation
-- ai_budget.set (the Access page, or Sous Chef): only the operation also
-- publishes the policy of the shop. Do not update the rows with SQL.
-- Apply this patch to each deployed REGIONAL database. Each Platform version
-- works with both forms, and a second run changes nothing.
--   wrangler d1 execute <regional database> --env production --remote --file workers/platform/scripts/tool-call-limit-regional-d1-patch.sql
DROP TRIGGER IF EXISTS provision_workspace_ai_budget;
CREATE TRIGGER provision_workspace_ai_budget AFTER INSERT ON organisation
BEGIN
  INSERT INTO workspace_ai_budget (organisation_id, max_tool_calls, previous_limits_json, updated_at)
  VALUES (NEW.organisation_id, 60, '{"maxTokens":500000,"maxWallMs":180000,"maxToolCalls":60}', NEW.created_at);
END;
