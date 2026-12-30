import type {
  JevFeatureCommand,
  JevFeaturesView,
} from "@kiji-kinetics/control-api/portal/jev-features";
import { defineToolFamily } from "@kiji-kinetics/agent-tools/define-tool";
import { ToolRequestError } from "@kiji-kinetics/agent-tools/errors";

type JevFeaturesReadTool = () => Promise<JevFeaturesView>;

type JevFeatureProposeTool = (request: JevFeatureCommand) => Promise<unknown>;

export class JevFeatureRequestError extends ToolRequestError {}

export type JevToolServices = {
  readonly readJevFeatures: JevFeaturesReadTool;
  readonly proposeJevFeature: JevFeatureProposeTool;
};

export const defineJevTool = defineToolFamily<JevToolServices>()("jev");
