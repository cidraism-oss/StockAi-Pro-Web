import {
  Blocked
} from "./uploadShield";

import {
  schema
} from "./databaseSchema";

/* ==========================================
   STOCKAI CORE
   PRODUCTION BUSINESS RECORD VALIDATION
   ========================================== */

const features = {
  catalogue: "shop",

  vehicles: "tracking",

  reservations: "booking"
} as const;

export type Collection =
  keyof typeof features;

/* ==========================================
   VERIFY APPROVED DATABASE COLLECTION
   ========================================== */

export function collectionName(
  value: unknown
): Collection {
  if (
    typeof value !== "string" ||

    !Object.hasOwn(
      features,
      value
    )
  ) {
    throw new Blocked(
      "Unsupported collection.",
      400
    );
  }

  return value as Collection;
}

/* ==========================================
   IDENTIFY REQUIRED MODULE PERMISSION
   ========================================== */

export function featureFor(
  name: Collection
) {
  if (
    schema[name].appendOnly
  ) {
    throw new Blocked(
      "Protected collection.",
      403
    );
  }

  return features[name];
}

/* ==========================================
   VALIDATE BUSINESS TEXT
   ========================================== */

function text(
  value: unknown,

  max: number
) {
  if (
    typeof value !== "string" ||

    !value.trim() ||

    value.length > max ||

    /[\u0000-\u001f\u007f]/.test(
      value
    )
  ) {
    throw new Blocked(
      "Invalid text."
    );
  }

  return value.trim();
}

/* ==========================================
   VALIDATE BUSINESS DATE AND TIME
   ========================================== */

function instant(
  value: unknown
) {
  if (
    typeof value !== "number" ||

    !Number.isSafeInteger(value) ||

    value < 0 ||

    value > 253402300799999
  ) {
    throw new Blocked(
      "Invalid date."
    );
  }

  return value;
}

/* ==========================================
   VALIDATE INDIVIDUAL BUSINESS RECORD
   ========================================== */

export function validateRecord(
  name: Collection,

  input: unknown
) {
  if (
    !input ||

    typeof input !== "object" ||

    Array.isArray(input)
  ) {
    throw new Blocked(
      "Record required."
    );
  }

  const v =
    input as Record<string, unknown>;

  /* RETRIEVE APPROVED DATABASE FIELDS */

  const fields = Object.keys(
    schema[name].fields
  ).filter(
    field =>
      field !== "createdAt"
  );

  /* PREVENT UNAUTHORISED FIELD CHANGES */

  if (
    Object.keys(v).length !==
      fields.length ||

    fields.some(
      field =>
        !Object.hasOwn(v, field)
    )
  ) {
    throw new Blocked(
      "Missing or unsupported fields."
    );
  }

  /* ========================================
     PRODUCT CATALOGUE VALIDATION
     ======================================== */

  if (
    name === "catalogue"
  ) {
    const sku = text(
      v.sku,
      64
    ).toUpperCase();

    const currency = text(
      v.currency,
      3
    ).toUpperCase();

    const priceMinor =
      v.priceMinor;

    /* VERIFY PRODUCT IDENTITY AND PRICE */

    if (
      !/^[A-Z0-9][A-Z0-9._-]*$/.test(
        sku
      ) ||

      !/^[A-Z]{3}$/.test(
        currency
      ) ||

      typeof priceMinor !== "number" ||

      !Number.isSafeInteger(
        priceMinor
      ) ||

      priceMinor < 0
    ) {
      throw new Blocked(
        "Invalid SKU, currency or price."
      );
    }

    return {
      sku,

      name:
        text(v.name, 160),

      currency,

      priceMinor
    };
  }

  /* ========================================
     VEHICLE REGISTRATION VALIDATION
     ======================================== */

  if (
    name === "vehicles"
  ) {
    const registration = text(
      v.registration,
      32
    )

      .toUpperCase()

      .replace(
        /[ -]/g,
        ""
      );

    if (
      !/^[A-Z0-9]{2,32}$/.test(
        registration
      )
    ) {
      throw new Blocked(
        "Invalid registration."
      );
    }

    return {
      registration
    };
  }

  /* ========================================
     BOOKING AND RESERVATION VALIDATION
     ======================================== */

  const startsAt = instant(
    v.startsAt
  );

  const endsAt = instant(
    v.endsAt
  );

  /* VERIFY BOOKING DURATION */

  if (
    startsAt >= endsAt
  ) {
    throw new Blocked(
      "End must follow start."
    );
  }

  return {
    resource:
      text(
        v.resource,
        100
      )

        .replace(
          /\s+/g,
          " "
        )

        .toLowerCase(),

    startsAt,

    endsAt
  };
}
