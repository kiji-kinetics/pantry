import type { JevFeaturesView } from "@kiji-kinetics/control-api/portal/jev-features";
import { defineToolFamily } from "@kiji-kinetics/agent-tools/define-tool";
import { ToolRequestError } from "@kiji-kinetics/agent-tools/errors";

type JevFeaturesReadTool = () => Promise<JevFeaturesView>;

export class JevFeatureRequestError extends ToolRequestError {}

export type JevToolServices = {
  readonly readJevFeatures: JevFeaturesReadTool;
};

export const defineJevTool = defineToolFamily<JevToolServices>()("jev");
