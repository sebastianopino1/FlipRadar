import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "FLIPRADAR — Reselling Intelligence",
  description: "Personal gaming reselling scouting workspace"
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="it"><body>{children}</body></html>;
}
