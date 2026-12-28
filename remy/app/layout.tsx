import type { Metadata, Viewport } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "Remy Mux — Fuel your running",
  applicationName: "Remy Mux",
  description: "Your private nutrition and marathon-training journal.",
  manifest: "/manifest.webmanifest",
  icons: { icon: { url: "/remy-logo.png", type: "image/png", sizes: "32x37" }, apple: "/remy-icon-192.png" },
  appleWebApp: { capable: true, title: "Remy Mux", statusBarStyle: "black-translucent" },
};
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  colorScheme: "dark",
  themeColor: "#090b0e",
};
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
