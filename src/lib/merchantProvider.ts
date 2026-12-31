import "server-only";

import {
  createCipheriv,
  createDecipheriv,
  randomBytes
} from "node:crypto";

import {
  Blocked
} from "./uploadShield";

import {
  database
} from "./store";

/* ==========================================
   STOCKAI-PRO
   MERCHANT PAYMENT PROVIDER
   ========================================== */

function master() {
  const hex =
    process.env.SHOP_KEY_ENCRYPTION_SECRET;

  if (
    !hex ||
    !/^[a-f0-9]{64}$/i.test(hex)
  ) {
    throw new Blocked(
      "Merchant key storage unavailable.",
      503
    );
  }

  return Buffer.from(
    hex,
    "hex"
  );
}

/* ==========================================
   ENCRYPT MERCHANT PAYMENT CREDENTIALS
   ========================================== */

export function protect(
  code: string,
  key: string
) {
  const iv = randomBytes(12);

  const cipher = createCipheriv(
    "aes-256-gcm",
    master(),
    iv
  );

  cipher.setAAD(
    Buffer.from(code)
  );

  const data = Buffer.concat([
    cipher.update(
      key,
      "utf8"
    ),

    cipher.final()
  ]);

  return {
    iv:
      iv.toString("hex"),

    tag:
      cipher
        .getAuthTag()
        .toString("hex"),

    data:
      data.toString("hex")
  };
}

/* ==========================================
   RETRIEVE MERCHANT PAYMENT CREDENTIALS
   ========================================== */

export function open(
  code: string,
  value: ReturnType<typeof protect>
) {
  const cipher = createDecipheriv(
    "aes-256-gcm",

    master(),

    Buffer.from(
      value.iv,
      "hex"
    )
  );

  cipher.setAAD(
    Buffer.from(code)
  );

  cipher.setAuthTag(
    Buffer.from(
      value.tag,
      "hex"
    )
  );

  return Buffer.concat([
    cipher.update(
      Buffer.from(
        value.data,
        "hex"
      )
    ),

    cipher.final()
  ]).toString("utf8");
}

/* ==========================================
   VERIFY MERCHANT KEY ELIGIBILITY
   ========================================== */

export function usable(
  key?: string
): key is string {
  return (
    typeof key === "string" &&

    /^sk_(live|test)_[A-Za-z0-9]+$/.test(key) &&

    key !== process.env.PAYSTACK_SECRET_KEY &&

    !(
      key.startsWith("sk_test_") &&
      process.env.VERCEL_ENV === "production"
    )
  );
}

/* ==========================================
   LOOK UP INDIVIDUAL MERCHANT CONNECTION
   ========================================== */

export async function lookup(
  code: string,
  tx?: FirebaseFirestore.Transaction
) {
  if (!/^[a-f0-9]{64}$/.test(code)) {
    throw new Blocked(
      "Invalid merchant."
    );
  }

  const ref = database().doc(
    "shopMerchantSecrets/" + code
  );

  const value = (
    tx
      ? await tx.get(ref)
      : await ref.get()
  ).get("encrypted");

  const key = value
    ? open(code, value)
    : process.env[
        "SHOP_PAYSTACK_" + code
      ];

  return usable(key)
    ? key
    : undefined;
}

/* ==========================================
   REQUIRE AVAILABLE MERCHANT PAYMENT ACCESS
   ========================================== */

export async function merchant(
  code: string
) {
  const key = await lookup(code);

  if (!key) {
    throw new Blocked(
      "Merchant payments are unavailable. Order requests remain open.",
      503
    );
  }

  return key;
}

/* ==========================================
   MERCHANT PAYMENT RETURN ADDRESS
   ========================================== */

export function callback(
  release: unknown
) {
  const origin =
    process.env.STOCKAI_PAYMENT_ORIGIN;

  if (
    typeof release !== "string" ||

    !/^[a-f0-9]{64}$/.test(release) ||

    !origin ||

    !/^https:\/\/[a-z0-9.-]+\/?$/i.test(
      origin
    )
  ) {
    return undefined;
  }

  return new URL(
    "/shop/" +
    release +
    "/return",

    origin
  ).href;
}
