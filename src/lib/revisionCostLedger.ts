import type {
  Route,
  AIResult
} from "./aiProviders";

export function revisionCharge(
  route: Route,

  usage: AIResult
) {
  const {
    provider,

    model,

    input,

    output
  } = route;

  const {
    incoming,

    outgoing
  } = usage;

  if (
    ![
      incoming,
      outgoing
    ].every(
      n =>
        Number.isSafeInteger(n) &&
        n >= 0
    ) ||

    ![
      input,
      output
    ].every(
      n =>
        Number.isSafeInteger(n) &&
        n > 0
    )
  ) {
    throw Error(
      "Invalid revision usage"
    );
  }

  const total =
    incoming * input +
    outgoing * output;

  if (
    !Number.isSafeInteger(total)
  ) {
    throw Error(
      "Invalid revision cost"
    );
  }

  return {
    provider,

    model,

    incoming,

    outgoing,

    currency: "ZAR",

    inputRate: input,

    outputRate: output,

    costCents:
      Math.ceil(
        total / 1_000_000
      )
  };
}
