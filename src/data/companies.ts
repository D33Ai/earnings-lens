import type { Financials, ValuationAssumptions } from "../core/valuation.ts";
import { syntheticTranscript, type DemoTranscript } from "./transcript.ts";

export interface DataSource {
  id: string;
  title: string;
  url?: string;
  kind: "filing" | "synthetic" | "assumption";
  publishedAt: string;
  accessedAt: string;
  section: string;
  fields: string[];
}

export interface AnnualFinancialRecord {
  year: string;
  periodEnd: string;
  revenue: string;
  ebit: string;
  netIncome: string;
  depreciationAmortization: string;
  capitalExpenditures: string;
  operatingCashFlow: string;
  dilutedShares: string;
  incomeTaxExpense: string;
  pretaxIncome: string;
}

export interface CompanyDataset {
  id: string;
  ticker: string;
  name: string;
  sector: string;
  kind: "synthetic" | "historical";
  periodLabel: string;
  asOfDate: string;
  description: string;
  financials: Financials;
  assumptions: ValuationAssumptions;
  history: AnnualFinancialRecord[];
  sources: DataSource[];
  notices: string[];
  transcript?: DemoTranscript;
}

const nvdaReportUrl = "https://www.sec.gov/Archives/edgar/data/1045810/000104581025000023/nvda-20250126.htm";

export const aster: CompanyDataset = {
  id: "aster",
  ticker: "ASTER",
  name: "Aster Systems",
  sector: "Enterprise software",
  kind: "synthetic",
  periodLabel: "FY2025",
  asOfDate: "2026-02-12",
  description: "A fictional enterprise software business for a complete, reproducible research workflow.",
  financials: {
    company: "Aster Systems",
    ticker: "ASTER",
    currency: "USD",
    periodEnd: "2025-12-31",
    revenue: "1240",
    ebit: "285.2",
    netIncome: "213.9",
    depreciationAmortization: "49.6",
    capitalExpenditures: "74.4",
    operatingCashFlow: "270",
    cashAndInvestments: "410",
    totalDebt: "180",
    dilutedShares: "100",
    minorityInterest: "0",
    otherEquityClaims: "0",
    marketPrice: "34.50",
  },
  assumptions: {
    revenueGrowth: ["0.18", "0.16", "0.13", "0.10", "0.07"],
    operatingMargin: "0.25",
    taxRate: "0.25",
    daToRevenue: "0.04",
    capexToRevenue: "0.06",
    nwcToRevenue: "0.12",
    wacc: "0.10",
    terminalGrowth: "0.025",
    terminalRoic: "0.15",
    evEbitdaMultiple: "18",
    peMultiple: "24",
  },
  history: [
    { year: "FY2023", periodEnd: "2023-12-31", revenue: "880", ebit: "176", netIncome: "132", depreciationAmortization: "35.2", capitalExpenditures: "52.8", operatingCashFlow: "170", dilutedShares: "100", incomeTaxExpense: "44", pretaxIncome: "176" },
    { year: "FY2024", periodEnd: "2024-12-31", revenue: "1050", ebit: "231", netIncome: "173.25", depreciationAmortization: "42", capitalExpenditures: "63", operatingCashFlow: "211", dilutedShares: "100", incomeTaxExpense: "57.75", pretaxIncome: "231" },
    { year: "FY2025", periodEnd: "2025-12-31", revenue: "1240", ebit: "285.2", netIncome: "213.9", depreciationAmortization: "49.6", capitalExpenditures: "74.4", operatingCashFlow: "270", dilutedShares: "100", incomeTaxExpense: "71.3", pretaxIncome: "285.2" },
  ],
  sources: [
    { id: "aster-financials-v1", title: "Aster Systems fictional financial statements", kind: "synthetic", publishedAt: "2026-02-12", accessedAt: "2026-12-07", section: "Original educational fixture; figures and company are fictional", fields: ["revenue", "ebit", "netIncome", "depreciationAmortization", "capitalExpenditures", "operatingCashFlow", "cashAndInvestments", "totalDebt", "dilutedShares"] },
    { id: "aster-call-v1", title: "Aster Systems fictional earnings call", kind: "synthetic", publishedAt: "2026-02-12", accessedAt: "2026-12-07", section: "Twelve original speaker segments; illustrative times, no audio recording", fields: ["qualitativeEvidence"] },
    { id: "aster-assumptions-v1", title: "Illustrative analyst assumptions", kind: "assumption", publishedAt: "2026-12-07", accessedAt: "2026-12-07", section: "Editable five-year forecast, discount rate, terminal assumptions, reference price and multiples", fields: ["revenueGrowth", "operatingMargin", "taxRate", "daToRevenue", "capexToRevenue", "nwcToRevenue", "wacc", "terminalGrowth", "terminalRoic", "evEbitdaMultiple", "peMultiple", "marketPrice"] },
  ],
  notices: [
    "Fictional company, financial statements, speaker names and call; built for product demonstration.",
    "$34.50 is an illustrative reference price, not a market quote.",
    "Forecast assumptions and valuation multiples are editable analyst inputs, not market consensus or AI facts.",
    "Forecast margins step from the 23% historical margin to the explicit 25% assumption in year one.",
  ],
  transcript: syntheticTranscript,
};

export const nvidia: CompanyDataset = {
  id: "nvda",
  ticker: "NVDA",
  name: "NVIDIA",
  sector: "Semiconductors & accelerated computing",
  kind: "historical",
  periodLabel: "FY2025",
  asOfDate: "2025-02-26",
  description: "A historical, source-checked annual filing snapshot. Forecasts and the reference price are illustrative.",
  financials: {
    company: "NVIDIA Corporation",
    ticker: "NVDA",
    currency: "USD",
    periodEnd: "2025-01-26",
    revenue: "130497",
    ebit: "81453",
    netIncome: "72880",
    depreciationAmortization: "1864",
    capitalExpenditures: "3236",
    operatingCashFlow: "64089",
    cashAndInvestments: "43210",
    totalDebt: "8463",
    dilutedShares: "24804",
    minorityInterest: "0",
    otherEquityClaims: "0",
    marketPrice: "120",
  },
  assumptions: {
    revenueGrowth: ["0.30", "0.25", "0.20", "0.15", "0.10"],
    operatingMargin: "0.55",
    taxRate: "0.18",
    daToRevenue: "0.015",
    capexToRevenue: "0.03",
    nwcToRevenue: "0.145",
    wacc: "0.11",
    terminalGrowth: "0.03",
    terminalRoic: "0.20",
    evEbitdaMultiple: "30",
    peMultiple: "35",
  },
  history: [
    { year: "FY2023", periodEnd: "2023-01-29", revenue: "26974", ebit: "4224", netIncome: "4368", depreciationAmortization: "1544", capitalExpenditures: "1833", operatingCashFlow: "5641", dilutedShares: "25070", incomeTaxExpense: "-187", pretaxIncome: "4181" },
    { year: "FY2024", periodEnd: "2024-01-28", revenue: "60922", ebit: "32972", netIncome: "29760", depreciationAmortization: "1508", capitalExpenditures: "1069", operatingCashFlow: "28090", dilutedShares: "24940", incomeTaxExpense: "4058", pretaxIncome: "33818" },
    { year: "FY2025", periodEnd: "2025-01-26", revenue: "130497", ebit: "81453", netIncome: "72880", depreciationAmortization: "1864", capitalExpenditures: "3236", operatingCashFlow: "64089", dilutedShares: "24804", incomeTaxExpense: "11146", pretaxIncome: "84026" },
  ],
  sources: [
    { id: "nvda-10k-2025-income", title: "NVIDIA FY2025 Form 10-K · income statement", url: nvdaReportUrl, kind: "filing", publishedAt: "2025-02-26", accessedAt: "2026-12-07", section: "Consolidated Statements of Income, printed p. 52; FY2023–FY2025", fields: ["revenue", "ebit", "netIncome", "dilutedShares", "incomeTaxExpense", "pretaxIncome"] },
    { id: "nvda-10k-2025-balance", title: "NVIDIA FY2025 Form 10-K · balance sheet", url: nvdaReportUrl, kind: "filing", publishedAt: "2025-02-26", accessedAt: "2026-12-07", section: "Consolidated Balance Sheets, printed p. 54; cash + marketable securities; short-term + long-term debt", fields: ["cashAndInvestments", "totalDebt"] },
    { id: "nvda-10k-2025-cashflow", title: "NVIDIA FY2025 Form 10-K · cash flow statement", url: nvdaReportUrl, kind: "filing", publishedAt: "2025-02-26", accessedAt: "2026-12-07", section: "Consolidated Statements of Cash Flows, printed p. 56; FY2023–FY2025", fields: ["depreciationAmortization", "operatingCashFlow", "capitalExpenditures"] },
    { id: "nvda-10k-2025-index", title: "SEC filing index · accession 0001045810-25-000023", url: "https://www.sec.gov/Archives/edgar/data/1045810/000104581025000023/0001045810-25-000023-index.html", kind: "filing", publishedAt: "2025-02-26", accessedAt: "2026-12-07", section: "Filing date 2025-02-26; period of report 2025-01-26", fields: ["periodEnd", "asOfDate"] },
    { id: "nvda-assumptions-v1", title: "Illustrative analyst assumptions · not company guidance", kind: "assumption", publishedAt: "2026-12-07", accessedAt: "2026-12-07", section: "Editable forecast; $120 reference price is an example, not a sourced quote", fields: ["revenueGrowth", "operatingMargin", "taxRate", "daToRevenue", "capexToRevenue", "nwcToRevenue", "wacc", "terminalGrowth", "terminalRoic", "evEbitdaMultiple", "peMultiple", "marketPrice", "minorityInterest", "otherEquityClaims"] },
  ],
  notices: [
    "Historical annual financials for the year ended January 26, 2025; not the latest filing, TTM data or a present-day recommendation.",
    "$120 is an illustrative reference price, not a historical or live market quote.",
    "Cash includes $8,589m cash and equivalents plus $34,621m marketable securities. Other non-marketable investments are excluded.",
    "Debt uses reported carrying value of $8,463m as a simplified proxy. No separate operating lease capitalization is performed.",
    "The 24,804m annual diluted weighted-average share count is a historical proxy, not current fully diluted shares outstanding.",
    "Capital expenditures use cash purchases of property, equipment and intangible assets; acquisition spending is excluded.",
    "Forecast tax rate is an explicit 18% assumption, separate from reported FY2025 tax expense of $11,146m / pretax income of $84,026m.",
    "No NVIDIA earnings-call transcript or live model-generated NVIDIA commentary is bundled.",
  ],
};

export const companies: CompanyDataset[] = [aster, nvidia];
export const defaultCompany = aster;

export function getCompany(id: string): CompanyDataset | undefined {
  const normalized = id.trim().toLowerCase();
  return companies.find((company) => company.id === normalized || company.ticker.toLowerCase() === normalized);
}
