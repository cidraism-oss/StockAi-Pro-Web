"use client";

import type {
  ReactNode
} from "react";

import {
  usePathname
} from "next/navigation";

import {
  LanguageSelector
} from "../i18n/Language";

import NeuralField from "./NeuralField";

import Header from "./Header";

import Footer from "./Footer";

const privateLayouts = [
  "/admin",
  "/admin-portal",
  "/customer-portal",
  "/rep-portal",
  "/partner-dashboard",
  "/partner-portal",
  "/signin"
];

export default function LayoutShell({
  children
}: {
  children: ReactNode;
}) {
  const path = usePathname();

  const compact = privateLayouts.some(
    (root) =>
      path === root ||
      path.startsWith(root + "/")
  );

  return (
    <>
      {/* PERSISTENT NEURAL ENVIRONMENT */}

      <NeuralField />

      {/* APPLICATION CONTAINER */}

      <div
        className="
          flex
          min-h-screen
          min-h-[100dvh]
          flex-col
        "
      >
        {/* KEYBOARD ACCESSIBILITY */}

        <a
          href="#main-content"
          className="
            sr-only
            focus:not-sr-only
            focus:fixed
            focus:left-2
            focus:top-2
            focus:z-[70]
            focus:bg-slate-950
            focus:p-3
          "
        >
          Skip to content
        </a>

        {/* NAVIGATION */}

        {compact ? (
          <div
            className="
              flex
              justify-end
              p-3
            "
          >
            <LanguageSelector />
          </div>
        ) : (
          <Header />
        )}

        {/* WEBSITE PAGE CONTENT */}

        <main
          id="main-content"
          tabIndex={-1}
          className="
            min-w-0
            flex-1
          "
        >
          {children}
        </main>

        {/* PUBLIC WEBSITE FOOTER */}

        {!compact && <Footer />}
      </div>
    </>
  );
}
