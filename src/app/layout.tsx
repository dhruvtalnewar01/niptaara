import type { Metadata } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import { LanguageProvider } from "@/components/layout/LanguageContext";
import { LiquidGlassTracker } from "@/components/ui/LiquidGlassTracker";
import "./globals.css";

export const metadata: Metadata = {
  title: "Niptaara | Admin Tasks Cleared In Minutes",
  description:
    "Upload Indian bills, notices, or claims and speak in your language to verify facts, check rules, and generate ready-to-send escalations.",
  icons: {
    icon: [
      { url: "/favicon.ico" },
      { url: "/assets/logo.webp", type: "image/webp" },
    ],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" data-theme="niptaara-light">
      <head>
        <link
          rel="stylesheet"
          href="https://db.onlinewebfonts.com/c/8cb707a9b8a73f8a7403336b861c3074?family=BubbledotICG-FinePos"
        />
        <link
          rel="stylesheet"
          href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.2/css/all.min.css"
          integrity="sha512-SnH5WK+bZxgPHs44uWIX+LLJAJ9/2PkPKZ5QiAj6Ta86w+fsb2TkcmfRyVX3pBnMFcV7oQPJkl9QevSCWr3W6A=="
          crossOrigin="anonymous"
          referrerPolicy="no-referrer"
        />
      </head>
      <body className="font-sans antialiased">
        <LanguageProvider>
          <LiquidGlassTracker />
          {children}
        </LanguageProvider>
      </body>
    </html>
  );
}
