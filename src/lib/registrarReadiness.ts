import {
  current,
  type RegistrarConfig
} from "./domainQuote";

type Row = Record<string, any>;

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   DOMAIN REGISTRATION READINESS
   ========================================== */

export function readiness(
  uid: string,
  job: string,
  r: Row,
  a: Row,
  p: Row,
  config: RegistrarConfig,
  online: boolean,
  claimed: boolean
) {
  const q = r.registration;

  const t = a.terms;

  /* ========================================
     CONFIRM CUSTOMER AND PAYMENT OWNERSHIP
     ======================================== */

  if (
    !uid ||

    !/^brief-[a-f0-9]{64}$/.test(job) ||

    r.job !== job ||

    r.owner !== uid ||

    a.owner !== uid ||

    p.uid !== uid ||

    !q ||

    !t?.registration ||

    t.engine !== "website" ||

    t.mode !== "live" ||

    p.mode !== "live" ||

    a.paymentStatus !== "verified" ||

    p.state !== "verified" ||

    !a.digest ||

    p.digest !== a.digest ||

    !r.reference ||

    a.paymentReference !== r.reference ||

    p.reference !== r.reference ||

    !Number.isSafeInteger(p.amount) ||

    p.amount <= 0 ||

    p.amount !== t.price ||

    !Number.isSafeInteger(q.price) ||

    q.price <= 0 ||

    q.price > p.amount ||

    [
      "host",
      "price",
      "renewal",
      "version"
    ].some(
      k =>
        q[k] !== t.registration[k]
    )
  ) {
    throw Error(
      "Unconfirmed registration"
    );
  }

  /* ========================================
     EXISTING REGISTRATION STATES
     ======================================== */

  if (r.status === "registered") {
    return "registered";
  }

  if (r.status === "submitting") {
    return "processing";
  }

  /* ========================================
     PROTECT AGAINST DUPLICATE CLAIMS
     ======================================== */

  if (
    r.status !== "awaiting_details" ||
    claimed
  ) {
    return "review";
  }

  /* ========================================
     CHECK PLATFORM AVAILABILITY
     ======================================== */

  if (
    !online ||
    config?.enabled !== true
  ) {
    return "paused";
  }

  /* ========================================
     RECONCILE CURRENT REGISTRAR PRICING
     ======================================== */

  try {
    current(
      config,
      q
    );
  } catch {
    return "review";
  }

  return "awaiting_details";
}
