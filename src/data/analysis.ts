/** Authored educational fixture, not the result of a live agent or transcription run. */
export const syntheticAnalysisProvenance = {
  kind: "authored-demo-fixture",
  label: "Authored demo analysis · no live AI execution",
  transcriptId: "aster-fy2025-synthetic-call-v1",
  version: "1.0.0",
  numericalImpact: "none",
} as const;

export const syntheticAnalysis = {
  summary: "The fictional call describes growing demand and a plan to improve margins, with meaningful execution risks from longer procurement, fixed customer pricing and billing changes. Treat guidance as management's expectation. The cited observations do not change the numerical valuation; an analyst must explicitly revise any forecast assumption.",
  insights: [
    {
      id: "aster-insight-growth",
      category: "growth",
      direction: "positive",
      title: "Customer consolidation supports demand",
      interpretation: "Management describes platform consolidation as a source of customer interest. That supports a demand thesis, but it does not establish the number or value of future signed contracts.",
      evidence: [{ segmentId: "aster-seg-002", quote: "Our strongest demand came from customers consolidating several tools onto one platform." }],
      review: { status: "qualified", reason: "The quote supports management's stated observation, not an independently verified forecast of future sales." },
    },
    {
      id: "aster-insight-guidance",
      category: "guidance",
      direction: "neutral",
      title: "Growth guidance comes with conditions",
      interpretation: "Management's 16–20% next-year revenue growth range depends on renewals and enterprise spending. The model's initial 18% assumption is an explicit analyst choice; the transcript does not apply it automatically.",
      evidence: [{ segmentId: "aster-seg-005", quote: "We expect revenue growth of 16 to 20 percent in fiscal 2026. That range assumes stable renewal behavior and no material deterioration in enterprise budgets." }],
      review: { status: "supported", reason: "The exact evidence contains both the guidance range and its stated conditions. It establishes what was said, not that the outcome will occur." },
    },
    {
      id: "aster-insight-margin",
      category: "margin",
      direction: "positive",
      title: "Margin gains depend on utilization",
      interpretation: "The margin plan depends on operating efficiency while product investment continues. Higher hosting costs could offset the expected gains; test the margin assumption separately from the qualitative thesis.",
      evidence: [
        { segmentId: "aster-seg-009", quote: "Our margin plan relies on higher utilization and lower support effort per customer, not a reduction in product investment." },
        { segmentId: "aster-seg-009", quote: "A substantial increase in cloud hosting prices would pressure the plan because some customer contracts have fixed pricing." },
      ],
      review: { status: "qualified", reason: "Management identifies a mechanism and a countervailing risk. The call does not demonstrate that the planned efficiency gains will be achieved." },
    },
    {
      id: "aster-insight-procurement",
      category: "risk",
      direction: "negative",
      title: "Longer procurement delays conversion",
      interpretation: "Longer purchasing cycles could shift revenue timing even if customer interest stays healthy. Nonbinding opportunities should remain outside booked revenue and contracted backlog.",
      evidence: [
        { segmentId: "aster-seg-007", quote: "procurement cycles for large deployments extended from roughly 60 days to about 90 days." },
        { segmentId: "aster-seg-007", quote: "Our pipeline includes nonbinding opportunities, so it should not be counted as contracted revenue." },
      ],
      review: { status: "supported", reason: "The exact source identifies longer procurement and expressly distinguishes pipeline from contracted revenue." },
    },
    {
      id: "aster-insight-cash",
      category: "capital",
      direction: "negative",
      title: "Billing changes can weaken cash conversion",
      interpretation: "Moving from annual prepayment to quarterly billing may increase working-capital needs without changing recognized revenue. Review the working-capital assumption rather than treating earnings growth as equivalent cash growth.",
      evidence: [{ segmentId: "aster-seg-011", quote: "One large customer is moving from annual prepayment to quarterly billing, which could reduce operating cash flow even if recognized revenue is unchanged." }],
      review: { status: "supported", reason: "The source explicitly describes the billing change and its possible cash-flow effect. Its size is not quantified, so no numerical adjustment is inferred." },
    },
    {
      id: "aster-insight-concentration",
      category: "risk",
      direction: "negative",
      title: "Revenue has customer concentration",
      interpretation: "The stated top-five concentration merits renewal and credit-quality diligence. The call gives no basis for inventing a probability of customer loss or an automatic valuation discount.",
      evidence: [{ segmentId: "aster-seg-011", quote: "Our five largest customers represented 24 percent of annual revenue." }],
      review: { status: "supported", reason: "The concentration figure is present in the source; the financial materiality of any potential loss requires further analysis." },
    },
  ],
  questions: [
    "How much qualified pipeline is contractually committed, and what conversion rate supports the revenue outlook?",
    "How sensitive are margins to cloud hosting prices under fixed customer contracts?",
    "What cash-flow effect is expected from the move to quarterly billing?",
    "How much of the $410 million cash and investment balance is required for ordinary operations?",
    "What fully diluted share count and valuation-date debt balance should replace historical annual proxies?",
  ],
} as const;
