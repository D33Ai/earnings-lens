import {
  buildFundamentals, buildScenarios, buildSensitivity, hashValuationInput,
  MODEL_VERSION, normalizeAssumptions, normalizeFinancials, valueCompany,
  ValuationInputError,
} from '../core/valuation.ts';
import type { Financials, ValuationAssumptions } from '../core/valuation.ts';
import { AppError } from '../domain/errors.ts';

/** Shared use case: the client can submit inputs, never a trusted target price. */
export function calculateResearch(body: Record<string, unknown>) {
  try {
    const financials = normalizeFinancials(body.financials as Financials);
    const assumptions = normalizeAssumptions(body.assumptions as ValuationAssumptions);
    return { financials, assumptions, valuation: valueCompany(financials, assumptions) };
  } catch (error) {
    if (error instanceof ValuationInputError) throw new AppError(400, error.code, error.message);
    throw error;
  }
}

export async function evaluateResearch(body: Record<string, unknown>) {
  const { financials, assumptions, valuation } = calculateResearch(body);
  return {
    modelVersion: MODEL_VERSION,
    financialInputHash: await hashValuationInput(financials, assumptions),
    valuation,
    fundamentals: buildFundamentals(financials),
    scenarios: buildScenarios(financials, assumptions),
    sensitivity: buildSensitivity(financials, assumptions),
    financialMutation: false,
  };
}
