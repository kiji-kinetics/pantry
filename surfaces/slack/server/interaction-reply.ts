import { RequestDeadline } from "@kiji-kinetics/kernel/request-deadline";

export async function replyToInteraction(
  responseUrl: string,
  body: Readonly<Record<string, unknown>>,
): Promise<boolean> {
  const deadline = new RequestDeadline(5_000);
  try {
    const response = await fetch(responseUrl, {
      method: "POST",
      headers: { "content-type": "application/json; charset=utf-8" },
      signal: deadline.signal,
      body: JSON.stringify(body),
    });
    await response.body?.cancel();
    return response.ok;
  } catch {
    return false;
  } finally {
    deadline.end();
  }
}

export function tellClicker(
  responseUrl: string,
  text: string,
): Promise<boolean> {
  return replyToInteraction(responseUrl, {
    response_type: "ephemeral",
    replace_original: false,
    text,
  });
}
