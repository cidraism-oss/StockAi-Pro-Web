import "server-only";

import type {
  Firestore,
  Transaction,
  DocumentSnapshot
} from "firebase-admin/firestore";

import { validId } from "./engineQueue";

import { safeId } from "./projectFinance";

import { hash } from "./previewAccess.mjs";

import {
  websiteRevisionAccess
} from "./websiteRevisionAccess.mjs";

import {
  readDemoPackage
} from "./packageWorker";

import {
  verifySource
} from "./releaseSource.mjs";

import type { Rule } from "./buildGuard";

/* ==========================================
   STOCKAI CORE
   WEBSITE REVISION INPUT VALIDATION
   ========================================== */

export function validRules(
  rules: unknown
): rules is Rule[] {
  return (
    Array.isArray(rules) &&
    rules.every(
      (r) =>
        typeof r?.phrase === "string" &&
        r.phrase.trim() &&
        ["review", "block"].includes(r.action)
    )
  );
}

/* ==========================================
   VERIFY CUSTOMER REVISION REQUEST
   ========================================== */

export async function revisionInput(
  db: Firestore,
  tx: Transaction,
  review: DocumentSnapshot,
  row?: DocumentSnapshot
) {
  const d = review.data();

  if (
    !d ||
    d.state !== "changes_requested"
  ) {
    return null;
  }

  const {
    job,
    owner,
    project,
    mode,
    receipt,
    notes
  } = d;

  /* Validate revision identity */

  if (
    !validId(job) ||

    !safeId(owner) ||

    !safeId(project) ||

    !["live", "test"].includes(mode) ||

    typeof receipt !== "string" ||

    !/^package-v1-[a-f0-9]{64}$/.test(receipt) ||

    typeof notes !== "string" ||

    !notes.trim() ||

    notes.length > 3000 ||

    review.id !== hash(
      JSON.stringify([
        mode,
        owner,
        project,
        job,
        receipt
      ])
    )
  ) {
    return null;
  }

  /* Verify current website permissions */

  const p = await websiteRevisionAccess(
    db,
    tx,
    job,
    owner
  );

  if (
    !p ||

    p.reviewId !== review.id ||

    p.project !== project ||

    p.mode !== mode ||

    p.receipt !== receipt
  ) {
    return null;
  }

  const round = p.used + 1;

  const notesHash = hash(notes);

  /* Validate unpaid preview revision */

  if (
    p.unpaid &&
    (
      d.previewDigest !==
        p.account.get("digest") ||

      d.previewVersion !==
        p.account.get("version") ||

      d.requestedRound !== round
    )
  ) {
    return null;
  }

  const item = {
    reviewId: review.id,
    owner,
    project,
    job,
    mode,
    sourceReceipt: receipt,
    notesHash,
    round
  };

  /* Check previously queued revision */

  if (
    row &&
    (
      row.id !== review.id ||

      Object.entries(item).some(
        ([key, value]) =>
          row.get(key) !== value
      )
    )
  ) {
    return null;
  }

  return {
    item,

    notes,

    account: p.account as DocumentSnapshot,

    allowed: round <= p.limit
  };
}

/* ==========================================
   WEBSITE SOURCE OWNERSHIP
   ========================================== */

type Scope = {
  owner: string;
  project: string;
  mode: string;
};

/* ==========================================
   RETRIEVE CURRENT WEBSITE REVISION SOURCE
   ========================================== */

export async function readRevisionInput(
  db: Firestore,
  job: string,
  scope: Scope,
  receipt: string
): Promise<Map<string, string>> {
  const {
    owner,
    project,
    mode
  } = scope;

  const revised = await db.runTransaction(
    async (tx) => {
      const p = await websiteRevisionAccess(
        db,
        tx,
        job,
        owner
      );

      if (
        !p ||

        p.project !== project ||

        p.mode !== mode ||

        p.receipt !== receipt ||

        p.used >= p.limit
      ) {
        throw Error(
          "Revision access changed"
        );
      }

      const build = await tx.get(
        db.doc("coreBuildJobs/" + job)
      );

      /* Original website package */

      if (
        receipt ===
        build.get("workflow.receipts.packageDemo")
      ) {
        return null;
      }

      /* ====================================
         RETRIEVE PREVIOUS DELIVERED REVISION
         ==================================== */

      const id = p.row.get("revisionId");

      const candidate = p.row.get(
        "candidateId"
      );

      const digest = p.row.get("digest");

      const ref = db.doc(
        "coreWebsiteRevisions/" + id
      );

      const [
        r,
        delivery
      ] = await tx.getAll(
        ref,

        db.doc(
          "coreWebsiteDeliveries/" + id
        )
      );

      const run = r.get("qualityRun");

      if (
        r.get("status") !== "delivered" ||

        r.get("reviewId") !== id ||

        r.get("deliveredReceipt") !== receipt ||

        r.get("candidateId") !== candidate ||

        r.get("checkedDigest") !== digest ||

        r.get("candidateDigest") !== digest ||

        r.get("round") !== p.used ||

        delivery.get("round") !== p.used ||

        r.get("sourceReceipt") !==
          delivery.get("sourceReceipt") ||

        typeof run !== "string" ||

        !/^[\w-]{1,128}$/.test(run) ||

        delivery.get("qualityRun") !== run
      ) {
        throw Error(
          "Revision history changed"
        );
      }

      /* ====================================
         VERIFY REVISION QUALITY RESULTS
         ==================================== */

      const source = ref
        .collection("candidates")
        .doc(candidate);

      const [
        doc,
        quality
      ] = await tx.getAll(
        source,

        ref.collection("qualityRuns").doc(run)
      );

      const c = doc.data();

      if (
        !c ||

        quality.get("outcome") !== "passed" ||

        quality.get("mode") !== mode ||

        quality.get("candidateId") !== candidate ||

        quality.get("digest") !== digest ||

        c.digest !== digest ||

        quality.get("base") !== c.base ||

        c.base !==
          build.get("workflow.receipts.generate") ||

        c.owner !== owner ||

        c.project !== project ||

        c.mode !== mode ||

        c.job !== job ||

        [
          "owner",
          "project",
          "mode",
          "job",
          "round",
          "notesHash",
          "planningRun",
          "sourceReceipt"
        ].some(
          (k) => c[k] !== r.get(k)
        ) ||

        !Number.isInteger(c.count) ||

        c.count < 1 ||

        c.count > 20
      ) {
        throw Error("Unverified revision");
      }

      /* ====================================
         RETRIEVE VERIFIED WEBSITE FILES
         ==================================== */

      const parts = await tx.getAll(
        ...Array.from(
          {
            length: c.count
          },

          (_, i) =>
            source
              .collection("chunks")
              .doc(String(i))
        )
      );

      const chunks = parts.map(
        (part) => part.get("data")
      );

      /* Verify the complete source manifest */

      const entries = verifySource(
        c,
        chunks,
        false
      );

      const bytes = Buffer.concat(chunks);

      const files = new Map<string, string>();

      let offset = 0;

      for (const entry of entries) {
        files.set(
          entry.path,

          bytes
            .subarray(
              offset,
              offset + entry.size
            )
            .toString("utf8")
        );

        offset += entry.size;
      }

      return files;
    }
  );

  /* Return the current verified revision
     or load the original website package. */

  return revised ?? readDemoPackage(
    db,
    job,
    scope,
    receipt
  );
}
