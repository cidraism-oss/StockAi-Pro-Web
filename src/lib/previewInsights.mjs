export const topics = [
  [
    "shippingCost",
    "What does delivery cost?",
    "Pricing",
    /\b(deliver\w*|shipping)\b.*\b(cost\w*|fee\w*|price\w*|charge\w*)\b|\b(how much|cost)\b.*\b(deliver\w*|shipping)\b/i
  ],
  [
    "shippingTime",
    "How long does delivery take?",
    "Delivery times",
    /\b(deliver\w*|shipping)\b.*\b(time|take|days)\b|\b(when|how long)\b.*\b(deliver\w*|shipping)\b/i
  ],
  [
    "areas",
    "Where do you deliver?",
    "Delivery areas",
    /\b(deliver\w*|shipping|coverage)\b/i
  ],
  [
    "hours",
    "When are you open?",
    "Opening hours",
    /\b(hours?|open|close[ds]?|closing|weekends?)\b/i
  ],
  [
    "location",
    "Where are you located?",
    "Location",
    /\b(address|located|location|directions)\b/i
  ],
  [
    "agent",
    "Can I speak to someone?",
    "Human assistance",
    /\b(human|agent|representative|callback|call me)\b/i
  ],
  [
    "contact",
    "How can I contact you?",
    "Contact details",
    /\b(phone|email|contact|whatsapp|call)\b/i
  ],
  [
    "returns",
    "Can I return a purchase?",
    "Policies",
    /\b(return\w*|refund\w*)\b/i
  ],
  [
    "warranty",
    "What warranty applies?",
    "Policies",
    /\bwarrant\w*\b/i
  ],
  [
    "quote",
    "Can I get a quote?",
    "Quotations",
    /\b(quotes?|quotations?|estimates?)\b/i
  ],
  [
    "price",
    "What does it cost?",
    "Pricing",
    /\b(pric\w*|costs?|how much|rates?|vat)\b/i
  ],
  [
    "pay",
    "How can I pay?",
    "Payment methods",
    /\b(pay|payments?|eft|cards?)\b/i
  ],
  [
    "stock",
    "Is it available?",
    "Availability",
    /\b(stock|available|availability)\b/i
  ],
  [
    "offer",
    "What do you offer?",
    "Products and services",
    /\b(products?|services?|offer|sell)\b/i
  ]
];

export function classify(question, answer) {
  const topic = topics.find(
    t => t[3].test(question)
  )?.[0] ?? "other";

  const outcome =
    answer ===
      "I couldn't confirm that from approved information. Please give a product code or ask the business directly."
      ? "missing"

      : answer ===
        "I can't assist with that request."
        ? "refused"

        : answer ===
          "Please enter the exact product or record code to narrow the search."
          ? "clarify"

          : "otherReply";

  return {
    topic,
    outcome
  };
}

export function dayKey(time) {
  return new Date(
    time + 7200000
  ).toISOString().slice(0, 10);
}

export function summary(days) {
  const total = key =>
    days.reduce((n, d) => {
      const v = d?.[key] ?? 0;

      if (
        !Number.isSafeInteger(v) ||
        v < 0 ||
        !Number.isSafeInteger(n + v)
      ) {
        throw Error();
      }

      return n + v;
    }, 0);

  const categories = new Map();

  const questions = topics.map(
    ([id, label, category]) => {
      const count = total(id);

      categories.set(
        category,

        (categories.get(category) ?? 0) +
          count
      );

      return {
        label,
        count
      };
    }
  );

  const rank = rows =>
    rows
      .filter(r => r.count > 0)
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

  const count = total("count");

  const missing = total("missing");

  if (
    count !==
      total("other") +
        questions.reduce(
          (n, r) => n + r.count,
          0
        ) ||

    count !==
      missing +
        total("refused") +
        total("clarify") +
        total("otherReply")
  ) {
    throw Error();
  }

  return {
    count,

    missing,

    refused: total("refused"),

    clarify: total("clarify"),

    other: total("other"),

    questions: rank(questions),

    categories: rank(
      [...categories].map(
        ([label, count]) => ({
          label,
          count
        })
      )
    )
  };
}
