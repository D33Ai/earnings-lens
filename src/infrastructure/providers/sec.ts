import { AppError as ApiError } from '../../domain/errors.ts';
import { readBoundedBytes } from '../http.ts';
import { sha256 } from '../crypto.ts';

type Fact = { val?: unknown; start?: string; end?: string; filed?: string; form?: string; accn?: string; fy?: number; fp?: string; frame?: string };
export type SecCandidate = { metric: string; tag: string; value: string; unit: 'USD_millions' | 'shares_millions'; periodStart: string | null; periodEnd: string; filed: string; accession: string; form: string; sourceUrl: string; requiresReview: true };
const TAGS: Record<string, { unit: 'USD' | 'shares'; kind: 'annual' | 'instant'; tags: string[] }> = {
  revenue: { unit: 'USD', kind: 'annual', tags: ['RevenueFromContractWithCustomerExcludingAssessedTax', 'Revenues', 'SalesRevenueNet'] },
  ebit: { unit: 'USD', kind: 'annual', tags: ['OperatingIncomeLoss'] },
  netIncome: { unit: 'USD', kind: 'annual', tags: ['NetIncomeLoss'] },
  depreciationAmortization: { unit: 'USD', kind: 'annual', tags: ['DepreciationDepletionAndAmortization', 'DepreciationDepletionAndAmortizationPropertyPlantAndEquipment', 'DepreciationAmortizationAndAccretionNet'] },
  capitalExpenditures: { unit: 'USD', kind: 'annual', tags: ['PaymentsToAcquirePropertyPlantAndEquipment', 'PaymentsToAcquireProductiveAssets'] },
  operatingCashFlow: { unit: 'USD', kind: 'annual', tags: ['NetCashProvidedByUsedInOperatingActivities'] },
  cashAndEquivalents: { unit: 'USD', kind: 'instant', tags: ['CashAndCashEquivalentsAtCarryingValue'] },
  shortTermInvestments: { unit: 'USD', kind: 'instant', tags: ['ShortTermInvestments', 'AvailableForSaleSecuritiesCurrent'] },
  longTermDebt: { unit: 'USD', kind: 'instant', tags: ['LongTermDebtNoncurrent', 'LongTermDebt'] },
  currentDebt: { unit: 'USD', kind: 'instant', tags: ['LongTermDebtCurrent', 'ShortTermBorrowings'] },
  dilutedShares: { unit: 'shares', kind: 'annual', tags: ['WeightedAverageNumberOfDilutedSharesOutstanding'] },
};

export function validateCik(value: string): string {
  if (!/^[0-9]{1,10}$/.test(value) || /^0+$/.test(value)) throw new ApiError(400, 'INVALID_CIK', 'Use a company CIK containing 1-10 digits.');
  return value.padStart(10, '0');
}

function exactMillions(value: unknown): string | null {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) return null;
  const units = BigInt(value);
  const sign = units < 0 ? '-' : '';
  const absolute = units < 0 ? -units : units;
  const fraction = (absolute % 1_000_000n).toString().padStart(6, '0').replace(/0+$/, '');
  return `${sign}${absolute / 1_000_000n}${fraction ? `.${fraction}` : ''}`;
}

/** Candidate extraction deliberately does not silently choose among restatements,
 * concepts with different scope, instant dates, or overlapping annual contexts. */
export function normalizeCompanyFacts(payload: unknown, cikInput: string, asOf: string) {
  const cik = validateCik(cikInput);
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new ApiError(502, 'INVALID_SEC_RESPONSE', 'SEC returned invalid company data.');
  const root = payload as { cik?: unknown; entityName?: unknown; facts?: { 'us-gaap'?: Record<string, { units?: Record<string, Fact[]> }> } };
  if (String(root.cik).padStart(10, '0') !== cik) throw new ApiError(502, 'SEC_IDENTITY_MISMATCH', 'SEC data did not match the requested company.');
  const gaap = root.facts?.['us-gaap'];
  if (!gaap) throw new ApiError(422, 'US_GAAP_NOT_AVAILABLE', 'No standard US-GAAP company facts were found. Review the company filing manually.');
  const candidates: SecCandidate[] = [];
  for (const [metric, spec] of Object.entries(TAGS)) {
    for (const tag of spec.tags) {
      const rows = gaap[tag]?.units?.[spec.unit] ?? [];
      const seen = new Set<string>();
      const eligible = rows.filter(row => {
        if (!row.end || !row.filed || !row.accn || !/^\d{10}-\d{2}-\d{6}$/.test(row.accn) || !['10-K', '10-K/A'].includes(row.form ?? '') || row.filed > asOf || row.end > asOf) return false;
        if (spec.kind === 'annual') {
          if (!row.start) return false;
          const days = (Date.parse(row.end) - Date.parse(row.start)) / 86400000;
          if (!Number.isFinite(days) || days < 330 || days > 400) return false;
        } else if (row.start) return false;
        return true;
      }).sort((a, b) => b.filed!.localeCompare(a.filed!) || b.end!.localeCompare(a.end!));
      for (const row of eligible.slice(0, 20)) {
        const value = exactMillions(row.val);
        if (value === null) continue;
        const key = `${row.accn}:${row.start ?? ''}:${row.end}:${value}`;
        if (seen.has(key)) continue;
        seen.add(key);
        candidates.push({ metric, tag, value, unit: spec.unit === 'USD' ? 'USD_millions' : 'shares_millions', periodStart: row.start ?? null, periodEnd: row.end!, filed: row.filed!, accession: row.accn!, form: row.form!, sourceUrl: `https://www.sec.gov/Archives/edgar/data/${BigInt(cik)}/${row.accn!.replaceAll('-', '')}/`, requiresReview: true });
      }
    }
  }
  return {
    cik,
    company: typeof root.entityName === 'string' ? root.entityName : 'SEC registrant',
    asOf,
    candidates,
    autoApplied: false,
    warnings: [
      'These are unapproved filing candidates, not a completed valuation input set.',
      'Match annual start/end dates and one filing accession; resolve amendments, taxonomy scope, omitted custom tags, cash/investment overlap, and debt components before approval.',
      'Annual weighted-average diluted shares are historical and may differ from current fully diluted shares.',
      'Cash capex concepts may differ in intangible-asset scope. Depreciation concepts may include depletion or accretion.',
      'A filed-by cutoff filters reporting dates but is not a full historical point-in-time database guarantee.',
    ],
  };
}

export async function fetchSecFacts(cikInput: string, userAgent: string, asOf: string, fetcher: typeof fetch = fetch) {
  const cik = validateCik(cikInput);
  if (!userAgent || !/[^\s@]+@[^\s@]+\.[^\s@]+/.test(userAgent) || userAgent.length > 250 || /[\r\n]/.test(userAgent)) throw new ApiError(503, 'SEC_NOT_CONFIGURED', 'Configure a SEC_USER_AGENT identifying the application and an operator contact email.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf) || Number.isNaN(Date.parse(asOf)) || new Date(`${asOf}T00:00:00Z`).toISOString().slice(0, 10) !== asOf) throw new ApiError(400, 'INVALID_AS_OF', 'asOf must be an ISO calendar date.');
  const sourceUrl = `https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`;
  let response: Response;
  try { response = await fetcher(sourceUrl, { headers: { 'User-Agent': userAgent, Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(20_000) }); }
  catch { throw new ApiError(502, 'SEC_UNAVAILABLE', 'SEC data is unavailable from this deployment. You can still use the sourced example or enter reviewed filing data.'); }
  if (!response.ok) { await response.body?.cancel(); throw new ApiError(response.status === 404 ? 404 : 502, 'SEC_FETCH_FAILED', response.status === 404 ? 'No company facts were found for this CIK.' : 'SEC declined the request. Retry later or review the filing directly.'); }
  const bytes = await readBoundedBytes(response, 15_000_000);
  let payload: unknown;
  try { payload = JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new ApiError(502, 'INVALID_SEC_JSON', 'SEC returned an unreadable data file.'); }
  return { ...normalizeCompanyFacts(payload, cik, asOf), provenance: { sourceUrl, fetchedAt: new Date().toISOString(), sha256: await sha256(bytes), source: 'SEC EDGAR companyfacts' } };
}
