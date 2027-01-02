import "server-only";

import type {
  Firestore,

  Transaction
} from "firebase-admin/firestore";

import {
  draftInput
} from "./paidDraftInput";

import {
  digest,

  fingerprint
} from "./knowledgePrivacy";

import {
  inspect
} from "./buildGuard";

import {
  revisionRoute,

  classifyRevision,

  type Edit
} from "./revisionProvider";

import {
  revisionTransform
} from "./revisionTransform";

import {
  appendText
} from "./paidTextEdit";

import {
  memory
} from "./revisionPatternMemory";

type Input =
  Awaited<
    ReturnType<typeof draftInput>
  >;

function hold(
  tx: Transaction,

  d: Input,

  reason: string
) {
  tx.update(
    d.queue,

    {
      state:
        "review",

      reason
    }
  );

  return "held" as const;
}

function save(
  db: Firestore,

  tx: Transaction,

  d: Input,

  key: string,

  method:
    | "local"
    | "external",

  edit: Edit
) {
  if (
    inspect(
      edit.text,

      d.rules
    ).action !== "allow"
  ) {
    return hold(
      tx,

      d,

      "instruction_review"
    );
  }

  const changes = [];

  for (
    const target of d.targets
  ) {
    const original =
      d.files.get(
        target.path
      );

    if (
      !original ||

      digest(original) !==
        target.digest
    ) {
      throw Error(
        "Source changed"
      );
    }

    try {
      const source =
        method === "local"

          ? revisionTransform(
              original,

              target,

              d.note
            ).source

          : appendText(
              original,

              edit.kind,

              edit.text
            );

      changes.push({
        ...target,

        resultDigest:
          digest(source)
      });

    } catch {
      return hold(
        tx,

        d,

        "page_structure"
      );
    }
  }

  const draft = {
    key,

    planDigest:
      d.planDigest,

    method,

    edit,

    changes,

    state:
      "pending_checks",

    executionAuthorised:
      false,

    deploymentAuthorised:
      false
  };

  const draftDigest =
    digest(draft);

  tx.create(
    db.doc(
      "paidRevisionDrafts/" +
      key
    ),

    {
      ...draft,

      draftDigest,

      createdAt:
        Date.now()
    }
  );

  tx.update(
    d.queue,

    {
      state:
        "drafted",

      draftDigest
    }
  );

  return "drafted" as const;
}

export async function draftPaid(
  db: Firestore,

  key: string
) {
  if (
    !fingerprint(key)
  ) {
    throw Error(
      "Invalid draft key"
    );
  }

  const attempt =
    db.doc(
      "paidDraftAttempts/" +
      key
    );

  const task =
    await db.runTransaction(
      async tx => {
        const d =
          await draftInput(
            db,

            tx,

            key
          );

        const prior =
          await tx.get(
            attempt
          );

        if (
          prior.exists
        ) {
          const at =
            prior.get("at");

          if (
            [
              "reserved",

              "answered"
            ].includes(
              prior.get("state")
            ) &&

            Number.isSafeInteger(at) &&

            Date.now() - at <
              300000
          ) {
            return "held" as const;
          }

          return hold(
            tx,

            d,

            "check_provider_attempt"
          );
        }

        const route =
          revisionRoute(
            d.note,

            d.external
          );

        if (
          route.kind ===
          "review"
        ) {
          return hold(
            tx,

            d,

            "unsupported_instruction"
          );
        }

        if (
          route.kind ===
          "local"
        ) {
          const store =
            memory(
              db,

              {
                owner:
                  d.plan.owner,

                project:
                  d.plan.project,

                mode:
                  "live"
              }
            );

          const row =
            await tx.get(
              store.pattern(
                route.key
              )
            );

          if (
            row.exists &&

            (
              row.get("key") !==
                route.key ||

              row.get("status") !==
                "approved"
            )
          ) {
            return hold(
              tx,

              d,

              "pattern_review"
            );
          }

          return save(
            db,

            tx,

            d,

            key,

            "local",

            route.edit
          );
        }

        if (
          inspect(
            route.text,

            d.rules
          ).action !== "allow"
        ) {
          return hold(
            tx,

            d,

            "instruction_review"
          );
        }

        tx.create(
          attempt,

          {
            state:
              "reserved",

            at:
              Date.now(),

            planDigest:
              d.planDigest,

            provider:
              route.route.provider,

            model:
              route.route.model
          }
        );

        return {
          ...route,

          note:
            d.note,

          planDigest:
            d.planDigest
        };
      }
    );

  if (
    typeof task === "string"
  ) {
    return task;
  }

  let answer:
    Awaited<
      ReturnType<
        typeof classifyRevision
      >
    >;

  try {
    answer =
      await classifyRevision(
        task.route,

        task.note
      );

  } catch {
    await attempt.update({
      state:
        "uncertain",

      updatedAt:
        Date.now()
    });

    return db.runTransaction(
      async tx => {
        const d =
          await draftInput(
            db,

            tx,

            key
          );

        return hold(
          tx,

          d,

          "check_provider_attempt"
        );
      }
    );
  }

  await attempt.update({
    ...answer,

    state:
      "answered",

    answeredAt:
      Date.now()
  });

  return db.runTransaction(
    async tx => {
      const d =
        await draftInput(
          db,

          tx,

          key
        );

      const kind =
        answer.classification;

      if (
        !d.external ||

        d.planDigest !==
          task.planDigest ||

        d.note !==
          task.note ||

        (
          kind !== "paragraph" &&

          kind !== "heading"
        )
      ) {
        return hold(
          tx,

          d,

          "instruction_review"
        );
      }

      return save(
        db,

        tx,

        d,

        key,

        "external",

        {
          kind,

          text:
            task.text
        }
      );
    }
  );
}
