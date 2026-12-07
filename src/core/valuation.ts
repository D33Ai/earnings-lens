import { Decimal, decimal as d } from './decimal.ts';

/** Change when formulas, validation, precision, or output conventions change. */
export const MODEL_VERSION = 'fcff-roic-1.0.0';
export const OUTPUT_DECIMAL_PLACES = 8;

/** Historical, consolidated financials. All amounts USD millions; shares millions. */
export interface Financials {
  company: string;
  ticker: string;
  currency: 'USD';
  periodEnd: string;
  revenue: string;
  ebit: string;
  netIncome: string;
  depreciationAmortization: string;
  capitalExpenditures: string;
  operatingCashFlow: string;
  cashAndInvestments: string;
  totalDebt: string;
  dilutedShares: string;
  minorityInterest?: string;
  otherEquityClaims?: string;
  marketPrice?: string;
}

/** Rates are decimal fractions (0.10 = 10%). An explicit year-end FCFF model. */
export interface ValuationAssumptions {
  revenueGrowth: string[];
  operatingMargin: string;
  taxRate: string;
  daToRevenue: string;
  capexToRevenue: string;
  nwcToRevenue: string;
  wacc: string;
  terminalGrowth: string;
  terminalRoic: string;
  evEbitdaMultiple: string;
  peMultiple: string;
}

export interface ProjectionRow {
  year: number;
  revenue: string;
  revenueGrowth: string;
  ebit: string;
  taxes: string;
  nopat: string;
  da: string;
  capex: string;
  nwc: string;
  changeNwc: string;
  fcff: string;
  discountFactor: string;
  presentValue: string;
}
export interface QualityFlag { code: string; severity: 'info' | 'warning'; message: string }
export interface ValuationResult {
  modelVersion: string;
  currency: 'USD';
  enterpriseValue: string;
  equityValue: string;
  fairValuePerShare: string;
  marketPrice: string | null;
  upsidePercent: string | null;
  pvExplicitCashFlows: string;
  pvTerminalValue: string;
  terminalValue: string;
  terminalValueShare: string | null;
  terminalRevenue: string;
  terminalNopat: string;
  terminalReinvestment: string;
  terminalFcff: string;
  projection: ProjectionRow[];
  comparables: {
    evEbitda: { multiple: string; enterpriseValue: string; equityValue: string; fairValuePerShare: string } | null;
    pe: { multiple: string; fairValuePerShare: string } | null;
  };
  flags: QualityFlag[];
}
export interface FundamentalMetrics {
  ebitMargin: string;
  netMargin: string;
  ebitda: string;
  freeCashFlow: string;
  fcfMargin: string;
  cashConversion: string | null;
  netDebt: string;
  netDebtToEbitda: string | null;
  eps: string;
  marketCapitalization: string | null;
  enterpriseValue: string | null;
  evToEbitda: string | null;
  peRatio: string | null;
}
export type ScenarioName = 'bear' | 'base' | 'bull';
export type ScenarioAssumptions = Record<ScenarioName, ValuationAssumptions>;
export interface SensitivityGrid {
  waccValues: string[];
  terminalGrowthValues: string[];
  rows: { wacc: string; cells: { terminalGrowth: string; fairValuePerShare: string | null; error: string | null }[] }[];
}

export class ValuationInputError extends Error {
  readonly code: string;
  readonly field: string;
  constructor(field: string, message: string, code = 'INVALID_INPUT') {
    super(`${field}: ${message}`);
    this.name = 'ValuationInputError';
    this.field = field;
    this.code = code;
  }
}

const ZERO = Decimal.zero();
const ONE = Decimal.one();
const HUNDRED = d('100');
const out = (value: Decimal): string => value.toString(OUTPUT_DECIMAL_PLACES);

function read(value: unknown, field: string): Decimal {
  try { return d(value as string); }
  catch { throw new ValuationInputError(field, 'must be a finite plain decimal string (up to 12 decimal places).'); }
}
function within(value: Decimal, low: string, high: string, field: string): void {
  if (value.lt(d(low)) || value.gt(d(high))) throw new ValuationInputError(field, `must be between ${low} and ${high}.`);
}
function positive(value: Decimal, field: string): void {
  if (!value.gt(ZERO)) throw new ValuationInputError(field, 'must be greater than zero.');
}
function nonnegative(value: Decimal, field: string): void {
  if (value.lt(ZERO)) throw new ValuationInputError(field, 'must not be negative.');
}

/**
 * Select known numeric fields only. Qualitative agent prose, prompts, evidence,
 * and scores are never read by the financial model or its numerical fingerprint.
 */
export function normalizeFinancials(financials: Financials): Financials {
  if (!financials || typeof financials !== 'object') throw new ValuationInputError('financials', 'is required.');
  if (financials.currency !== 'USD') throw new ValuationInputError('currency', 'this model version supports USD only.');
  if (typeof financials.company !== 'string' || !financials.company.trim() || financials.company.length > 200) throw new ValuationInputError('company', 'must be a non-empty name of at most 200 characters.');
  if (typeof financials.ticker !== 'string' || !/^[A-Za-z0-9.^-]{1,16}$/.test(financials.ticker)) throw new ValuationInputError('ticker', 'must be a valid identifier of at most 16 characters.');
  if (typeof financials.periodEnd !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(financials.periodEnd) || Number.isNaN(Date.parse(financials.periodEnd)) || new Date(`${financials.periodEnd}T00:00:00.000Z`).toISOString().slice(0, 10) !== financials.periodEnd) {
    throw new ValuationInputError('periodEnd', 'must be an ISO calendar date (YYYY-MM-DD).');
  }
  const fields = ['revenue', 'ebit', 'netIncome', 'depreciationAmortization', 'capitalExpenditures', 'operatingCashFlow', 'cashAndInvestments', 'totalDebt', 'dilutedShares'] as const;
  const values = Object.fromEntries(fields.map(field => [field, read(financials[field], field).toString()])) as Record<typeof fields[number], string>;
  positive(d(values.revenue), 'revenue');
  positive(d(values.dilutedShares), 'dilutedShares');
  for (const field of ['depreciationAmortization', 'capitalExpenditures', 'cashAndInvestments', 'totalDebt'] as const) nonnegative(d(values[field]), field);
  const minorityInterest = read(financials.minorityInterest ?? '0', 'minorityInterest');
  const otherEquityClaims = read(financials.otherEquityClaims ?? '0', 'otherEquityClaims');
  nonnegative(minorityInterest, 'minorityInterest');
  nonnegative(otherEquityClaims, 'otherEquityClaims');
  const marketPrice = financials.marketPrice == null ? undefined : read(financials.marketPrice, 'marketPrice');
  if (marketPrice) positive(marketPrice, 'marketPrice');
  return {
    company: financials.company.trim(), ticker: financials.ticker.toUpperCase(), currency: 'USD', periodEnd: financials.periodEnd,
    ...values, minorityInterest: minorityInterest.toString(), otherEquityClaims: otherEquityClaims.toString(),
    ...(marketPrice ? { marketPrice: marketPrice.toString() } : {}),
  };
}

export function normalizeAssumptions(assumptions: ValuationAssumptions): ValuationAssumptions {
  if (!assumptions || typeof assumptions !== 'object') throw new ValuationInputError('assumptions', 'is required.');
  if (!Array.isArray(assumptions.revenueGrowth) || assumptions.revenueGrowth.length < 1 || assumptions.revenueGrowth.length > 10) throw new ValuationInputError('revenueGrowth', 'requires between 1 and 10 explicit annual growth rates.');
  const revenueGrowth = assumptions.revenueGrowth.map((rate, i) => {
    const parsed = read(rate, `revenueGrowth[${i}]`);
    within(parsed, '-0.99', '10', `revenueGrowth[${i}]`);
    return parsed.toString();
  });
  const fields = ['operatingMargin', 'taxRate', 'daToRevenue', 'capexToRevenue', 'nwcToRevenue', 'wacc', 'terminalGrowth', 'terminalRoic', 'evEbitdaMultiple', 'peMultiple'] as const;
  const values = Object.fromEntries(fields.map(field => [field, read(assumptions[field], field).toString()])) as Record<typeof fields[number], string>;
  within(d(values.operatingMargin), '-1', '1', 'operatingMargin');
  within(d(values.taxRate), '0', '1', 'taxRate');
  within(d(values.daToRevenue), '0', '1', 'daToRevenue');
  within(d(values.capexToRevenue), '0', '1', 'capexToRevenue');
  within(d(values.nwcToRevenue), '-1', '1', 'nwcToRevenue');
  within(d(values.wacc), '0', '1', 'wacc');
  positive(d(values.wacc), 'wacc');
  within(d(values.terminalGrowth), '-0.2', '0.2', 'terminalGrowth');
  within(d(values.terminalRoic), '0', '5', 'terminalRoic');
  positive(d(values.terminalRoic), 'terminalRoic');
  within(d(values.evEbitdaMultiple), '0', '200', 'evEbitdaMultiple');
  within(d(values.peMultiple), '0', '300', 'peMultiple');
  if (!d(values.wacc).gt(d(values.terminalGrowth))) throw new ValuationInputError('wacc', 'must be strictly greater than terminal growth.', 'INVALID_TERMINAL_SPREAD');
  if (d(values.terminalGrowth).gt(d(values.terminalRoic))) throw new ValuationInputError('terminalRoic', 'must be at least terminal growth; a stable terminal business cannot reinvest more than all NOPAT.', 'INVALID_TERMINAL_REINVESTMENT');
  return { revenueGrowth, ...values };
}

function equityBridge(enterpriseValue: Decimal, f: Financials): Decimal {
  return enterpriseValue.add(d(f.cashAndInvestments)).sub(d(f.totalDebt)).sub(d(f.minorityInterest ?? '0')).sub(d(f.otherEquityClaims ?? '0'));
}

/** Auditable historical ratios. CFO less capex is historical FCF, not forecast FCFF. */
export function buildFundamentals(financials: Financials): FundamentalMetrics {
  const f = normalizeFinancials(financials);
  const revenue = d(f.revenue), ebit = d(f.ebit), netIncome = d(f.netIncome), shares = d(f.dilutedShares);
  const ebitda = ebit.add(d(f.depreciationAmortization));
  const freeCashFlow = d(f.operatingCashFlow).sub(d(f.capitalExpenditures));
  const netDebt = d(f.totalDebt).sub(d(f.cashAndInvestments));
  const marketCap = f.marketPrice ? d(f.marketPrice).mul(shares) : null;
  const enterpriseValue = marketCap ? marketCap.add(netDebt).add(d(f.minorityInterest ?? '0')).add(d(f.otherEquityClaims ?? '0')) : null;
  return {
    ebitMargin: out(ebit.div(revenue)), netMargin: out(netIncome.div(revenue)), ebitda: out(ebitda),
    freeCashFlow: out(freeCashFlow), fcfMargin: out(freeCashFlow.div(revenue)),
    cashConversion: netIncome.gt(ZERO) ? out(d(f.operatingCashFlow).div(netIncome)) : null,
    netDebt: out(netDebt), netDebtToEbitda: ebitda.gt(ZERO) ? out(netDebt.div(ebitda)) : null,
    eps: out(netIncome.div(shares)), marketCapitalization: marketCap ? out(marketCap) : null,
    enterpriseValue: enterpriseValue ? out(enterpriseValue) : null,
    evToEbitda: enterpriseValue && ebitda.gt(ZERO) ? out(enterpriseValue.div(ebitda)) : null,
    peRatio: marketCap && netIncome.gt(ZERO) ? out(marketCap.div(netIncome)) : null,
  };
}

/**
 * Deterministic FCFF DCF. Taxes never assume immediate refunds on operating losses.
 * Explicit NWC starts at historical revenue times the analyst's normalized NWC ratio.
 * Terminal reinvestment = terminal NOPAT × g / terminal ROIC.
 * No AI output, time, network, randomness, or mutable state enters this function.
 */
export function valueCompany(financials: Financials, assumptions: ValuationAssumptions): ValuationResult {
  const f = normalizeFinancials(financials);
  const a = normalizeAssumptions(assumptions);
  const wacc = d(a.wacc), terminalGrowth = d(a.terminalGrowth), taxRate = d(a.taxRate);
  let revenue = d(f.revenue);
  let nwc = revenue.mul(d(a.nwcToRevenue));
  let pvExplicit = ZERO;
  let hasNegativeForecastFcff = false;
  const projection: ProjectionRow[] = [];
  for (let i = 0; i < a.revenueGrowth.length; i++) {
    const growth = d(a.revenueGrowth[i]);
    revenue = revenue.mul(ONE.add(growth));
    const ebit = revenue.mul(d(a.operatingMargin));
    const taxes = ebit.max(ZERO).mul(taxRate);
    const nopat = ebit.sub(taxes);
    const da = revenue.mul(d(a.daToRevenue));
    const capex = revenue.mul(d(a.capexToRevenue));
    const nextNwc = revenue.mul(d(a.nwcToRevenue));
    const changeNwc = nextNwc.sub(nwc);
    const fcff = nopat.add(da).sub(capex).sub(changeNwc);
    if (fcff.lt(ZERO)) hasNegativeForecastFcff = true;
    const discountFactor = ONE.div(ONE.add(wacc).pow(i + 1));
    const presentValue = fcff.mul(discountFactor);
    pvExplicit = pvExplicit.add(presentValue);
    projection.push({ year: i + 1, revenue: out(revenue), revenueGrowth: out(growth), ebit: out(ebit), taxes: out(taxes), nopat: out(nopat), da: out(da), capex: out(capex), nwc: out(nextNwc), changeNwc: out(changeNwc), fcff: out(fcff), discountFactor: out(discountFactor), presentValue: out(presentValue) });
    nwc = nextNwc;
  }
  const terminalRevenue = revenue.mul(ONE.add(terminalGrowth));
  const terminalEbit = terminalRevenue.mul(d(a.operatingMargin));
  const terminalNopat = terminalEbit.sub(terminalEbit.max(ZERO).mul(taxRate));
  const terminalReinvestment = terminalNopat.mul(terminalGrowth.div(d(a.terminalRoic)));
  const terminalFcff = terminalNopat.sub(terminalReinvestment);
  const terminalValue = terminalFcff.div(wacc.sub(terminalGrowth));
  const pvTerminal = terminalValue.div(ONE.add(wacc).pow(a.revenueGrowth.length));
  const enterpriseValue = pvExplicit.add(pvTerminal);
  const equityValue = equityBridge(enterpriseValue, f);
  const fairValue = equityValue.div(d(f.dilutedShares));
  const terminalShare = enterpriseValue.eq(ZERO) ? null : pvTerminal.div(enterpriseValue);
  const ebitda = d(f.ebit).add(d(f.depreciationAmortization));
  const multipleEv = ebitda.mul(d(a.evEbitdaMultiple));
  const multipleEquity = equityBridge(multipleEv, f);
  const flags: QualityFlag[] = [];
  if (terminalShare && terminalShare.gt(d('0.75'))) flags.push({ code: 'TERMINAL_CONCENTRATION', severity: 'warning', message: 'More than 75% of enterprise value comes from terminal value; review WACC, growth and terminal ROIC sensitivity.' });
  if (wacc.sub(terminalGrowth).lt(d('0.02'))) flags.push({ code: 'NARROW_TERMINAL_SPREAD', severity: 'warning', message: 'WACC is less than two percentage points above perpetual growth; terminal value is highly sensitive.' });
  if (d(a.terminalGrowth).gt(d('0.04'))) flags.push({ code: 'HIGH_PERPETUAL_GROWTH', severity: 'warning', message: 'Perpetual growth exceeds 4%; justify its consistency with long-run nominal economic growth.' });
  if (d(a.terminalRoic).gt(d('0.3'))) flags.push({ code: 'HIGH_TERMINAL_ROIC', severity: 'warning', message: 'Terminal ROIC exceeds 30%; this assumes an unusually durable competitive advantage.' });
  if (equityValue.lt(ZERO)) flags.push({ code: 'NEGATIVE_EQUITY_BRIDGE', severity: 'warning', message: 'Claims exceed modeled enterprise value plus cash. The negative mechanical equity result is preserved; a distressed-equity option model is outside scope.' });
  if (hasNegativeForecastFcff) flags.push({ code: 'NEGATIVE_FORECAST_FCFF', severity: 'warning', message: 'At least one forecast year has negative free cash flow to the firm.' });
  if (!terminalNopat.gt(ZERO)) flags.push({ code: 'NONPOSITIVE_TERMINAL_EARNINGS', severity: 'warning', message: 'Terminal operating earnings are not positive. A perpetual steady-state model may not be suitable.' });
  if (a.revenueGrowth.some(rate => d(rate).gt(d('0.5')))) flags.push({ code: 'HIGH_EXPLICIT_GROWTH', severity: 'warning', message: 'At least one explicit forecast year assumes revenue growth above 50%.' });
  if (!d(f.netIncome).gt(ZERO)) flags.push({ code: 'PE_NOT_MEANINGFUL', severity: 'info', message: 'P/E valuation is unavailable because historical net income is not positive.' });
  if (!ebitda.gt(ZERO)) flags.push({ code: 'EV_EBITDA_NOT_MEANINGFUL', severity: 'info', message: 'EV/EBITDA valuation is unavailable because historical EBITDA is not positive.' });
  flags.push({ code: 'NORMALIZED_WORKING_CAPITAL', severity: 'info', message: 'Opening operating working capital is normalized as historical revenue times the selected NWC/revenue ratio.' });
  flags.push({ code: 'DILUTED_SHARE_PROXY', severity: 'info', message: 'Diluted shares are an analyst-selected equity denominator; a historical weighted-average count is a proxy, not a guaranteed current fully diluted count.' });
  return {
    modelVersion: MODEL_VERSION, currency: 'USD', enterpriseValue: out(enterpriseValue), equityValue: out(equityValue), fairValuePerShare: out(fairValue), marketPrice: f.marketPrice ?? null,
    upsidePercent: f.marketPrice ? out(fairValue.div(d(f.marketPrice)).sub(ONE).mul(HUNDRED)) : null,
    pvExplicitCashFlows: out(pvExplicit), pvTerminalValue: out(pvTerminal), terminalValue: out(terminalValue), terminalValueShare: terminalShare ? out(terminalShare) : null,
    terminalRevenue: out(terminalRevenue), terminalNopat: out(terminalNopat), terminalReinvestment: out(terminalReinvestment), terminalFcff: out(terminalFcff), projection,
    comparables: {
      evEbitda: ebitda.gt(ZERO) ? { multiple: a.evEbitdaMultiple, enterpriseValue: out(multipleEv), equityValue: out(multipleEquity), fairValuePerShare: out(multipleEquity.div(d(f.dilutedShares))) } : null,
      pe: d(f.netIncome).gt(ZERO) ? { multiple: a.peMultiple, fairValuePerShare: out(d(f.netIncome).div(d(f.dilutedShares)).mul(d(a.peMultiple))) } : null,
    }, flags,
  };
}

/** Transparent mechanical scenario shifts, exposed as assumptions before valuation. */
export function deriveScenarioAssumptions(base: ValuationAssumptions): ScenarioAssumptions {
  const a = normalizeAssumptions(base);
  const shifted = (direction: 'bear' | 'bull'): ValuationAssumptions => {
    const sign = direction === 'bull' ? ONE : d('-1');
    return normalizeAssumptions({
      ...a,
      revenueGrowth: a.revenueGrowth.map(rate => d(rate).add(d('0.03').mul(sign)).max(d('-0.99')).min(d('10')).toString()),
      operatingMargin: d(a.operatingMargin).add(d('0.02').mul(sign)).max(d('-1')).min(ONE).toString(),
      wacc: d(a.wacc).sub(d('0.01').mul(sign)).max(d(a.terminalGrowth).add(d('0.005'))).max(d('0.000000000001')).min(ONE).toString(),
    });
  };
  return { bear: shifted('bear'), base: { ...a, revenueGrowth: [...a.revenueGrowth] }, bull: shifted('bull') };
}

export function buildScenarios(financials: Financials, assumptions: ValuationAssumptions | ScenarioAssumptions): Record<ScenarioName, ValuationResult> {
  const scenarios = 'revenueGrowth' in assumptions ? deriveScenarioAssumptions(assumptions) : assumptions;
  return { bear: valueCompany(financials, scenarios.bear), base: valueCompany(financials, scenarios.base), bull: valueCompany(financials, scenarios.bull) };
}

export function buildSensitivity(financials: Financials, assumptions: ValuationAssumptions, waccValues?: string[], terminalGrowthValues?: string[]): SensitivityGrid {
  const a = normalizeAssumptions(assumptions);
  const offsets = ['-0.01', '-0.005', '0', '0.005', '0.01'];
  const rates = waccValues ?? offsets.map(offset => d(a.wacc).add(d(offset)).toString());
  const growths = terminalGrowthValues ?? offsets.map(offset => d(a.terminalGrowth).add(d(offset)).toString());
  if (rates.length > 25 || growths.length > 25 || rates.length === 0 || growths.length === 0) throw new ValuationInputError('sensitivity', 'each dimension requires 1–25 values.');
  const normalizedRates = rates.map(rate => read(rate, 'sensitivity.wacc').toString());
  const normalizedGrowths = growths.map(rate => read(rate, 'sensitivity.terminalGrowth').toString());
  return {
    waccValues: normalizedRates, terminalGrowthValues: normalizedGrowths,
    rows: normalizedRates.map(wacc => ({ wacc, cells: normalizedGrowths.map(terminalGrowth => {
      try { return { terminalGrowth, fairValuePerShare: valueCompany(financials, { ...a, wacc, terminalGrowth }).fairValuePerShare, error: null }; }
      catch (error) {
        if (!(error instanceof ValuationInputError)) throw error;
        return { terminalGrowth, fairValuePerShare: null, error: error.message };
      }
    }) })),
  };
}

function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj).sort().map(key => `${JSON.stringify(key)}:${canonical(obj[key])}`).join(',')}}`;
}

/** Canonical economic input fingerprint, independent of qualitative annotations. */
export function serializeValuationInput(financials: Financials, assumptions: ValuationAssumptions): string {
  return canonical({ modelVersion: MODEL_VERSION, financials: normalizeFinancials(financials), assumptions: normalizeAssumptions(assumptions) });
}

export async function hashValuationInput(financials: Financials, assumptions: ValuationAssumptions): Promise<string> {
  const bytes = new TextEncoder().encode(serializeValuationInput(financials, assumptions));
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}
