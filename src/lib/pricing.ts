// ── Rough cost estimate ────
// US dollars per million tokens (input, output). OpenAI changes prices, so this is a guide, not a bill.
const PRICES: [prefix: string, input: number, output: number][] = [
  ["gpt-4.1-nano", 0.1, 0.4],
  ["gpt-4.1-mini", 0.4, 1.6],
  ["gpt-4.1", 2, 8],
  ["gpt-4o-mini", 0.15, 0.6],
  ["gpt-4o", 2.5, 10],
  ["gpt-5-nano", 0.05, 0.4],
  ["gpt-5-mini", 0.25, 2],
  ["gpt-5", 1.25, 10],
]

export function estimateCost(model: string, input: number, output: number): number | null {
  const hit = PRICES.find(([prefix]) => model.startsWith(prefix))
  return hit ? (input * hit[1] + output * hit[2]) / 1_000_000 : null
}

export const formatCost = (usd: number | null) =>
  usd === null ? "unknown model price" : usd < 0.0001 ? "under $0.0001" : `$${usd.toFixed(4)}`
