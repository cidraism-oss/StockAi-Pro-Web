import type {
  Metadata
} from "next";

import type {
  ReactNode
} from "react";

import {
  LanguageProvider
} from "../i18n/Language";

import LayoutShell from "../components/LayoutShell";

import UniversalVoiceController from "../components/UniversalVoiceController";

import "./globals.css";

export const metadata: Metadata = {
  title: {
    default:
      "StockAI-Pro | Business software and StockAI CORE",

    template:
      "%s | StockAI-Pro"
  },

  description:
    "Explore ready-made business software and preview the Website, Apps, Software and Complete Business engines in development at StockAI-Pro."
};

export default function RootLayout({
  children
}: {
  children: ReactNode;
}) {
  return (
    <html lang="en-ZA">
      <body>
        <LanguageProvider>
          <LayoutShell>
            {children}
          </LayoutShell>

          <UniversalVoiceController />
        </LanguageProvider>
      </body>
    </html>
  );
}
