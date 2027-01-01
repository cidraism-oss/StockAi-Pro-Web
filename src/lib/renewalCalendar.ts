/* ==========================================
   STOCKAI-PRO RENEWAL CALENDAR
   ========================================== */

const day = 86400000;

const offset = 7200000;

/* ==========================================
   VALIDATE AND GENERATE BILLING MONTH
   ========================================== */

export function cycle(
  start: number
) {
  if (
    !Number.isSafeInteger(start) ||
    start < 0
  ) {
    throw Error(
      "Invalid start"
    );
  }

  const d = new Date(
    start + offset
  );

  if (
    !Number.isFinite(d.getTime()) ||

    d.getUTCDate() !== 1 ||

    start % day !== day - offset
  ) {
    throw Error(
      "Expected month boundary"
    );
  }

  const end = Date.UTC(
    d.getUTCFullYear(),

    d.getUTCMonth() + 1,

    1
  ) - offset;

  return {
    month:
      d.toISOString().slice(0, 7),

    start,

    end,

    issue:
      start - 7 * day
  };
}

/* ==========================================
   FIRST SUBSCRIPTION BILLING PERIOD
   ========================================== */

export function firstCycle(
  at: number
) {
  if (
    !Number.isSafeInteger(at) ||
    at <= 0
  ) {
    throw Error(
      "Invalid activation"
    );
  }

  /*
     Provide at least seven days between
     enrolment and the first deadline.
  */

  const d = new Date(
    at + offset + 7 * day - 1
  );

  return cycle(
    Date.UTC(
      d.getUTCFullYear(),

      d.getUTCMonth() + 1,

      1
    ) - offset
  );
}

/* ==========================================
   MONTHLY RENEWAL STATUS
   ========================================== */

export function renewalState(
  start: number,

  now: number
) {
  const c = cycle(start);

  /*
     An invoice outstanding beyond its
     original service month needs review.
  */

  if (now >= c.end) {
    return "review";
  }

  /*
     The deadline is the first instant
     of the new service month.
  */

  if (now >= start) {
    return "overdue";
  }

  /*
     Seven-day advance notification.
  */

  return now >= c.issue
    ? "due"
    : "current";
}

/* ==========================================
   DOMAIN RENEWAL REMINDERS
   ========================================== */

export function domainReminder(
  expiry: unknown,

  now: number
) {
  if (
    typeof expiry !== "number" ||

    !Number.isSafeInteger(expiry) ||

    expiry <= 0
  ) {
    return "check-expiry";
  }

  if (now >= expiry) {
    return "expired";
  }

  if (
    expiry - now <= 7 * day
  ) {
    return "7-days";
  }

  if (
    expiry - now <= 30 * day
  ) {
    return "30-days";
  }

  return "current";
}
