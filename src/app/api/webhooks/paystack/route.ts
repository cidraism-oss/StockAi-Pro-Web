import {
  settleRenewal
} from "@/lib/renewalSettlement";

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

export const runtime = "nodejs";

/* ==========================================
   STOCKAI-PRO PAYSTACK WEBHOOK
   ========================================== */

function reply(
  status: number
) {
  return new Response(
    null,

    {
      status,

      headers: {
        "Cache-Control":
          "no-store"
      }
    }
  );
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

      Buffer.from(
        hex,
        "hex"
      )
    )
  );
}

/* ==========================================
   WEBHOOK AUTHENTICATION
   ========================================== */

function authentic(
  headers: Headers,

  raw: Buffer,

  key: string
) {
  const secret =
    process.env.PAYSTACK_WEBHOOK_SECRET;

  /* Existing Paystack signature method. */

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

  /* Existing configured webhook secret mode. */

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

  for (
    const part of header.split(",")
  ) {
    const index =
      part.indexOf("=");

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

  if (
    !timestamp ||

    Math.abs(
      Math.floor(Date.now() / 1000) -
      Number(timestamp)
    ) > 300
  ) {
    return false;
  }

  const expected = createHmac(
    "sha512",
    secret
  )
    .update(timestamp + ".")
    .update(raw)
    .digest();

  return signatures.some(
    hex =>
      matches(
        expected,
        hex
      )
  );
}

/* ==========================================
   PROCESS AUTHENTICATED WEBHOOK
   ========================================== */

export async function POST(
  req: Request
) {
  try {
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

    const raw = await readBody(
      req,

      "application/json",

      512 * 1024
    );

    if (
      !authentic(
        req.headers,
        raw,
        key
      )
    ) {
      return reply(401);
    }

    let event;

    try {
      event = JSON.parse(
        raw.toString("utf8")
      );
    } catch {
      return reply(400);
    }

    /* Process successful payment events. */

    if (
      event?.event !== "charge.success"
    ) {
      return reply(200);
    }

    const data = event.data;

    const reference = data?.reference;

    if (
      typeof reference !== "string"
    ) {
      return reply(400);
    }

    /* ======================================
       MONTHLY WEBSITE RENEWAL PAYMENTS
       ====================================== */

    if (
      reference.startsWith(
        "stockai-renew-"
      )
    ) {
      if (
        mode !== "live" ||

        data.domain !== "live" ||

        data.status !== "success" ||

        data.currency !== "ZAR" ||

        !/^stockai-renew-[a-f0-9]{64}-[0-9]{4}-(0[1-9]|1[0-2])$/
          .test(reference)
      ) {
        return reply(400);
      }

      /*
         Independently retrieve payment details
         from Paystack before settlement.
      */

      await settleRenewal(
        database(),

        reference
      );

      return reply(200);
    }

    /* ======================================
       IGNORE UNRELATED PAYMENT REFERENCES
       ====================================== */

    if (
      !reference.startsWith(
        "stockai-web-"
      )
    ) {
      return reply(200);
    }

    /* ======================================
       ORIGINAL WEBSITE BUILD PAYMENTS
       ====================================== */

    const match =
      /^stockai-web-([a-f0-9]{64})-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/
        .exec(reference);

    if (
      !match ||

      data.status !== "success" ||

      data.domain !== mode ||

      data.currency !== "ZAR"
    ) {
      return reply(400);
    }

    const id =
      "brief-" + match[1];

    const db = database();

    const payment = (
      await db.doc(
        "coreWebsitePayments/" + id
      ).get()
    ).data();

    /* Validate the original payment record. */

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

    const result =
      await verifyWebsitePayment(
        db,

        id,

        payment.uid,

        reference
      );

    if (
      result.verified !== true ||
      result.mode !== mode
    ) {
      return reply(503);
    }

    return reply(200);
  } catch (error) {
    if (error instanceof Blocked) {
      return reply(
        error.status
      );
    }

    return reply(503);
  }
}
