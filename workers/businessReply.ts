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

import {
  learningCollection,
  learningScopeId,
  ownsLearningRecord,
  type LearningRecord
} from "../src/lib/assistantLearning";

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

  if (
    mode !== "test" &&
    mode !== "live"
  ) {
    throw Error("Invalid mode");
  }

  const target = {
    owner,
    project,
    mode,
    job
  } as const;

  const id =
    learningScopeId(target);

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

      if (
        profile.exists &&

        Object.entries(target).some(
          ([k, v]) =>
            profile.get(k) !== v
        )
      ) {
        throw Error(
          "Profile mismatch"
        );
      }

      // Check explicitly authorised
      // business corrections.

      if (!(follow && previous)) {
        const key = createHash("sha256")
          .update(
            question.trim()
          )
          .digest("hex");

        const link = await tx.get(
          db.doc(
            "coreAssistantLearning/" +
            id +
            "/previewAnswers/" +
            key
          )
        );

        if (link.exists) {
          const source =
            link.get("id");

          if (
            typeof source !== "string" ||

            !/^[a-f0-9]{64}$/.test(
              source
            )
          ) {
            return missing;
          }

          const doc = await tx.get(
            learningCollection(
              db,
              target
            ).doc(source)
          );

          const item =
            doc.data() as LearningRecord;

          if (
            !doc.exists ||

            !ownsLearningRecord(
              item,
              target
            ) ||

            doc.get("preview") !== true ||

            doc.get("reviewedBy") !== owner ||

            item.status !== "approved" ||

            !Number.isSafeInteger(
              item.version
            ) ||

            item.version !==
              link.get("version") ||

            item.question !==
              question.trim() ||

            typeof item.correction !==
              "string" ||

            !item.correction.trim() ||

            !allowed(
              item.correction
            )
          ) {
            return missing;
          }

          return {
            reply:
              item.correction,

            code: ""
          };
        }
      }

      if (!profile.exists) {
        return missing;
      }

      // Look for direct product and
      // knowledge record references.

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

      // Retrieve approved business
      // profile information.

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

      // Search approved knowledge
      // and product records.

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

      // Avoid choosing an uncertain
      // product or record.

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
