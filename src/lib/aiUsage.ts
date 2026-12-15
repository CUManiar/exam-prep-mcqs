// Server logs contain model counts only. Rates are USD per million tokens.
export function recordUsage(model: string, response: any) {
  const u = response.usageMetadata || response.usage;
  if (!u) return;
  const input = Number(u.promptTokenCount ?? u.prompt_tokens ?? u.input_tokens);
  const output =
    Number(u.candidatesTokenCount ?? u.completion_tokens ?? u.output_tokens) +
    Number(u.thoughtsTokenCount || 0);
  if (!Number.isFinite(input + output)) return;
  let estimatedUsd: number | null = null;
  try {
    const rate = JSON.parse(process.env.AI_USD_PER_MILLION || "{}")[model];
    if (rate && Number.isFinite(rate.input) && Number.isFinite(rate.output))
      estimatedUsd = (input * rate.input + output * rate.output) / 1e6;
  } catch {}
  console.info(
    JSON.stringify({ event: "ai_usage", model, input, output, estimatedUsd }),
  );
}
