import "server-only";

import type {
  Firestore,
  Transaction
} from "firebase-admin/firestore";

import {
  Blocked,
  fingerprint
} from "./uploadShield";

export async function reserveMail(
  db: Firestore,
  tx: Transaction,
  email: string,
  ip: string,
  now: number
) {
  const allowance = Number(
    process.env.VERIFICATION_EMAIL_DAILY_LIMIT
  );

  if (
    !Number.isSafeInteger(allowance) ||
    allowance < 1 ||
    !process.env.RESEND_API_KEY ||
    !process.env.RESEND_FROM
  ) {
    throw new Blocked(
      "Email verification is unavailable.",
      503
    );
  }

  const counters = db.collection(
    "coreVerificationLimits"
  );

  const day = Math.floor(
    now / 86400000
  );

  const refs = [
    "day/" + day,

    "address/" + email.toLowerCase(),

    "ip/" + ip
  ].map(
    k => counters.doc(fingerprint(k))
  );

  const docs = await tx.getAll(...refs);

  const caps = [
    allowance,
    5,
    15
  ];

  const updates = docs.map(
    (d, i) => {
      const last =
        d.get("last") ?? 0;

      const reset =
        d.get("reset") ?? 0;

      const count =
        now >= reset
          ? 0
          : d.get("count");

      if (
        !Number.isSafeInteger(count) ||

        count < 0 ||

        count >= caps[i] ||

        (
          i === 1 &&
          now - last < 60000
        )
      ) {
        throw new Blocked(
          "Verification limit reached. Please try later.",
          429
        );
      }

      return {
        count: count + 1,

        last: now,

        reset:
          reset > now
            ? reset
            : now +
              (
                i
                  ? 3600000
                  : 86400000
              ),

        deleteAt:
          new Date(
            now + 172800000
          )
      };
    }
  );

  updates.forEach(
    (value, i) =>
      tx.set(refs[i], value)
  );
}

export async function deliverCode(
  email: string,
  code: string,
  key: string
) {
  const response = await fetch(
    "https://api.resend.com/emails",

    {
      method: "POST",

      signal:
        AbortSignal.timeout(8000),

      headers: {
        Authorization:
          "Bearer " +
          process.env.RESEND_API_KEY,

        "Content-Type":
          "application/json",

        "Idempotency-Key":
          "verification/" + key
      },

      body: JSON.stringify({
        from:
          process.env.RESEND_FROM,

        to: [email],

        subject:
          "StockAI-Pro checkout verification",

        text:
          "Your checkout code is " +
          code +
          ". It expires in 10 minutes. " +
          "Do not share it. " +
          "If you did not request it, ignore this email."
      })
    }
  );

  if (
    !response.ok ||
    !(await response.json()).id
  ) {
    throw Error(
      "Delivery not confirmed"
    );
  }
}
