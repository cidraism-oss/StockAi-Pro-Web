import {
  websiteRevisionAccess
} from "../src/lib/websiteRevisionAccess.mjs";

import {
  hash
} from "../src/lib/previewAccess.mjs";

/* ==========================================
   STOCKAI CORE
   WEBSITE REVISION DELIVERY
   ========================================== */

const key = (value) =>
  typeof value === "string" &&
  /^[\w-]{1,128}$/.test(value) &&
  !/^__.*__$/.test(value);

const fingerprint = (value) =>
  hash(JSON.stringify(value));

/* ==========================================
   CREATE UNIQUE DELIVERY RECEIPT
   ========================================== */

export function deliveryReceipt(
  id,
  candidateId,
  digest
) {
  return (
    "package-v1-" +

    fingerprint([
      "revision-v1",
      id,
      candidateId,
      digest
    ])
  );
}

/* ==========================================
   ACTIVATE VERIFIED WEBSITE REVISION

   Called by the trusted hosting worker
   after launching the exact candidate.
   ========================================== */

export async function activateRevision(
  db,
  input,
  host,
  signal
) {
  const {
    id,
    candidateId,
    digest,
    mode,
    lease,
    expires
  } = input;

  /* ========================================
     VALIDATE DELIVERY IDENTITY
     ======================================== */

  if (
    ![id, digest].every(
      (v) =>
        typeof v === "string" &&
        /^[a-f0-9]{64}$/.test(v)
    ) ||

    !key(candidateId) ||

    !key(lease) ||

    !["test", "live"].includes(mode) ||

    !Number.isSafeInteger(expires)
  ) {
    throw Error(
      "Invalid delivery identity"
    );
  }

  const receipt = deliveryReceipt(
    id,
    candidateId,
    digest
  );

  const revision = db.doc(
    "coreWebsiteRevisions/" + id
  );

  const deployment = db.doc(
    "coreDemoDeployments/" + receipt
  );

  const ledger = db.doc(
    "coreWebsiteDeliveries/" + id
  );

  /* ========================================
     VERIFY PREVIEW HOST AVAILABILITY
     ======================================== */

  const available = () =>
    !signal.aborted &&
    !host.closed &&
    expires > Date.now();

  if (!available()) {
    return "unavailable";
  }

  const home = await host.page("/");

  if (
    !available() ||

    home.status !== 200 ||

    home.type !== "text/html" ||

    !home.body?.length
  ) {
    return "unavailable";
  }

  /* ========================================
     TRANSACTIONAL REVISION DELIVERY
     ======================================== */

  return db.runTransaction(
    async (tx) => {
      const [
        row,
        slot,
        prior
      ] = await tx.getAll(
        revision,

        deployment,

        ledger
      );

      const d = row.data();

      /* ====================================
         VALIDATE ORIGINAL REVISION RECORD
         ==================================== */

      if (
        !d ||

        d.mode !== mode ||

        d.reviewId !== id ||

        !key(d.owner) ||

        !key(d.project) ||

        !key(d.job) ||

        !key(d.qualityRun) ||

        d.candidateId !== candidateId ||

        d.checkedDigest !== digest ||

        d.candidateDigest !== digest ||

        id !== fingerprint([
          mode,
          d.owner,
          d.project,
          d.job,
          d.sourceReceipt
        ])
      ) {
        return "invalid";
      }

      const {
        owner,
        project,
        job,
        round,
        sourceReceipt
      } = d;

      const same = (s) =>
        s.get("owner") === owner &&
        s.get("job") === job &&
        s.get("project") === project &&
        s.get("mode") === mode;

      /* ====================================
         PREVENT DUPLICATE REVISION DEDUCTIONS
         ==================================== */

      const replay = prior.exists;

      if (
        replay &&
        (
          !same(prior) ||

          prior.get("receipt") !== receipt ||

          prior.get("round") !== round ||

          prior.get("sourceReceipt") !==
            sourceReceipt ||

          prior.get("candidateId") !==
            candidateId ||

          prior.get("digest") !== digest ||

          prior.get("qualityRun") !==
            d.qualityRun ||

          d.status !== "delivered" ||

          d.deliveredReceipt !== receipt
        )
      ) {
        return "conflict";
      }

      /* ====================================
         CONFIRM QUALITY AND HOSTING STATUS
         ==================================== */

      if (
        (
          !replay &&
          d.status !== "quality_passed"
        ) ||

        !same(slot) ||

        slot.get("revisionId") !== id ||

        slot.get("receipt") !== receipt ||

        slot.get("candidateId") !==
          candidateId ||

        slot.get("digest") !== digest ||

        (
          slot.get("status") !== "starting" &&

          !(
            replay &&
            slot.get("status") === "hosting"
          )
        ) ||

        slot.get("lease") !== lease
      ) {
        return "stale";
      }

      const build = db.doc(
        "coreBuildJobs/" + job
      );

      /* ====================================
         RETRIEVE DELIVERY AUTHORITIES
         ==================================== */

      const [
        candidate,
        quality,
        review,
        original,
        guard
      ] = await tx.getAll(
        revision
          .collection("candidates")
          .doc(candidateId),

        revision
          .collection("qualityRuns")
          .doc(d.qualityRun),

        db.doc(
          "coreWebsiteReviews/" + id
        ),

        build,

        db.doc("settings/buildGuard")
      );

      /* Verify current website access */

      const current =
        await websiteRevisionAccess(
          db,
          tx,
          job,
          owner
        );

      const active =
        original.get("previewReceipt") ??

        original.get(
          "workflow.receipts.packageDemo"
        );

      /* ====================================
         VALIDATE SOURCE AND QUALITY RESULTS
         ==================================== */

      if (
        !current ||

        current.project !== project ||

        current.mode !== mode ||

        current.receipt !==
          (
            replay
              ? receipt
              : sourceReceipt
          ) ||

        active !== current.receipt ||

        (
          current.unpaid &&
          expires > current.account.get("expires")
        ) ||

        !same(candidate) ||

        candidate.get("digest") !== digest ||

        candidate.get("sourceReceipt") !==
          sourceReceipt ||

        candidate.get("notesHash") !==
          d.notesHash ||

        candidate.get("round") !== round ||

        candidate.get("planningRun") !==
          d.planningRun ||

        candidate.get("base") !==
          original.get(
            "workflow.receipts.generate"
          ) ||

        quality.get("candidateId") !==
          candidateId ||

        quality.get("mode") !== mode ||

        quality.get("outcome") !== "passed" ||

        quality.get("digest") !== digest ||

        quality.get("base") !==
          candidate.get("base")
      ) {
        return "stale";
      }

      /* ====================================
         VERIFY ORIGINAL CUSTOMER REQUEST
         ==================================== */

      const notes = review.get("notes");

      if (
        !same(review) ||

        review.get("state") !==
          "changes_requested" ||

        review.get("receipt") !==
          sourceReceipt ||

        typeof notes !== "string" ||

        !notes.trim() ||

        notes.length > 3000 ||

        (
          current.unpaid &&
          (
            review.get("previewDigest") !==
              current.account.get("digest") ||

            review.get("previewVersion") !==
              current.account.get("version") ||

            review.get("requestedRound") !==
              round
          )
        ) ||

        hash(notes) !== d.notesHash
      ) {
        return "review_changed";
      }

      /* ====================================
         FINAL CONTENT RESTRICTION CHECK
         ==================================== */

      const rules =
        guard.get("rules") ?? [];

      const {
        inspect
      } = await import(
        "../src/lib/buildGuard.ts"
      );

      if (
        !Array.isArray(rules) ||

        rules.some(
          (r) =>
            typeof r?.phrase !== "string" ||

            !r.phrase.trim() ||

            ![
              "review",
              "block"
            ].includes(r.action)
        ) ||

        inspect(
          notes,
          rules
        ).action !== "allow" ||

        !Array.isArray(d.changes) ||

        !d.changes.length ||

        d.changes.some(
          (x) =>
            typeof x?.instruction !==
              "string" ||

            inspect(
              x.instruction,
              rules
            ).action !== "allow"
        )
      ) {
        return "policy_review";
      }

      /* ====================================
         CUSTOMER REVISION ACCOUNTING
         ==================================== */

      const {
        used,
        limit
      } = current;

      if (
        replay
          ? used !== round
          : (
              used >= limit ||
              used + 1 !== round
            )
      ) {
        return "allowance_changed";
      }

      /* ====================================
         FINAL HOST AVAILABILITY CHECK
         ==================================== */

      const now = Date.now();

      if (
        !available() ||

        !Number.isSafeInteger(
          slot.get("leaseUntil")
        ) ||

        slot.get("leaseUntil") <= now
      ) {
        return "unavailable";
      }

      /* An existing delivery is never
         deducted a second time. */

      if (replay) {
        return "already_delivered";
      }

      /* ====================================
         CREATE PERMANENT DELIVERY RECORD
         ==================================== */

      tx.create(ledger, {
        owner,

        project,

        job,

        mode,

        round,

        sourceReceipt,

        receipt,

        candidateId,

        digest,

        qualityRun: d.qualityRun,

        deliveredAt: now
      });

      /* ====================================
         DEDUCT ONE INCLUDED REVISION ROUND

         Unpaid previews use the preview permit.
         Purchased websites use the existing
         purchase record.
         ==================================== */

      tx.update(
        current.account.ref,

        {
          revisionsUsed: round
        }
      );

      /* ====================================
         SWITCH ACTIVE PREVIEW VERSION
         ==================================== */

      tx.update(build, {
        previewReceipt: receipt
      });

      /* ====================================
         ACTIVATE REVISED WEBSITE HOSTING
         ==================================== */

      tx.update(deployment, {
        status: "hosting",

        updated: now,

        expires,

        leaseUntil: Math.min(
          expires + 30000,

          now + 90000
        )
      });

      /* ====================================
         COMPLETE REVISION DELIVERY
         ==================================== */

      tx.update(revision, {
        status: "delivered",

        deliveredReceipt: receipt,

        deliveredAt: now,

        updated: now
      });

      return "delivered";
    }
  );
}
