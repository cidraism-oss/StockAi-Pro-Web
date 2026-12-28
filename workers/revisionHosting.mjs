import {
  websiteRevisionAccess
} from "../src/lib/websiteRevisionAccess.mjs";

import {
  hash
} from "../src/lib/previewAccess.mjs";

import {
  deliveryReceipt
} from "./revisionDelivery.mjs";

/* ==========================================
   STOCKAI CORE
   AUTOMATED WEBSITE REVISION HOSTING
   ========================================== */

const cursors = new WeakMap();

const hex = (value) =>
  typeof value === "string" &&
  /^[a-f0-9]{64}$/.test(value);

const key = (value) =>
  typeof value === "string" &&
  /^[\w-]{1,128}$/.test(value) &&
  !/^__.*__$/.test(value);

/* ==========================================
   IDENTIFY APPROVED WEBSITE REVISIONS
   ========================================== */

export async function stageRevision(
  db,
  mode,
  api
) {
  if (!["test", "live"].includes(mode)) {
    throw Error("Invalid mode");
  }

  if (!cursors.has(db)) {
    cursors.set(db, new Map());
  }

  const cursor = cursors.get(db);

  let q = db
    .collection("coreWebsiteRevisions")
    .where("mode", "==", mode)
    .where("status", "==", "quality_passed");

  if (cursor.has(mode)) {
    q = q.startAfter(
      cursor.get(mode)
    );
  }

  const page = await q.limit(8).get();

  /* ========================================
     PROCESS APPROVED REVISIONS
     ======================================== */

  for (const item of page.docs) {
    const added = await db.runTransaction(
      async (tx) => {
        const d = (
          await tx.get(item.ref)
        ).data();

        const id = item.id;

        /* ====================================
           VERIFY REVISION IDENTITY
           ==================================== */

        if (
          !d ||

          d.mode !== mode ||

          d.status !== "quality_passed" ||

          !hex(id) ||

          d.reviewId !== id ||

          !api.validId(d.job) ||

          !api.safeId(d.owner) ||

          !api.safeId(d.project) ||

          !key(d.candidateId) ||

          !key(d.qualityRun) ||

          !hex(d.checkedDigest) ||

          d.checkedDigest !==
            d.candidateDigest ||

          id !== hash(
            JSON.stringify([
              mode,
              d.owner,
              d.project,
              d.job,
              d.sourceReceipt
            ])
          )
        ) {
          return false;
        }

        const {
          owner,
          project,
          job,
          candidateId,
          checkedDigest: digest
        } = d;

        /* ====================================
           CREATE UNIQUE DELIVERY RECEIPT
           ==================================== */

        const receipt = deliveryReceipt(
          id,
          candidateId,
          digest
        );

        const ref = db.doc(
          "coreDemoDeployments/" + receipt
        );

        /* Prevent duplicate delivery */

        const [
          slot,
          ledger
        ] = await tx.getAll(
          ref,

          db.doc(
            "coreWebsiteDeliveries/" + id
          )
        );

        if (
          slot.exists ||
          ledger.exists
        ) {
          return false;
        }

        /* ====================================
           VERIFY CURRENT CUSTOMER ACCESS
           ==================================== */

        const current =
          await websiteRevisionAccess(
            db,
            tx,
            job,
            owner
          );

        if (
          !current ||

          current.mode !== mode ||

          current.project !== project ||

          current.receipt !== d.sourceReceipt ||

          current.reviewId !== id ||

          current.used >= current.limit ||

          current.used + 1 !== d.round
        ) {
          return false;
        }

        /* ====================================
           VERIFY ORIGINAL CUSTOMER REQUEST
           ==================================== */

        const review = await tx.get(
          db.doc(
            "coreWebsiteReviews/" + id
          )
        );

        const notes = review.get("notes");

        if (
          review.get("state") !==
            "changes_requested" ||

          [
            "owner",
            "job",
            "project",
            "mode"
          ].some(
            (k) => review.get(k) !== d[k]
          ) ||

          review.get("receipt") !==
            d.sourceReceipt ||

          typeof notes !== "string" ||

          !notes.trim() ||

          notes.length > 3000 ||

          hash(notes) !== d.notesHash ||

          (
            current.unpaid &&
            (
              review.get("previewDigest") !==
                current.account.get("digest") ||

              review.get("previewVersion") !==
                current.account.get("version") ||

              review.get("requestedRound") !==
                d.round
            )
          )
        ) {
          return false;
        }

        /* ====================================
           REGISTER REVISION FOR HOSTING
           ==================================== */

        const now = Date.now();

        tx.create(ref, {
          owner,

          project,

          job,

          mode,

          receipt,

          candidateId,

          digest,

          revisionId: id,

          status: "verified",

          verifiedAt: now,

          updated: now,

          hostAttempts: 0
        });

        /*
         * Registration does not deduct
         * a customer revision round.
         *
         * Deduction occurs after successful
         * website activation.
         */

        return true;
      }
    );

    cursor.set(mode, item);

    if (added) {
      return true;
    }
  }

  if (page.docs.length < 8) {
    cursor.delete(mode);
  }

  return false;
}

/* ==========================================
   RECONSTRUCT APPROVED WEBSITE REVISION
   ========================================== */

export async function loadRevision(
  db,
  slot,
  image,
  unpack
) {
  const {
    revisionId: id,
    candidateId,
    digest,
    receipt
  } = slot;

  /* Verify release identity */

  if (
    !hex(id) ||

    !key(candidateId) ||

    !hex(digest) ||

    deliveryReceipt(
      id,
      candidateId,
      digest
    ) !== receipt
  ) {
    throw Error("Invalid revision");
  }

  const ref = db.doc(
    "coreWebsiteRevisions/" + id
  );

  const d = (
    await ref.get()
  ).data();

  /* ========================================
     VERIFY APPROVED OR DELIVERED VERSION
     ======================================== */

  if (
    !d ||

    !key(d.qualityRun) ||

    d.reviewId !== id ||

    d.candidateId !== candidateId ||

    d.checkedDigest !== digest ||

    d.candidateDigest !== digest ||

    !(
      d.status === "quality_passed" ||

      (
        d.status === "delivered" &&
        d.deliveredReceipt === receipt
      )
    )
  ) {
    throw Error("Stale revision");
  }

  /* ========================================
     RETRIEVE SOURCE AND QUALITY RESULTS
     ======================================== */

  const candidate = ref
    .collection("candidates")
    .doc(candidateId);

  const [
    source,
    quality
  ] = await db.getAll(
    candidate,

    ref
      .collection("qualityRuns")
      .doc(d.qualityRun)
  );

  const c = source.data();

  const q = quality.data();

  /* ========================================
     VERIFY SOURCE AND TESTING ENVIRONMENT
     ======================================== */

  if (
    !c ||

    !q ||

    q.outcome !== "passed" ||

    q.image !== image ||

    q.mode !== slot.mode ||

    q.candidateId !== candidateId ||

    q.digest !== digest ||

    c.digest !== digest ||

    q.base !== c.base ||

    [
      "owner",
      "project",
      "job",
      "mode"
    ].some(
      (field) =>
        d[field] !== slot[field] ||
        c[field] !== slot[field]
    ) ||

    [
      "sourceReceipt",
      "planningRun",
      "notesHash",
      "round"
    ].some(
      (field) => c[field] !== d[field]
    ) ||

    !Number.isInteger(c.count) ||

    c.count < 1 ||

    c.count > 20
  ) {
    throw Error("Unverified source");
  }

  /* ========================================
     RETRIEVE WEBSITE SOURCE CHUNKS
     ======================================== */

  const chunks = await db.getAll(
    ...Array.from(
      {
        length: c.count
      },

      (_, i) =>
        candidate
          .collection("chunks")
          .doc(String(i))
    )
  );

  /* Reuse existing source validation */

  if (!unpack) {
    unpack = (
      await import(
        "./websiteRevisionChecks.mjs"
      )
    ).unpackCandidate;
  }

  /* ========================================
     RETURN VERIFIED WEBSITE PACKAGE
     ======================================== */

  return {
    base: c.base,

    digest,

    files: unpack(
      c,
      chunks
    )
  };
}
