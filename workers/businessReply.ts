import {
  createHash
} from "node:crypto";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  inspect
} from "../src/lib/buildGuard";

import {
  clean,
  fields,
  type Field
} from "../src/lib/businessProfile";

import {
  searchApproved,
  terms
} from "../src/lib/businessKnowledge";

type Scope = {
  owner: string;
  project: string;
  mode: string;
  job: string;
};

const topics: [RegExp, Field][] = [
  [
    /\b(hours?|open|close|closed|closing|weekend|saturday|sunday)\b/,
    "hours"
  ],

  [
    /\b(deliver\w*|ship\w*|areas?|coverage)\b/,
    "areas"
  ],

  [
    /\b(contact|phone|email|call|whatsapp|address)\b/,
    "contact"
  ],

  [
    /\b(return\w*|refund\w*|warrant\w*|polic\w*)\b/,
    "policies"
  ],

  [
    /\b(price\w*|cost\w*|how much|vat|rates?)\b/,
    "prices"
  ],

  [
    /\b(human|agent|representative)\b/,
    "handover"
  ],

  [
    /\b(products?|services?|offer|sell)\b/,
    "offerings"
  ],

  [
    /\b(about|who are you|what do you do)\b/,
    "overview"
  ]
];

export async function businessReply(
  db: Firestore,

  scope: Scope,

  question: string,

  previous = ""
) {
  const {
    owner,
    project,
    mode,
    job
  } = scope;

  const id = createHash("sha256")
    .update(
      JSON.stringify([
        owner,
        project,
        mode,
        job
      ])
    )
    .digest("hex");

  const ref = db.doc(
    "coreBusinessProfiles/" + id
  );

  const q = terms(question)
    .join(" ");

  const follow =
    /^(and |what about |how about )?(its |the )?(price|cost|delivery|warranty|how much|how much is it)$/.test(
      q
    );

  const code =
    follow && previous
      ? previous
      : question
          .trim()
          .toUpperCase();

  const missing = {
    reply:
      "I couldn't confirm that from approved information. Please give a product code or ask the business directly.",

    code: ""
  };

  return db.runTransaction(
    async tx => {
      const [
        profile,
        guard
      ] = await tx.getAll(
        ref,

        db.doc(
          "settings/buildGuard"
        )
      );

      const rules =
        guard.get("rules") ?? [];

      const allowed = (
        text: string
      ) =>
        inspect(
          text,
          rules
        ).action === "allow";

      if (!allowed(question)) {
        return {
          reply:
            "I can't assist with that request.",

          code: ""
        };
      }

      if (!profile.exists) {
        return missing;
      }

      if (
        Object.entries({
          owner,
          project,
          mode,
          job
        }).some(
          ([k, v]) =>
            profile.get(k) !== v
        )
      ) {
        throw Error(
          "Profile mismatch"
        );
      }

      // Look for a direct product or
      // knowledge record reference.

      if (
        /^[A-Z0-9][A-Z0-9_-]{0,63}$/.test(
          code
        )
      ) {
        const row = await tx.get(
          ref.collection(
            "knowledge"
          ).doc(code)
        );

        const item =
          row.get("approved");

        if (item) {
          const reply = [
            code,

            item.kind,

            item.title,

            item.text
          ].join(" · ");

          return allowed(reply)
            ? {
                reply,
                code
              }
            : missing;
        }

        if (follow && previous) {
          return missing;
        }
      }

      // Only approved profile information
      // can be returned to visitors.

      const facts = clean(
        profile.get("approved")
      );

      const sections: string[] = [];

      for (
        const [pattern, key] of topics
      ) {
        if (
          pattern.test(q) &&

          facts?.[key]
        ) {
          const line =
            fields[key] +

            " · " +

            facts[key];

          if (allowed(line)) {
            sections.push(line);
          }
        }
      }

      // Search approved knowledge records.

      const result =
        await searchApproved(
          tx,

          profile,

          question,

          rules
        );

      const specific = terms(
        question
      ).filter(
        w =>
          !/^(i|a|an|the|you|your|do|does|have|how|much|is|are|of|for|to|in|on|and|it|can|what|when|where|please|tell|me|price|prices|cost|delivery|product|service|about)$/.test(
            w
          )
      );

      const matches =
        result.matches.filter(
          m => {
            if (
              m.code === "Profile" ||

              !specific.length
            ) {
              return false;
            }

            const tokens = new Set(
              terms(m.text)
            );

            return specific.every(
              w => tokens.has(w)
            );
          }
        );

      // Avoid selecting an uncertain
      // product when several results match.

      if (
        result.limited ||

        matches.length > 1
      ) {
        return {
          reply:
            "Please enter the exact product or record code to narrow the search.",

          code: ""
        };
      }

      if (matches.length === 1) {
        return {
          reply:
            matches[0].text,

          code:
            matches[0].code
        };
      }

      if (!sections.length) {
        return missing;
      }

      return {
        reply:
          "General business information\n" +

          sections
            .slice(0, 2)
            .join("\n"),

        code: ""
      };
    }
  );
}
