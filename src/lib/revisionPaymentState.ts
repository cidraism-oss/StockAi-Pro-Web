/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   REVISION PAYMENT STATE MANAGEMENT
   ========================================== */

export function returnKey(
  search: string
) {
  const q = new URLSearchParams(
    search
  );

  const refs = [
    ...q.getAll("reference"),

    ...q.getAll("trxref")
  ];

  const match =
    /^stockai-revision-([a-f0-9]{64})$/.exec(
      refs[0] ?? ""
    );

  return match &&
    refs.every(
      v => v === refs[0]
    )

    ? match[1]

    : "";
}

/* ==========================================
   CUSTOMER REVISION ACTION PERMISSIONS
   ========================================== */

export function controls(
  state: string
) {
  return {
    editable:
      [
        "empty",
        "editing",
        "quoted",
        "cancelled"
      ].includes(state),

    cancel:
      state === "requested",

    checkout:
      state === "requested" ||
      state === "checkout",

    verify:
      state === "checkout"
  };
}

/* ==========================================
   VALIDATE CUSTOMER PAYMENT REDIRECT
   ========================================== */

export function paymentLink(
  data: {
    reference: string;
    url: string;
  },

  key: string
) {
  if (
    !/^[a-f0-9]{64}$/.test(key) ||

    data.reference !==
      "stockai-revision-" + key
  ) {
    throw Error(
      "Check payment status."
    );
  }

  const u = new URL(
    data.url
  );

  if (
    u.origin !==
      "https://checkout.paystack.com" ||

    u.username ||

    u.password ||

    u.pathname === "/"
  ) {
    throw Error(
      "Invalid checkout address."
    );
  }

  return u.href;
}
