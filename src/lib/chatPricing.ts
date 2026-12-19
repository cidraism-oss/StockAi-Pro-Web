export const defaults = {
  version: 0,
  enabled: false,
  markup: 10,
  provider: 100,
  customer: 110,
  tokens: 500
};

export type Pricing = typeof defaults;

export function validate(
  data: unknown
): Pricing {
  const {
    version,
    enabled,
    markup,
    provider,
    customer,
    tokens
  } = data as Pricing;

  const valid = (
    n: number,
    min: number,
    max: number
  ) =>
    Number.isSafeInteger(n) &&
    n >= min &&
    n <= max;

  if (
    !valid(
      version,
      0,
      Number.MAX_SAFE_INTEGER
    ) ||

    typeof enabled !== "boolean" ||

    !valid(markup, 0, 100) ||

    !valid(provider, 1, 100000) ||

    !valid(customer, 1, 200000) ||

    !valid(tokens, 64, 2048) ||

    ceiling(provider, markup) > customer
  ) {
    throw Error(
      "Invalid chat pricing"
    );
  }

  return {
    version,
    enabled,
    markup,
    provider,
    customer,
    tokens
  };
}

export function ceiling(
  cost: number,
  markup: number
) {
  return Math.ceil(
    cost * (100 + markup) / 100
  );
}
