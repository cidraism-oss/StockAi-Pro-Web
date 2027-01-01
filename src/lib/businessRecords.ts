import {
  Blocked,
  fingerprint
} from "./uploadShield";

import {
  schema
} from "./databaseSchema";

import {
  limits
} from "./productQuantity";

import {
  stock,
  lowStock
} from "./productInventory";

const features = {
  catalogue: "shop",
  vehicles: "tracking",
  reservations: "booking"
} as const;

export type Collection =
  keyof typeof features;

export function collectionName(
  value: unknown
): Collection {
  if (
    typeof value !== "string" ||
    !Object.hasOwn(features, value)
  ) {
    throw new Blocked(
      "Unsupported collection.",
      400
    );
  }

  return value as Collection;
}

export function featureFor(
  name: Collection
) {
  if (schema[name].appendOnly) {
    throw new Blocked(
      "Protected collection.",
      403
    );
  }

  return features[name];
}

function text(
  value: unknown,
  max: number
) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > max ||
    /[\u0000-\u001f\u007f]/.test(value)
  ) {
    throw new Blocked("Invalid text.");
  }

  return value.trim();
}

function instant(value: unknown) {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 0 ||
    value > 253402300799999
  ) {
    throw new Blocked("Invalid date.");
  }

  return value;
}

export function validateRecord(
  name: Collection,
  input: unknown
) {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  ) {
    throw new Blocked("Record required.");
  }

  const v =
    input as Record<string, unknown>;

  const fields = Object.keys(
    schema[name].fields
  ).filter(
    k => k !== "createdAt"
  );

  if (
    Object.keys(v).length !== fields.length ||
    fields.some(
      k => !Object.hasOwn(v, k)
    )
  ) {
    throw new Blocked(
      "Missing or unsupported fields."
    );
  }

  if (name === "catalogue") {
    const sku = text(
      v.sku,
      64
    ).toUpperCase();

    const currency = text(
      v.currency,
      3
    ).toUpperCase();

    const priceMinor = v.priceMinor;

    if (
      !/^[A-Z0-9][A-Z0-9._-]*$/.test(sku) ||
      !/^[A-Z]{3}$/.test(currency) ||
      typeof priceMinor !== "number" ||
      !Number.isSafeInteger(priceMinor) ||
      priceMinor < 0
    ) {
      throw new Blocked(
        "Invalid SKU, currency or price."
      );
    }

    return {
      sku,
      name: text(v.name, 160),
      currency,
      priceMinor
    };
  }

  if (name === "vehicles") {
    const registration = text(
      v.registration,
      32
    )
      .toUpperCase()
      .replace(/[ -]/g, "");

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

  const startsAt = instant(v.startsAt);

  const endsAt = instant(v.endsAt);

  if (startsAt >= endsAt) {
    throw new Blocked(
      "End must follow start."
    );
  }

  return {
    resource: text(
      v.resource,
      100
    )
      .replace(/\s+/g, " ")
      .toLowerCase(),

    startsAt,

    endsAt
  };
}

export function inventoryView(
  rules: unknown,
  input: unknown
) {
  try {
    const value = {
      limits: limits(rules),

      stock:
        input === undefined
          ? null
          : stock(input)
    };

    return {
      ...value,

      lowStock:
        value.stock
          ? lowStock(value.stock)
          : false,

      revision:
        fingerprint(
          JSON.stringify(value)
        )
    };
  } catch {
    throw new Blocked(
      "Invalid inventory settings.",
      409
    );
  }
}

export function editInventory(
  current: ReturnType<typeof inventoryView>,
  input: unknown
) {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  ) {
    throw new Blocked(
      "Inventory required."
    );
  }

  const v =
    input as Record<string, unknown>;

  if (
    v.revision !== current.revision
  ) {
    throw new Blocked(
      "Stock changed. Refresh first.",
      409
    );
  }

  if (
    Object.keys(v).length !== 3 ||
    !v.limits ||
    Object.keys(v.limits).length !== 3 ||
    !Object.hasOwn(v, "stock")
  ) {
    throw new Blocked(
      "Check inventory fields."
    );
  }

  const previous = current.stock;

  if (v.stock === null) {
    if (
      previous &&
      (
        previous.reserved !== 0 ||
        previous.onHand < 0
      )
    ) {
      throw new Blocked(
        "Resolve reservations and backorders first.",
        409
      );
    }

    return inventoryView(
      v.limits,
      undefined
    );
  }

  const s =
    v.stock as Record<string, unknown>;

  if (
    !s ||
    typeof s !== "object" ||
    Array.isArray(s) ||
    Object.keys(s).length !== 4 ||
    ![
      "onHand",
      "lowAt",
      "showCount",
      "backorders"
    ].every(
      k => Object.hasOwn(s, k)
    )
  ) {
    throw new Blocked(
      "Check stock fields."
    );
  }

  const next = inventoryView(
    v.limits,
    {
      ...s,

      reserved:
        previous?.reserved ?? 0
    }
  );

  const n = next.stock!;

  if (
    n.onHand <
      Math.min(
        previous?.onHand ?? 0,
        0
      ) ||

    (
      !n.backorders &&
      n.onHand < n.reserved
    )
  ) {
    throw new Blocked(
      "Insufficient units for outstanding orders.",
      409
    );
  }

  return next;
}
