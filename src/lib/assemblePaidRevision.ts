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
  orderedDraft
} from "./paidRecords";

import {
  appendText,
  localEdit,
  quotedText
} from "./paidTextEdit";

import {
  verifySource
} from "./releaseSource.mjs";

import {
  inspect
} from "./buildGuard";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   PAID REVISION SOURCE ASSEMBLY
   ========================================== */

export function assemblePages(
  files: ReadonlyMap<string, string>,

  targets: readonly any[],

  draft:
    ReturnType<typeof orderedDraft>,

  note: string,

  base: string
) {
  const {
    edit,

    method,

    changes
  } = draft;

  const local =
    localEdit(note);

  /* ========================================
     VALIDATE APPROVED EDIT INSTRUCTION
     ======================================== */

  if (
    !targets.length ||

    changes.length !== targets.length ||

    !(
      method === "local"

        ? (
            local?.kind === edit.kind &&

            local?.text === edit.text
          )

        : (
            method === "external" &&

            !local &&

            quotedText(note) === edit.text
          )
    )
  ) {
    throw Error(
      "Draft mismatch"
    );
  }

  /* ========================================
     COPY ORIGINAL WEBSITE SOURCE
     ======================================== */

  const result =
    new Map(files);

  const seen =
    new Set<string>();

  /* ========================================
     ASSEMBLE APPROVED FILE MODIFICATIONS
     ======================================== */

  for (
    const [
      i,

      t
    ] of targets.entries()
  ) {
    const c =
      changes[i];

    const original =
      files.get(t.path);

    const path =
      t.page === 1

        ? "src/app/page.tsx"

        : "src/app/page-" +
          t.page +
          "/page.tsx";

    /* VERIFY TARGET IDENTITY */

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
      throw Error(
        "Target mismatch"
      );
    }

    seen.add(path);

    /* RECONSTRUCT PROPOSED MODIFICATION */

    const updated = appendText(
      original,

      edit.kind,

      edit.text
    );

    /* VERIFY MODIFICATION INTEGRITY */

    if (
      digest(updated) !==
        c.resultDigest
    ) {
      throw Error(
        "Result mismatch"
      );
    }

    /* ======================================
       TYPESCRIPT AND JSX SYNTAX VALIDATION
       ====================================== */

    const parsed =
      ts.transpileModule(
        updated,

        {
          fileName:
            path,

          reportDiagnostics:
            true,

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
      throw Error(
        "Invalid TSX"
      );
    }

    /* STORE VERIFIED MODIFIED FILE */

    result.set(
      path,

      updated
    );
  }

  /* ========================================
     GENERATE COMPLETE SOURCE MANIFEST
     ======================================== */

  const entries = [...result].map(
    ([path, text]) => ({
      path,

      size:
        Buffer.byteLength(text),

      digest:
        digest(text)
    })
  );

  const bytes = Buffer.from(
    [...result.values()].join("")
  );

  const parts: Buffer[] = [];

  /* ========================================
     SPLIT SOURCE PACKAGE INTO CHUNKS
     ======================================== */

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

  /* ========================================
     GENERATE PACKAGE INTEGRITY RECORD
     ======================================== */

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

  /* ========================================
     VERIFY COMPLETE ASSEMBLED WEBSITE
     ======================================== */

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

/* ==========================================
   TRANSACTIONAL WEBSITE REVISION ASSEMBLY
   ========================================== */

export async function assemblePaid(
  db: Firestore,

  key: string
) {
  if (!fingerprint(key)) {
    throw Error();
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

      /* ====================================
         CHECK CURRENT DEVELOPMENT STAGE
         ==================================== */

      if (
        job.get("state") !==
          "drafted"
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

      /* ====================================
         VERIFY DEVELOPMENT DRAFT
         ==================================== */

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
        throw Error(
          "Draft changed"
        );
      }

      /* ====================================
         ASSEMBLE REVISED WEBSITE PACKAGE
         ==================================== */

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

      /* ====================================
         CREATE SEPARATE CANDIDATE LOCATION
         ==================================== */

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

      /* ====================================
         SAVE CANDIDATE SOURCE MANIFEST
         ==================================== */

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

      /* ====================================
         STORE CANDIDATE SOURCE FILES
         ==================================== */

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

      /* ====================================
         UPDATE REVISION QUEUE
         ==================================== */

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
