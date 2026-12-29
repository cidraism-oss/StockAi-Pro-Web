import {
  createHmac,
  timingSafeEqual
} from "node:crypto";

import {
  database
} from "@/lib/store";

import {
  Blocked,
  readBody
} from "@/lib/uploadShield";

import {
  verifyWebsitePayment
} from "@/lib/websitePayment";

/* ==========================================
   STOCKAI-PRO
   AUTOMATED PAYSTACK PAYMENT WEBHOOK
   ========================================== */

export const runtime = "nodejs";

/* ==========================================
   PRIVATE WEBHOOK RESPONSE
   ========================================== */

function reply(status: number) {
  return new Response(null, {
    status,

    headers: {
      "Cache-Control":
        "no-store"
    }
  });
}

/* ==========================================
   CONSTANT-TIME SIGNATURE COMPARISON
   ========================================== */

function matches(
  expected: Buffer,
  hex: string
) {
  return (
    /^[a-f0-9]{128}$/.test(hex) &&

    timingSafeEqual(
      expected,
      Buffer.from(hex, "hex")
    )
  );
}

/* ==========================================
   AUTHENTICATE PAYSTACK NOTIFICATION
   ========================================== */

function authentic(
  headers: Headers,
  raw: Buffer,
  key: string
) {
  const secret =
    process.env.PAYSTACK_WEBHOOK_SECRET;

  /* ========================================
     EXISTING PAYSTACK SIGNATURE SUPPORT

     Integrations without a configured
     webhook signing secret continue using
     the existing Paystack API secret.
     ======================================== */

  if (secret === undefined) {
    const signature =
      headers.get(
        "x-paystack-signature"
      ) ?? "";

    return matches(
      createHmac(
        "sha512",
        key
      )
        .update(raw)
        .digest(),

      signature
    );
  }

  /* ========================================
     TIMESTAMPED WEBHOOK SIGNATURE SUPPORT

     Once a webhook signing secret has been
     configured, the timestamped signature
     becomes mandatory.
     ======================================== */

  if (
    !secret.startsWith("whsec_") ||
    secret.length <= 6
  ) {
    throw new Blocked(
      "Webhook configuration unavailable.",
      503
    );
  }

  const header = headers.get(
    "paystack-signature"
  );

  if (!header) {
    return false;
  }

  let timestamp:
    string | undefined;

  const signatures: string[] = [];

  /* ========================================
     EXTRACT SIGNATURE COMPONENTS
     ======================================== */

  for (const part of header.split(",")) {
    const index = part.indexOf("=");

    if (index < 0) {
      continue;
    }

    const name = part
      .slice(0, index)
      .trim();

    const value = part
      .slice(index + 1)
      .trim();

    if (name === "t") {
      if (
        timestamp !== undefined ||
        !/^\d+$/.test(value)
      ) {
        return false;
      }

      timestamp = value;
    } else if (name === "v1") {
      const colon =
        value.indexOf(":");

      if (colon > 0) {
        signatures.push(
          value.slice(colon + 1)
        );
      }
    }
  }

  /* ========================================
     REJECT EXPIRED OR FUTURE NOTIFICATIONS

     Maximum permitted clock difference
     is five minutes.
     ======================================== */

  if (
    !timestamp ||
    Math.abs(
      Math.floor(Date.now() / 1000) -
      Number(timestamp)
    ) > 300
  ) {
    return false;
  }

  /* ========================================
     VERIFY THE ORIGINAL RAW REQUEST BODY
     ======================================== */

  const expected = createHmac(
    "sha512",
    secret
  )
    .update(timestamp + ".")
    .update(raw)
    .digest();

  return signatures.some(
    (hex) => matches(expected, hex)
  );
}

/* ==========================================
   RECEIVE AUTOMATED PAYSTACK NOTIFICATION
   ========================================== */

export async function POST(req: Request) {
  try {
    /* ======================================
       VERIFY PAYMENT PROVIDER CONFIGURATION
       ====================================== */

    const key =
      process.env.PAYSTACK_SECRET_KEY;

    if (
      !key ||
      !/^sk_(live|test)_.+/.test(key)
    ) {
      return reply(503);
    }

    const mode =
      key.startsWith("sk_live_")
        ? "live"
        : "test";

    /* ======================================
       READ ORIGINAL REQUEST BODY

       The raw request is authenticated
       before processing its JSON contents.
       ====================================== */

    const raw = await readBody(
      req,
      "application/json",
      512 * 1024
    );

    /* ======================================
       VERIFY PAYSTACK SIGNATURE
       ====================================== */

    if (
      !authentic(
        req.headers,
        raw,
        key
      )
    ) {
      return reply(401);
    }

    /* ======================================
       PARSE AUTHENTICATED NOTIFICATION
       ====================================== */

    let event;

    try {
      event = JSON.parse(
        raw.toString("utf8")
      );
    } catch {
      return reply(400);
    }

    /* ======================================
       PROCESS SUCCESSFUL CHARGES ONLY

       Other Paystack event categories are
       acknowledged without changing website
       payment records.
       ====================================== */

    if (
      event?.event !== "charge.success"
    ) {
      return reply(200);
    }

    const data = event.data;

    const reference =
      data?.reference;

    if (
      typeof reference !== "string"
    ) {
      return reply(400);
    }

    /* ======================================
       IDENTIFY WEBSITE ENGINE TRANSACTIONS

       Other StockAI-Pro payment references
       remain outside this payment workflow.
       ====================================== */

    if (
      !reference.startsWith(
        "stockai-web-"
      )
    ) {
      return reply(200);
    }

    /* ======================================
       VALIDATE TRANSACTION REFERENCE
       ====================================== */

    const match =
      /^stockai-web-([a-f0-9]{64})-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.exec(
        reference
      );

    if (
      !match ||
      data.status !== "success" ||
      data.domain !== mode ||
      data.currency !== "ZAR"
    ) {
      return reply(400);
    }

    /* ======================================
       IDENTIFY ORIGINAL WEBSITE AGREEMENT
       ====================================== */

    const id =
      "brief-" + match[1];

    const db = database();

    const payment = (
      await db.doc(
        "coreWebsitePayments/" + id
      ).get()
    ).data();

    /* ======================================
       VERIFY ORIGINAL FIREBASE PAYMENT

       Customer identity and commercial
       amounts are retrieved from the stored
       payment record.
       ====================================== */

    if (
      !payment ||
      payment.id !== id ||
      payment.reference !== reference ||
      payment.mode !== mode ||
      typeof payment.uid !== "string" ||
      !payment.uid ||
      !Number.isSafeInteger(data.amount) ||
      data.amount <= 0 ||
      data.amount !== payment.amount
    ) {
      return reply(409);
    }

    /* ======================================
       INDEPENDENT PAYMENT VERIFICATION

       Reuse the existing payment engine
       shared by manual verification and
       automated browser return.

       The payment engine independently
       contacts Paystack and confirms the
       original commercial agreement.

       Existing verified transactions are
       handled without duplicate processing.
       ====================================== */

    const result =
      await verifyWebsitePayment(
        db,
        id,
        payment.uid,
        reference
      );

    /* ======================================
       CONFIRM SUCCESSFUL VERIFICATION
       ====================================== */

    if (
      result.verified !== true ||
      result.mode !== mode
    ) {
      return reply(503);
    }

    /* ======================================
       ACKNOWLEDGE SUCCESSFUL NOTIFICATION
       ====================================== */

    return reply(200);
  } catch (error) {
    /* ======================================
       CONTROLLED VALIDATION FAILURE
       ====================================== */

    if (error instanceof Blocked) {
      return reply(error.status);
    }

    /* ======================================
       TEMPORARY SERVICE FAILURE

       A failed response allows Paystack
       to retry delivery.
       ====================================== */

    return reply(503);
  }
}
