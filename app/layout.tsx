import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "Earnings Lens | D33 AI Research",
  description: "From earnings-call evidence to a reproducible equity valuation. A research workspace by Kellar A. Moore.",
  icons: { icon: "/favicon.svg", shortcut: "/favicon.svg" },
};
export default function RootLayout({children}: Readonly<{children: React.ReactNode}>) {
  return <html lang="en"><body>{children}</body></html>;
}
