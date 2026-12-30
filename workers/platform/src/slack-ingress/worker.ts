import {
  handleSlackIngress,
  type SlackIngressEnv,
} from "@kiji-kinetics/surface-slack/server/slack-ingress/handler";

export default {
  fetch(
    request: Request,
    env: SlackIngressEnv,
    ctx: ExecutionContext,
  ): Promise<Response> {
    return handleSlackIngress(request, env, ctx);
  },
} satisfies ExportedHandler<SlackIngressEnv>;
