const rules = {
  email: {
    request:
      /^(?:please )?(?:email (?:me|us) (?:about|when there are) new (?:website )?(?:enquiries|inquiries)|(?:owner )?email (?:alerts|notifications) for (?:new )?(?:website )?(?:enquiries|inquiries))$/i,

    related:
      /\be-?mails?\b|resend|smtp|newsletter|mailing list|auto.?reply|mailchimp|sendgrid|mailgun/i,

    description:
      "Grouped enquiry alerts to the verified site owner"
  },

  payments: {
    request:
      /^(?:online (?:shop|store) with )?(?:optional )?paystack (?:payment links (?:after|following) (?:merchant|seller) (?:approval|confirmation)(?: and account setup)?|direct checkout(?: after account setup)?)$/i,

    related:
      /paystack|payments?|checkout|stripe|paypal|card processing|refund|subscriptions?|recurring charges|split payouts?|chargebacks?|instalments?|installments?/i,

    description:
      "Merchant Paystack checkout with seller-approved links or optional direct checkout after activation"
  }
};

type Service = keyof typeof rules;

function matches(
  id: Service,
  values: unknown[]
) {
  let found = false;

  for (const value of values) {
    if (typeof value !== "string") {
      return false;
    }

    for (
      const line of value
        .normalize("NFKC")
        .split(/[;\n]+/)
    ) {
      const text = line
        .trim()
        .replace(/\s+/g, " ")
        .replace(/[.!]$/, "");

      if (rules[id].request.test(text)) {
        found = true;
      } else if (rules[id].related.test(text)) {
        return false;
      }
    }
  }

  return found;
}

export function supports(
  id: string,
  input: any
): id is Service {
  if (
    (id !== "email" && id !== "payments") ||
    !input ||
    !Array.isArray(input.accepted) ||
    !Array.isArray(input.followups)
  ) {
    return false;
  }

  return matches(id, [
    input.product,
    input.workflow,
    input.industry,
    input.services,
    input.acceptance,
    ...input.accepted,
    ...input.followups.map(
      (f: any) => f?.answer
    )
  ]);
}

export function approvedBrief(
  id: Service,
  brief: any
) {
  return (
    brief?.status === "Customer confirmed" &&
    brief.answers?.engine === "website" &&
    Array.isArray(brief.source?.options) &&
    Array.isArray(brief.source?.followups) &&
    Array.isArray(brief.choices) &&

    brief.choices.length ===
      brief.source.options.length &&

    (
      !("pending" in brief) ||
      (
        Array.isArray(brief.pending) &&
        brief.pending.length === 0
      )
    ) &&

    matches(id, [
      ...Object.values(brief.answers),

      ...brief.source.options
        .filter(
          (_: unknown, i: number) =>
            brief.choices[i] === "include"
        )
        .map((o: any) => o?.text),

      ...brief.source.followups.map(
        (f: any) => f?.answer
      )
    ])
  );
}

export function platformTemplate(
  path: string,
  input: unknown
) {
  for (const id of ["email", "payments"] as const) {
    const service =
      "src/server/features/" + id + ".ts";

    const api =
      "src/app/api/features/" + id + "/route.ts";

    if (
      (path !== service && path !== api) ||
      !supports(id, input)
    ) {
      continue;
    }

    if (path === service) {
      return (
        "export const service = " +
        JSON.stringify(rules[id].description) +
        ";\n"
      );
    }

    return (
      "export async function GET() { return Response.json({ service: " +
      JSON.stringify(rules[id].description) +
      ', managedBy: "StockAI-Pro" }); }\n'
    );
  }

  return null;
}
