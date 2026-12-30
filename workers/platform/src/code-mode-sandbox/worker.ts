export { CodeModeSandbox } from "@kiji-kinetics/agent/code-mode-sandbox/sandbox";

export default {
  fetch(): Response {
    return new Response(null, { status: 404 });
  },
} satisfies ExportedHandler;
