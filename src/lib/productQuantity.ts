export type Limits = {
  minimum: number;
  maximum: number;
  increment: number;
};

export function limits(
  value: unknown = {}
): Limits {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    throw Error("Invalid limits");
  }

  const row = value as Partial<Limits>;

  const {
    minimum = 1,
    maximum = 9999,
    increment = 1
  } = row;

  if (
    Object.keys(row).some(
      k =>
        ![
          "minimum",
          "maximum",
          "increment"
        ].includes(k)
    ) ||

    [
      minimum,
      maximum,
      increment
    ].some(
      n =>
        !Number.isSafeInteger(n) ||
        n < 1 ||
        n > 9999
    ) ||

    minimum > maximum
  ) {
    throw Error("Invalid order limits");
  }

  return {
    minimum,
    maximum,
    increment
  };
}

export function quantity(
  input: unknown,
  rules?: unknown
) {
  const {
    minimum,
    maximum,
    increment
  } = limits(rules);

  if (
    typeof input !== "number" ||
    !Number.isSafeInteger(input) ||
    input < minimum ||
    input > maximum ||
    (input - minimum) % increment !== 0
  ) {
    throw Error(
      "Check minimum, maximum and order increment"
    );
  }

  return input;
}

export type Line = {
  id: string;
  quantity: number;
};

export function cart(
  lines: readonly Line[]
) {
  if (
    !Array.isArray(lines) ||
    !lines.length ||
    lines.length > 25
  ) {
    throw Error("Invalid cart");
  }

  const seen = new Set<string>();

  return Array.from(
    lines,
    (line: Line) => {
      const id = line?.id;

      if (
        typeof id !== "string" ||
        !/^[a-zA-Z0-9_-]{1,128}$/.test(id) ||
        /^__.*__$/.test(id) ||
        seen.has(id)
      ) {
        throw Error(
          "Invalid or duplicate product"
        );
      }

      seen.add(id);

      return {
        id,
        quantity: quantity(line.quantity)
      };
    }
  ).sort(
    (a, b) =>
      a.id < b.id
        ? -1
        : a.id > b.id
          ? 1
          : 0
  );
}
