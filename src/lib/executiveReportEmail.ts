import "server-only";

import {
  getApp
} from "firebase-admin/app";

import {
  getAuth
} from "firebase-admin/auth";

import {
  createHash
} from "node:crypto";

import type {
  Report
} from "./executiveReports";

/* ==========================================
   STOCKAI-PRO EXECUTIVE REPORT EMAIL
   ========================================== */

const money = (v?: number) =>
  v === undefined
    ? "Unavailable"
    : "R" + (v / 100).toFixed(2);

/* ==========================================
   GENERATE MANAGEMENT REPORT CONTENT
   ========================================== */

export function render(
  r: Report
) {
  const subject =
    "StockAI-Pro | " +
    r.kind +
    " report | " +
    r.label +
    " SAST";

  const text = [
    subject,

    "",

    "Website sales",

    "Verified website payments · " +
      r.sales.count,

    "Gross receipts before refunds and fees · " +
      money(r.sales.cents),

    "Customer profiles created, all accounts · " +
      (r.customers ?? "Unavailable"),

    "",

    "Subscription snapshot at " +
      new Date(r.at).toISOString(),

    "Verified active live subscriptions · " +
      (
        r.subscriptions?.count ??
        "Unavailable"
      ),

    "Monthly recurring value · " +
      money(
        r.subscriptions?.cents
      ),

    "",

    "AI activity",

    "Live wallet credits consumed · " +
      money(
        r.wallet?.billed
      ),

    "Wallet provider cost recorded · " +
      money(
        r.wallet?.provider
      ),

    "Metered build cost estimate, all modes · " +
      money(
        r.build?.cents
      ),

    "",

    "Wallet usage and monthly recurring value are excluded from receipts.",

    "Unavailable indicates a failed check or reporting limit. Only dated records are counted."
  ].join("\n");

  return {
    subject,
    text
  };
}

/* ==========================================
   VERIFY SUPER ADMIN EMAIL DESTINATION
   ========================================== */

export async function envelope(
  report: Report
) {
  const uid =
    process.env.STOCKAI_OWNER_UID;

  const from =
    process.env.RESEND_FROM;

  if (
    !uid ||
    !from ||
    !process.env.RESEND_API_KEY
  ) {
    throw Error(
      "Email configuration"
    );
  }

  /* Retrieve the authoritative owner account. */

  const u = await getAuth(
    getApp("stockai-web")
  ).getUser(uid);

  if (
    u.disabled ||
    !u.emailVerified ||
    !u.email ||
    u.customClaims?.role !== "admin"
  ) {
    throw Error(
      "Owner unavailable"
    );
  }

  /* ========================================
     PREPARE THE EMAIL ENVELOPE
     ======================================== */

  const body = JSON.stringify({
    from,

    to: [
      u.email
    ],

    ...render(report)
  });

  return {
    body,

    hash: createHash("sha256")
      .update(body)
      .digest("hex")
  };
}

/* ==========================================
   DELIVER THROUGH EXISTING RESEND SERVICE
   ========================================== */

export async function deliver(
  id: string,
  body: string
) {
  const res = await fetch(
    "https://api.resend.com/emails",

    {
      method: "POST",

      redirect: "error",

      signal:
        AbortSignal.timeout(10000),

      headers: {
        "Content-Type":
          "application/json",

        Authorization:
          "Bearer " +
          process.env.RESEND_API_KEY,

        /*
           Stable delivery identifier for
           recovery of interrupted requests.
        */

        "Idempotency-Key":
          "stockai-executive-v1/" + id
      },

      body
    }
  );

  if (!res.ok) {
    throw Error(
      "Mail failed"
    );
  }

  const data = await res.json();

  if (
    typeof data.id !== "string" ||
    !data.id
  ) {
    throw Error(
      "Mail unconfirmed"
    );
  }

  return data.id as string;
}
