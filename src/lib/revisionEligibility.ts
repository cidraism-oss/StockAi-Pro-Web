type Identity = {
  owner: string;

  project: string;

  job: string;

  key: string;
};

type Request = Identity & {
  state: string;

  paymentStatus: string;

  executionAuthorised: boolean;
};

// Server-side planning precheck.
// Keep full invoice and provider checks.

export function eligibleForRevisionPlanning(
  expected: Identity,

  request: Request | null
): boolean {
  if (
    !expected ||

    !request ||

    request.state !== "paid" ||

    request.paymentStatus !== "verified" ||

    request.executionAuthorised !== false
  ) {
    return false;
  }

  return (
    [
      "owner",
      "project",
      "job",
      "key"
    ] as const
  ).every(
    field => {
      const value =
        expected[field];

      return (
        typeof value === "string" &&

        value.trim().length > 0 &&

        request[field] === value
      );
    }
  );
}
