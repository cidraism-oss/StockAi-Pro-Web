import "server-only";

import type {
  Firestore
} from "firebase-admin/firestore";

import ts from "typescript";

import {
  digest,
  fingerprint
} from "./knowledgePrivacy";

import {
  draftInput
} from "./paidDraftInput";

import {
  orderedDraft,
  checkAnswer
} from "./paidRecords";

import {
  appendText,
  localEdit,
  quotedText
} from "./paidTextEdit";

import {
  revisionOperation
} from "./revisionOperations";

import {
  revisionTransform
} from "./revisionTransform";

import type {
  RevisionTarget
} from "./revisionDependencies";

import {
  verifySource
} from "./releaseSource.mjs";

import {
  inspect
} from "./buildGuard";

export function assemblePages(
  files: ReadonlyMap<string, string>,

  targets: readonly RevisionTarget[],

  draft: ReturnType<typeof orderedDraft>,

  note: string,

  base: string
) {
  const {
    edit,
    method,
    changes
  } = draft;

  const add =
    localEdit(note);

  const modify =
    method === "local" && !add;

  if (
    !targets.length ||

    changes.length !==
      targets.length
  ) {
    throw Error("Draft mismatch");
  }

  if (modify) {
    const op =
      revisionOperation(note);

    if (
      op.action === "add" ||

      edit.kind !==
        op.action + "-" + op.kind ||

      edit.text !==
        (op.replacement ?? op.text)
    ) {
      throw Error("Draft mismatch");
    }

  } else if (
    method === "local"
  ) {
    if (
      add?.kind !== edit.kind ||

      add?.text !== edit.text
    ) {
      throw Error("Draft mismatch");
    }

  } else if (
    method !== "external" ||

    add ||

    quotedText(note) !== edit.text ||

    /^(remove|replace)\b/i.test(
      note.trim()
    )
  ) {
    throw Error("Draft mismatch");
  }

  const result =
    new Map(files);

  const seen =
    new Set<string>();

  for (
    const [i, t] of targets.entries()
  ) {
    const c =
      changes[i];

    const path =
      t.page === 1

        ? "src/app/page.tsx"

        : `src/app/page-${t.page}/page.tsx`;

    const original =
      files.get(path);

    if (
      !Number.isInteger(t.page) ||

      t.page < 1 ||

      t.page > 100 ||

      t.path !== path ||

      seen.has(path) ||

      !original ||

      c.path !== path ||

      c.page !== t.page ||

      c.digest !== t.digest ||

      digest(original) !== t.digest
    ) {
      throw Error("Target mismatch");
    }

    seen.add(path);

    const updated =
      modify

        ? revisionTransform(
            original,
            t,
            note
          ).source

        : appendText(
            original,
            edit.kind,
            edit.text
          );

    if (
      digest(updated) !==
      c.resultDigest
    ) {
      throw Error("Result mismatch");
    }

    const parsed =
      ts.transpileModule(
        updated,

        {
          fileName: path,

          reportDiagnostics: true,

          compilerOptions: {
            jsx:
              ts.JsxEmit.Preserve,

            target:
              ts.ScriptTarget.ES2022,

            module:
              ts.ModuleKind.ESNext
          }
        }
      );

    if (
      parsed.diagnostics?.some(
        d =>
          d.category ===
          ts.DiagnosticCategory.Error
      )
    ) {
      throw Error("Invalid TSX");
    }

    result.set(
      path,
      updated
    );
  }

  const entries =
    [...result].map(
      ([path, text]) => ({
        path,

        size:
          Buffer.byteLength(text),

        digest:
          digest(text)
      })
    );

  const bytes =
    Buffer.from(
      [...result.values()].join("")
    );

  const parts: Buffer[] = [];

  for (
    let i = 0;
    i < bytes.length;
    i += 400000
  ) {
    parts.push(
      bytes.subarray(
        i,
        i + 400000
      )
    );
  }

  const manifest = {
    base,

    entries,

    bytes:
      bytes.length,

    count:
      parts.length,

    digest:
      digest([
        base,
        [...result]
      ])
  };

  verifySource(
    manifest,
    parts,
    true
  );

  return {
    manifest,

    parts
  };
}

export async function assemblePaid(
  db: Firestore,

  key: string
) {
  if (!fingerprint(key)) {
    throw Error("Invalid key");
  }

  return db.runTransaction(
    async tx => {
      const queue = db.doc(
        "revisionPlanningQueue/" +
        key
      );

      const [
        job,
        raw
      ] = await tx.getAll(
        queue,

        db.doc(
          "paidRevisionDrafts/" +
          key
        )
      );

      if (
        job.get("state") !== "drafted"
      ) {
        return "skipped";
      }

      const d =
        await draftInput(
          db,
          tx,
          key,
          "drafted"
        );

      const draft =
        orderedDraft(
          raw.data()!
        );

      const draftDigest =
        digest(draft);

      if (
        draft.key !== key ||

        draft.planDigest !==
          d.planDigest ||

        draft.state !==
          "pending_checks" ||

        draft.executionAuthorised !==
          false ||

        draft.deploymentAuthorised !==
          false ||

        draftDigest !==
          raw.get("draftDigest") ||

        draftDigest !==
          job.get("draftDigest") ||

        inspect(
          draft.edit.text,
          d.rules
        ).action !== "allow"
      ) {
        throw Error("Draft changed");
      }

      if (
        draft.method === "external"
      ) {
        if (!d.external) {
          throw Error(
            "Provider disabled"
          );
        }

        checkAnswer(
          draft,

          (
            await tx.get(
              db.doc(
                "paidDraftAttempts/" +
                key
              )
            )
          ).data()
        );
      }

      const {
        manifest,

        parts
      } = assemblePages(
        d.files,

        d.targets,

        draft,

        d.note,

        d.base
      );

      const ref = db.doc(
        "paidRevisionCandidates/" +
        key
      );

      const {
        owner,

        project,

        review,

        productionDigest
      } = d.plan;

      tx.create(
        ref,

        {
          ...manifest,

          owner,

          project,

          review,

          productionDigest,

          key,

          draftDigest,

          planDigest:
            d.planDigest,

          state:
            "pending_build",

          executionAuthorised:
            false,

          deploymentAuthorised:
            false,

          createdAt:
            Date.now()
        }
      );

      parts.forEach(
        (data, i) =>
          tx.create(
            ref
              .collection("chunks")
              .doc(String(i)),

            {
              data
            }
          )
      );

      tx.update(
        queue,

        {
          state:
            "assembled",

          candidateDigest:
            manifest.digest
        }
      );

      return "assembled";
    }
  );
}
