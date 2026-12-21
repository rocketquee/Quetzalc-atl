import type { CostEstimate, TokenUsage } from './types.js';

interface PricingRate {
  inputPer1M: number;
  outputPer1M: number;
}

const DEFAULT_RATE: PricingRate = { inputPer1M: 1.0, outputPer1M: 3.0 };

const MODEL_RATES: Record<string, PricingRate> = {
  'gpt-4o': { inputPer1M: 2.5, outputPer1M: 10.0 },
  'gpt-4o-mini': { inputPer1M: 0.15, outputPer1M: 0.6 },
  'gemini-2.5-flash': { inputPer1M: 0.15, outputPer1M: 0.6 },
  'gemini-2.5-pro': { inputPer1M: 1.25, outputPer1M: 10.0 },
  'claude-sonnet-4-20250514': { inputPer1M: 3.0, outputPer1M: 15.0 },
  'claude-3-5-haiku-20241022': { inputPer1M: 0.8, outputPer1M: 4.0 },
  'llama-3.3-70b-versatile': { inputPer1M: 0.59, outputPer1M: 0.79 },
  'openai/gpt-4o-mini': { inputPer1M: 0.15, outputPer1M: 0.6 },
};

export function estimateModelCost(
  usage: TokenUsage,
  modelId: string,
): CostEstimate {
  const rate = MODEL_RATES[modelId] ?? DEFAULT_RATE;
  const cached = usage.cachedPromptTokens ?? 0;
  const billableInput = Math.max(0, usage.promptTokens - cached);
  const inputCost = (billableInput / 1_000_000) * rate.inputPer1M;
  const cachedCost = (cached / 1_000_000) * (rate.inputPer1M * 0.25);
  const outputCost = (usage.completionTokens / 1_000_000) * rate.outputPer1M;
  return {
    usd: Number((inputCost + cachedCost + outputCost).toFixed(6)),
    currency: 'USD',
  };
}
