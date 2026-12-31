import "server-only";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  access,
  hash
} from "./previewAccess.mjs";

import {
  verifySource
} from "./releaseSource.mjs";

export async function prepareWebsiteRelease(
  db: Firestore,
  id: string
) {
  if (!/^[a-f0-9]{64}$/.test(id)) {
    return "skipped";
  }

  const review = db.doc(
    "coreWebsiteReviews/" + id
  );

  const release = db.doc(
    "coreWebsiteReleases/" + id
  );

  const task = db.doc(
    "coreWebsitePublishQueue/" + id
  );

  return db.runTransaction(async tx => {
    const [
      decision,
      prior,
      queued
    ] = await tx.getAll(
      review,
      release,
      task
    );

    if (prior.exists || queued.exists) {
      if (
        !prior.exists ||
        !queued.exists ||
        prior.get("reviewId") !== id ||
        prior.get("format") !== "approved-source-v1" ||

        [
          "reviewId",
          "owner",
          "project",
          "job",
          "receipt",
          "mode",
          "base",
          "digest",
          "approvedAt",
          "createdAt"
        ].some(
          k => queued.get(k) !== prior.get(k)
        )
      ) {
        throw Error("Inconsistent release");
      }

      return "existing";
    }

    const d = decision.data();

    if (
      !d ||
      d.mode !== "live" ||
      d.state !== "approved" ||
      !Number.isSafeInteger(d.createdAt) ||
      !/^[a-f0-9]{40}$/.test(d.session) ||

      id !== hash(
        JSON.stringify([
          "live",
          d.owner,
          d.project,
          d.job,
          d.receipt
        ])
      )
    ) {
      return "skipped";
    }

    const {
      owner,
      project,
      job,
      receipt
    } = d;

    const p = await access(
      db,
      tx,
      job,
      owner
    );

    if (
      !p ||
      p.mode !== "live" ||
      p.receipt !== receipt ||
      p.project !== project
    ) {
      return "blocked";
    }

    const build = db.doc(
      "coreBuildJobs/" + job
    );

    const [
      b,
      agreement,
      purchase
    ] = await tx.getAll(
      build,

      db.doc(
        "coreAgreements/" + job
      ),

      db.doc(
        "appBuilderPurchases/" + project
      )
    );

    if (
      agreement.get("paymentStatus") !== "verified" ||
      purchase.get("mode") !== "live" ||
      purchase.get("status") !== "paid" ||
      purchase.get("ownerUid") !== owner ||
      purchase.get("quoteId") !== job ||
      purchase.get("reviewId") !== id ||
      purchase.get("approvedReceipt") !== receipt ||
      agreement.get("approval.reviewId") !== id ||
      agreement.get("approval.receipt") !== receipt ||

      agreement.get("paymentReference") !==
        purchase.get("paymentReference") ||

      b.get("approvedReviewId") !== id
    ) {
      return "blocked";
    }

    const original =
      receipt ===
      b.get("workflow.receipts.packageDemo");

    let sourceRef = build
      .collection("artifacts")
      .doc("package-v1");

    let expected =
      b.get("workflow.receipts.tests");

    if (!original) {
      const rid = p.row.get("revisionId");

      const candidate =
        p.row.get("candidateId");

      const ref = db.doc(
        "coreWebsiteRevisions/" + rid
      );

      const r = (
        await tx.get(ref)
      ).data();

      if (
        !r ||
        r.status !== "delivered" ||
        r.deliveredReceipt !== receipt ||
        r.candidateId !== candidate ||
        r.checkedDigest !== p.row.get("digest") ||
        r.candidateDigest !== r.checkedDigest ||
        r.mode !== "live" ||
        r.job !== job ||
        r.owner !== owner ||
        r.project !== project ||
        typeof r.qualityRun !== "string" ||
        !/^[\w-]{1,128}$/.test(r.qualityRun)
      ) {
        return "blocked";
      }

      const q = (
        await tx.get(
          ref.collection("qualityRuns")
            .doc(r.qualityRun)
        )
      ).data();

      if (
        !q ||
        q.outcome !== "passed" ||
        q.mode !== "live" ||
        q.candidateId !== candidate ||
        q.digest !== r.checkedDigest ||
        q.base !==
          b.get("workflow.receipts.generate")
      ) {
        return "blocked";
      }

      expected = "checked-v1-" + q.digest;

      sourceRef = ref
        .collection("candidates")
        .doc(candidate);
    }

    const s = (
      await tx.get(sourceRef)
    ).data();

    if (
      !s ||
      s.owner !== owner ||
      s.project !== project ||
      s.mode !== "live" ||

      (
        original
          ? s.receipt !== receipt
          : s.job !== job
      ) ||

      s.base !== b.get("workflow.receipts.generate") ||
      expected !== "checked-v1-" + s.digest ||
      !Number.isInteger(s.count) ||
      s.count < 1 ||
      s.count > 20
    ) {
      throw Error("Unverified source");
    }

    const parts = await tx.getAll(
      ...Array.from(
        { length: s.count },

        (_, i) =>
          sourceRef
            .collection("chunks")
            .doc(String(i))
      )
    );

    const chunks = parts.map(
      part => part.get("data")
    );

    const entries = verifySource(
      s,
      chunks,
      original
    );

    const common = {
      reviewId: id,
      owner,
      project,
      job,
      receipt,
      mode: "live",
      base: s.base,
      digest: s.digest,
      approvedAt: d.createdAt,
      createdAt: Date.now()
    };

    chunks.forEach((data, i) =>
      tx.create(
        release
          .collection("chunks")
          .doc(String(i)),
        { data }
      )
    );

    tx.create(release, {
      ...common,
      entries,
      bytes: s.bytes,
      count: s.count,
      format: "approved-source-v1"
    });

    tx.create(task, {
      ...common,
      status: "awaiting_production_checks",
      attempts: 0
    });

    return "prepared";
  });
}
