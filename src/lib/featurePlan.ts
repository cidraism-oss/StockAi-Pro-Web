import {
  rules,
  displayOnlyEmail
} from "./briefRules";

import {
  normalise,
  options,
  type Feature
} from "./projectFinance";

type Brief = {
  version: number;
  fingerprint: string;
  status: string;
  pending: string[];
  answers: Record<string, string>;
  choices: string[];

  source: {
    options: {
      category: string;
      text: string;
    }[];

    followups: {
      question: string;
      answer: string;
    }[];
  };
};

export const financeId = (key: Feature) =>
  key === "inventory" ? "stock" : key;

export const financeIds = options.map(financeId);

export function quotedFinance(ids: string[]) {
  const set = new Set(ids);

  const selected = normalise(
    options.filter(key => set.has(financeId(key)))
  );

  if (
    set.size !== ids.length ||
    (
      selected.length &&
      (!set.has("ledger") || !set.has("auth"))
    )
  ) {
    throw Error(
      "Check duplicate items, ledger and user access."
    );
  }

  return selected;
}

export function featurePlan(b: Brief) {
  if (b.choices.length !== b.source.options.length) {
    throw Error("Check suggestion choices");
  }

  let registrationRequested = false;

  const found = new Map<string, Set<string>>();
  const checks = new Set(b.pending);
  const reviewLinks = new Set<string>();

  function add(id: string, reason: string) {
    const existing = found.get(id);

    if (existing) {
      existing.add(reason);
      return;
    }

    found.set(id, new Set([reason]));

    for (const dep of rules[id][5] ?? []) {
      add(dep, "Dependency of " + rules[id][0]);
    }
  }

  add("ai", "Platform requirement");
  add("voice", "Platform requirement");

  function scan(
    raw: string,
    source: string,
    integration = false
  ) {
    const text = raw
      .normalize("NFKC")
      .trim()
      .toLowerCase();

    if (
      !text ||
      /^(none|no|n\/a|not required|not applicable)[.!]?$/.test(text)
    ) {
      return;
    }

    if (integration) {
      reviewLinks.add(raw);
    }

    for (const part of text.split(/[.;\n]+/)) {
      if (
        /\b(no|not|without|exclude|except|never|avoid|optional|unsure|later|don['’]t|doesn['’]t)\b/.test(part)
      ) {
        checks.add(
          "Check exclusions or conditions in " +
          source +
          ": " +
          part.trim()
        );

        continue;
      }

      for (const [id, rule] of Object.entries(rules)) {
        if (
          id === "email" &&
          b.answers.engine === "website" &&
          !integration &&
          displayOnlyEmail(part)
        ) {
          continue;
        }

        const input =
          id === "invoices"
            ? part.replace(
                /\b(?:supplier|vendor)\s+invoices?\b/g,
                ""
              )
            : part;

        if (rule[2].test(input)) {
          if (
            id === "domain" &&
            b.answers.engine === "website"
          ) {
            registrationRequested = true;
            continue;
          }

          add(id, source);
        }
      }
    }
  }

  for (const [key, value] of Object.entries(b.answers)) {
    if (key !== "sector" && key !== "engine") {
      scan(
        value,
        key,
        key === "links" || key === "tracking"
      );
    }
  }

  b.source.options.forEach((item, i) => {
    if (b.choices[i] === "include") {
      scan(
        item.text,
        "Accepted suggestion " + (i + 1),
        item.category === "integrations"
      );
    }
  });

  b.source.followups.forEach((item, i) => {
    const answer = item.answer.trim();

    if (/^(yes|needed|required)[.!]?$/i.test(answer)) {
      checks.add(
        "Clarify follow-up " +
        (i + 1) +
        ": " +
        item.question
      );
    } else {
      scan(answer, "Follow-up " + (i + 1));
    }
  });

  if (
    b.answers.engine === "website" &&
    found.has("shop")
  ) {
    const lines = [
      ...Object.values(b.answers),

      ...b.source.options
        .filter((_, i) => b.choices[i] === "include")
        .map(o => o.text),

      ...b.source.followups.map(f => f.answer)
    ];

    if (
      lines.some(t =>
        /minimum order quantit(?:y|ies)|\bmoq\b/i.test(
          t.normalize("NFKC")
        )
      )
    ) {
      checks.add(
        "Confirm minimum quantities by product and checkout enforcement."
      );
    }
  }

  if (found.has("domain")) {
    checks.add(
      "New-domain checkout remains disabled."
    );
  }

  if (b.status !== "Customer confirmed") {
    checks.add(
      "Resolve the outstanding brief decisions."
    );
  }

  if (reviewLinks.size) {
    checks.add(
      "Verify the listed integrations and provider terms."
    );
  }

  const items = Array.from(
    found,
    ([id, reasons]) => {
      const [
        title,
        kind,
        ,
        setup,
        recurring,
        dependencies = []
      ] = rules[id];

      return {
        id,
        title,
        kind,
        setup,
        recurring,
        dependencies,
        reasons: [...reasons],
        onceOffCents: null,
        monthlyCents: null,
        verified: false
      };
    }
  );

  return {
    version: b.version,
    fingerprint: b.fingerprint,
    engine: b.answers.engine,
    items,
    checks: [...checks],
    reviewLinks: [...reviewLinks],
    registrationRequested,
    domainCheckout: false,
    readyToQuote: false
  };
}
