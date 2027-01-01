import {
  limits,
  quantity
} from "./productQuantity";

export type Stock = {
  onHand: number;
  reserved: number;
  lowAt: number;
  backorders: boolean;
  showCount: boolean;
};

export function stock(
  input: unknown
): Stock {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  ) {
    throw Error("Missing stock");
  }

  const {
    onHand,
    reserved,
    lowAt,
    backorders,
    showCount
  } = input as Stock;

  if (
    ![
      onHand,
      reserved,
      lowAt,
      onHand - reserved
    ].every(Number.isSafeInteger) ||

    reserved < 0 ||

    lowAt < 0 ||

    typeof backorders !== "boolean" ||

    typeof showCount !== "boolean"
  ) {
    throw Error("Invalid inventory");
  }

  return {
    onHand,
    reserved,
    lowAt,
    backorders,
    showCount
  };
}

export function movement(
  input: unknown,
  count: number,
  action: "hold" | "release" | "sell"
) {
  const s = stock(input);

  quantity(count);

  if (action === "hold") {
    if (
      !s.backorders &&
      s.onHand - s.reserved < count
    ) {
      throw Error("Insufficient stock");
    }

    s.reserved += count;
  } else if (
    action === "release" ||
    action === "sell"
  ) {
    if (s.reserved < count) {
      throw Error("Reservation mismatch");
    }

    s.reserved -= count;

    if (action === "sell") {
      s.onHand -= count;
    }
  } else {
    throw Error("Unknown stock action");
  }

  return stock(s);
}

export function lowStock(
  input: unknown
) {
  const s = stock(input);

  return (
    s.onHand - s.reserved <= s.lowAt
  );
}

export function availability(
  input: unknown,
  rules?: unknown
) {
  const {
    minimum,
    maximum,
    increment
  } = limits(rules);

  const s =
    input === undefined
      ? null
      : stock(input);

  const available = s
    ? Math.max(
        0,
        s.onHand - s.reserved
      )
    : maximum;

  const cap =
    s && !s.backorders
      ? Math.min(maximum, available)
      : maximum;

  const maxOrder =
    cap < minimum
      ? 0
      : minimum +
        Math.floor(
          (cap - minimum) / increment
        ) * increment;

  return {
    minimum,

    maximum,

    increment,

    maxOrder,

    backorders:
      s?.backorders ?? false,

    ...(s?.showCount
      ? { available }
      : {})
  };
}
