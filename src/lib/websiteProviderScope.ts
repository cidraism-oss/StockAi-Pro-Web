/* ==========================================
   STOCKAI-PRO
   SUPPORTED WEBSITE PROVIDER REQUIREMENTS
   ========================================== */

const rules = {
  email: {
    request:
      /^(?:please )?(?:email (?:me|us) (?:about|when there are) new (?:website )?(?:enquiries|inquiries)|(?:owner )?email (?:alerts|notifications) for (?:new )?(?:website )?(?:enquiries|inquiries))$/i,

    related:
      /\be-?mails?\b|resend|smtp|newsletter|mailing list|auto.?reply|mailchimp/i,

    description:
      "Grouped enquiry alerts to the verified site owner"
  },

  payments: {
    request:
      /^(?:online (?:shop|store) with )?(?:optional )?paystack payment links (?:after|following) (?:merchant|seller) (?:approval|confirmation)(?: and account setup)?$/i,

    related:
      /paystack|payments?|checkout|stripe|paypal|card processing|refund|subscriptions?|recurring charges/i,

    description:
      "Merchant payment links after order confirmation and account activation"
  }
};

type Service = keyof typeof rules;

/* ==========================================
   VERIFY EXACT CUSTOMER REQUIREMENTS
   ========================================== */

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
      const line of value.split(/[;\n]+/)
    ) {
      const text = line
        .trim()
        .replace(/\s+/g, " ")
        .replace(/[.!]$/, "");

      if (rules[id].request.test(text)) {
        found = true;
      } else if (
        rules[id].related.test(text)
      ) {
        return false;
      }
    }
  }

  return found;
}

/* ==========================================
   VERIFY GENERATED WEBSITE DESIGN
   ========================================== */

export function supports(
  id: string,
  input: any
): id is Service {
  if (
    (
      id !== "email" &&
      id !== "payments"
    ) ||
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

/* ==========================================
   VERIFY ORIGINAL CUSTOMER BRIEF
   ========================================== */

export function approvedBrief(
  id: Service,
  brief: any
) {
  return (
    brief?.status === "Customer confirmed" &&

    brief.answers?.engine === "website" &&

    Array.isArray(
      brief.source?.options
    ) &&

    Array.isArray(
      brief.source?.followups
    ) &&

    Array.isArray(
      brief.choices
    ) &&

    matches(id, [
      ...Object.values(brief.answers),

      ...brief.source.options
        .filter(
          (_: unknown, i: number) =>
            brief.choices[i] === "include"
        )
        .map(
          (o: any) => o?.text
        ),

      ...brief.source.followups.map(
        (f: any) => f?.answer
      )
    ])
  );
}

/* ==========================================
   CONTROLLED PLATFORM SERVICE TEMPLATES
   ========================================== */

export function platformTemplate(
  path: string,
  input: unknown
) {
  for (
    const id of [
      "email",
      "payments"
    ] as const
  ) {
    const service =
      "src/server/features/" +
      id +
      ".ts";

    const api =
      "src/app/api/features/" +
      id +
      "/route.ts";

    if (
      (
        path !== service &&
        path !== api
      ) ||
      !supports(id, input)
    ) {
      continue;
    }

    if (path === service) {
      return (
        "export const service = " +
        JSON.stringify(
          rules[id].description
        ) +
        ";\n"
      );
    }

    return (
      "export async function GET() { return Response.json({ service: " +
      JSON.stringify(
        rules[id].description
      ) +
      ', managedBy: "StockAI-Pro" }); }\n'
    );
  }

  return null;
}
