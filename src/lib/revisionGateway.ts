/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   REVISION PAYMENT GATEWAY
   ========================================== */

export function checkoutLink(
  raw: unknown
) {
  if (typeof raw !== "string") {
    throw Error();
  }

  const u = new URL(raw);

  if (
    u.origin !==
      "https://checkout.paystack.com" ||

    u.username ||

    u.password ||

    u.pathname === "/"
  ) {
    throw Error();
  }

  return u.href;
}

/* ==========================================
   VALIDATE VERIFIED PAYMENT DETAILS
   ========================================== */

export function paidDate(
  p: any,

  reference: string,

  email: string,

  amount: number
) {
  if (
    !p ||

    p.status !== "success" ||

    p.domain !== "live" ||

    p.currency !== "ZAR" ||

    p.reference !== reference ||

    !email ||

    typeof p.customer?.email !== "string" ||

    p.customer.email
      .trim()
      .toLowerCase() !== email ||

    !Number.isSafeInteger(amount) ||

    amount < 1 ||

    amount !== p.amount ||

    typeof p.paid_at !== "string" ||

    !Number.isFinite(
      Date.parse(p.paid_at)
    )
  ) {
    throw Error(
      "Unconfirmed payment"
    );
  }

  return new Date(
    p.paid_at
  );
}

/* ==========================================
   PAYSTACK SERVER COMMUNICATION
   ========================================== */

export async function gateway(
  reference: string,

  body?: object
) {
  const key =
    process.env.PAYSTACK_SECRET_KEY;

  if (
    !key?.startsWith("sk_live_") ||

    !/^stockai-revision-[a-f0-9]{64}$/.test(
      reference
    )
  ) {
    throw Error();
  }

  const res = await fetch(
    "https://api.paystack.co/transaction/" +

    (
      body

        ? "initialize"

        : "verify/" + reference
    ),

    {
      method:
        body
          ? "POST"
          : "GET",

      redirect:
        "error",

      cache:
        "no-store",

      signal:
        AbortSignal.timeout(12000),

      headers: {
        Authorization:
          "Bearer " + key,

        "Content-Type":
          "application/json"
      },

      body:
        body
          ? JSON.stringify({
              ...body,

              reference
            })
          : undefined
    }
  );

  if (!res.ok) {
    throw Error();
  }

  const result =
    await res.json();

  if (
    result.status !== true ||

    result.data?.reference !== reference
  ) {
    throw Error();
  }

  return result.data;
}
