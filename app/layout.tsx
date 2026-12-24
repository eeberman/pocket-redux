import "@fontsource-variable/literata/index.css";
import "@fontsource-variable/literata/wght-italic.css";
import "@fontsource-variable/hanken-grotesk/index.css";
import "./globals.css";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "Pocket Redux", description: "A quiet room to read in.",
  appleWebApp: { capable: true, title: "Redux", statusBarStyle: "black" } };
export const viewport: Viewport = { themeColor: "#0c0f0e", width: "device-width", initialScale: 1 };
export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
