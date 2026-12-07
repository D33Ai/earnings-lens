/**
 * Original fictional earnings call. No NVIDIA transcript is reproduced or implied.
 * All people, company figures, times and statements below are synthetic test data.
 */
export interface TranscriptSegment {
  id: string;
  speaker: string;
  role?: "operator" | "management" | "analyst";
  startSeconds?: number;
  endSeconds?: number;
  text: string;
}

export interface DemoTranscript {
  id: string;
  companyId: string;
  title: string;
  kind: "synthetic";
  language: "en";
  publishedAt: string;
  sourceLabel: string;
  notes: string[];
  segments: TranscriptSegment[];
}

export const syntheticTranscript: DemoTranscript = {
  id: "aster-fy2025-synthetic-call-v1",
  companyId: "aster",
  title: "Aster Systems · FY2025 earnings call",
  kind: "synthetic",
  language: "en",
  publishedAt: "2026-02-12",
  sourceLabel: "Original fictional demo transcript · not a real issuer or recording",
  notes: [
    "ASTER is a fictional company and ticker. Names, figures and statements are synthetic.",
    "Segment timestamps illustrate navigation; no underlying recording or live transcription is claimed.",
    "Management guidance is evidence for analyst review, not an instruction to change the model.",
  ],
  segments: [
    {
      id: "aster-seg-001",
      speaker: "Jordan Lee · Operator",
      role: "operator",
      startSeconds: 0,
      endSeconds: 27,
      text: "Welcome to the fictional Aster Systems fiscal 2025 earnings call. This is an educational demonstration, not a recording of a public company. Our discussion includes forward-looking statements and assumptions that may not be realized. Maya Chen, our chief executive, and Alex Rivera, our chief financial officer, will review the year before taking questions.",
    },
    {
      id: "aster-seg-002",
      speaker: "Maya Chen · CEO",
      role: "management",
      startSeconds: 28,
      endSeconds: 66,
      text: "Fiscal 2025 revenue was $1.24 billion, compared with $1.05 billion a year earlier. Enterprise customers expanded their use of our infrastructure monitoring and workflow products. Our strongest demand came from customers consolidating several tools onto one platform. That pattern supports our long-term opportunity, although it does not guarantee that every pilot converts into a paid deployment.",
    },
    {
      id: "aster-seg-003",
      speaker: "Alex Rivera · CFO",
      role: "management",
      startSeconds: 67,
      endSeconds: 110,
      text: "Operating income was $285.2 million, representing a 23 percent operating margin. Net income was $213.9 million. Depreciation and amortization totaled $49.6 million, and cash purchases of property, equipment and intangible assets were $74.4 million. These are annual figures in U.S. dollars. We will reconcile the financial statements separately from any qualitative commentary.",
    },
    {
      id: "aster-seg-004",
      speaker: "Alex Rivera · CFO",
      role: "management",
      startSeconds: 111,
      endSeconds: 151,
      text: "Operating cash flow was $270 million. We ended the year with $410 million of cash and marketable investments and $180 million of debt. Annual diluted weighted-average shares were 100 million. Operating cash flow less capital expenditures is a useful cash-generation check, but it is not automatically the same measure as unlevered free cash flow used in a discounted cash-flow model.",
    },
    {
      id: "aster-seg-005",
      speaker: "Maya Chen · CEO",
      role: "management",
      startSeconds: 152,
      endSeconds: 190,
      text: "We expect revenue growth of 16 to 20 percent in fiscal 2026. That range assumes stable renewal behavior and no material deterioration in enterprise budgets. We are aiming for a 24 to 26 percent operating margin as support automation improves and infrastructure utilization rises. These targets remain management expectations, and they should not be treated as booked revenue or assured profitability.",
    },
    {
      id: "aster-seg-006",
      speaker: "Sam Patel · Analyst",
      role: "analyst",
      startSeconds: 191,
      endSeconds: 215,
      text: "Can you separate the improvement in customer interest from actual signed commitments? Some software businesses describe a strong pipeline even when procurement takes longer. Are your largest customers moving faster, and how much of the outlook depends on contracts that have not yet been signed?",
    },
    {
      id: "aster-seg-007",
      speaker: "Maya Chen · CEO",
      role: "management",
      startSeconds: 216,
      endSeconds: 260,
      text: "The number of active evaluations increased, but procurement cycles for large deployments extended from roughly 60 days to about 90 days. Several customers are asking for additional security reviews before signing. Our pipeline includes nonbinding opportunities, so it should not be counted as contracted revenue. We have incorporated some conversion delays into the guidance range, but further delays remain a risk.",
    },
    {
      id: "aster-seg-008",
      speaker: "Taylor Brooks · Analyst",
      role: "analyst",
      startSeconds: 261,
      endSeconds: 282,
      text: "How durable is the margin improvement if infrastructure costs rise? Also, are you reducing investment to achieve those margins, or do you expect to keep spending on product development and customer capacity?",
    },
    {
      id: "aster-seg-009",
      speaker: "Alex Rivera · CFO",
      role: "management",
      startSeconds: 283,
      endSeconds: 326,
      text: "Our margin plan relies on higher utilization and lower support effort per customer, not a reduction in product investment. We expect capital expenditures to remain near 6 percent of revenue next year. A substantial increase in cloud hosting prices would pressure the plan because some customer contracts have fixed pricing. We are negotiating capacity commitments, but we cannot eliminate that exposure.",
    },
    {
      id: "aster-seg-010",
      speaker: "Sam Patel · Analyst",
      role: "analyst",
      startSeconds: 327,
      endSeconds: 347,
      text: "What should investors watch for in customer concentration and working capital? Does the cash balance mean all future growth can be funded without additional financing?",
    },
    {
      id: "aster-seg-011",
      speaker: "Alex Rivera · CFO",
      role: "management",
      startSeconds: 348,
      endSeconds: 392,
      text: "Our five largest customers represented 24 percent of annual revenue. One large customer is moving from annual prepayment to quarterly billing, which could reduce operating cash flow even if recognized revenue is unchanged. We expect to fund the current operating plan internally, but acquisitions, capacity commitments or weaker collections could change that assessment. The cash balance is a snapshot, not a promise of future liquidity.",
    },
    {
      id: "aster-seg-012",
      speaker: "Maya Chen · CEO",
      role: "management",
      startSeconds: 393,
      endSeconds: 426,
      text: "Our priorities are to convert qualified evaluations into paid deployments, improve infrastructure utilization and maintain product investment. We are encouraged by customer engagement while remaining attentive to slower procurement and billing changes. Analysts should make their own explicit assumptions about growth, margins, working capital and the required return. Thank you for joining this demonstration.",
    },
  ],
};

export const syntheticTranscriptText = [
  "SYNTHETIC EDUCATIONAL DEMO — ASTER IS NOT A REAL ISSUER",
  "No audio recording is associated with the illustrative timestamps.",
  "",
  ...syntheticTranscript.segments.map((segment) => `${segment.speaker}: ${segment.text}`),
].join("\n\n");
