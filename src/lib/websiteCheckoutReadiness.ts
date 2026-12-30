import "server-only";

import {
  approvedBrief
} from "./websiteProviderScope";

import type {
  Firestore,
  Transaction
} from "firebase-admin/firestore";

import {
  hash
} from "./previewAccess.mjs";

import {
  verifySource
} from "./releaseSource.mjs";

import {
  productionPlan
} from "./productionPlan";

import {
  convertWebsiteSource
} from "./convertWebsiteSource";

import {
  Blocked
} from "./uploadShield";

/* ==========================================
   WEBSITE CHECKOUT READINESS
   ========================================== */

type Approval = {
  job: string;
  owner: string;
  project: string;
  receipt: string;
  digest: string;
  domain: string;
  round: number;
};

function requireReady(
  ok: unknown
): asserts ok {
  if (!ok) {
    throw new Blocked(
      "We couldn’t confirm the approved website files. Contact support before paying.",

      409
    );
  }
}

export async function checkWebsiteCheckout(
  db: Firestore,
  tx: Transaction,
  approval: Approval
) {
  const {
    job,
    owner,
    project,
    receipt,
    digest,
    domain,
    round
  } = approval;

  const build = db.doc(
    "coreBuildJobs/" + job
  );

  const artifacts = build.collection(
    "artifacts"
  );

  const [
    row,
    architecture,
    deployment
  ] = await tx.getAll(
    build,

    artifacts.doc("architecture-v1"),

    db.doc(
      "coreDemoDeployments/" + receipt
    )
  );

  const b = row.data();

  const a = architecture.data();

  const d = deployment.data();

  const receipts =
    b?.workflow?.receipts;

  const original =
    receipts?.packageDemo;

  /* ========================================
     VERIFY ORIGINAL WEBSITE APPROVAL
     ======================================== */

  requireReady(
    b &&
    a &&
    d &&
    receipts &&

    b.status === "completed" &&

    b.engine === "website" &&

    b.previewDigest === digest &&

    b.finance === null &&

    b.scope?.owner === owner &&

    b.scope.project === project &&

    b.scope.mode === "live" &&

    b.scope.quoteId === job &&

    b.scope.delivery === "demo" &&

    typeof original === "string" &&

    /^package-v1-[a-f0-9]{64}$/.test(
      original
    ) &&

    (
      b.previewReceipt ??
      original
    ) === receipt &&

    a.quoteId === job &&

    a.owner === owner &&

    a.project === project &&

    a.mode === "live" &&

    /^[a-f0-9]{64}$/.test(
      a.digest
    ) &&

    receipts.design ===
      "architecture-v1-" + a.digest &&

    a.design?.domain === domain &&

    d.owner === owner &&

    d.project === project &&

    d.job === job &&

    d.mode === "live" &&

    d.receipt === receipt
  );

  let ref = artifacts.doc(
    "package-v1"
  );

  let expected = receipts.tests;

  const revised =
    receipt !== original;

  /* ========================================
     VERIFY APPROVED WEBSITE REVISION
     ======================================== */

  if (revised) {
    const rid = d.revisionId;

    const candidate = d.candidateId;

    requireReady(
      round > 0 &&

      typeof rid === "string" &&

      /^[a-f0-9]{64}$/.test(rid) &&

      typeof candidate === "string" &&

      /^[\w-]{1,128}$/.test(candidate) &&

      receipt ===
        "package-v1-" +
        hash(
          JSON.stringify([
            "revision-v1",
            rid,
            candidate,
            d.digest
          ])
        )
    );

    const revision = db.doc(
      "coreWebsiteRevisions/" + rid
    );

    const [
      record,
      delivery
    ] = await tx.getAll(
      revision,

      db.doc(
        "coreWebsiteDeliveries/" + rid
      )
    );

    const r = record.data();

    requireReady(
      r &&

      r.status === "delivered" &&

      r.deliveredReceipt === receipt &&

      r.candidateId === candidate &&

      r.checkedDigest === d.digest &&

      r.candidateDigest === d.digest &&

      r.mode === "live" &&

      r.job === job &&

      r.owner === owner &&

      r.project === project &&

      typeof r.qualityRun === "string" &&

      /^[\w-]{1,128}$/.test(
        r.qualityRun
      ) &&

      delivery.get("round") === round &&

      [
        "owner",
        "job",
        "project",
        "mode",
        "receipt",
        "candidateId",
        "digest"
      ].every(
        k => delivery.get(k) === d[k]
      )
    );

    /* VERIFY REVISION QUALITY TESTS */

    const q = (
      await tx.get(
        revision
          .collection("qualityRuns")
          .doc(r.qualityRun)
      )
    ).data();

    requireReady(
      q &&

      q.outcome === "passed" &&

      q.mode === "live" &&

      q.candidateId === candidate &&

      q.digest === d.digest &&

      q.base === receipts.generate
    );

    ref = revision
      .collection("candidates")
      .doc(candidate);

    expected =
      "checked-v1-" + q.digest;

  } else {
    requireReady(
      round === 0 &&
      d.revisionId === undefined
    );
  }

  /* ========================================
     RETRIEVE APPROVED SOURCE PACKAGE
     ======================================== */

  const s = (
    await tx.get(ref)
  ).data();

  requireReady(
    s &&

    s.owner === owner &&

    s.project === project &&

    s.mode === "live" &&

    (
      revised
        ? s.job === job
        : s.receipt === receipt
    ) &&

    s.base === receipts.generate &&

    expected ===
      "checked-v1-" + s.digest &&

    Number.isInteger(s.count) &&

    s.count >= 1 &&

    s.count <= 20
  );

  const parts = await tx.getAll(
    ...Array.from(
      {
        length: s.count
      },

      (_, i) =>
        ref.collection("chunks")
          .doc(String(i))
    )
  );

  const chunks = parts.map(
    part => part.get("data")
  );

  try {
    /* VERIFY APPROVED SOURCE INTEGRITY */

    const entries = verifySource(
      s,
      chunks,
      !revised
    );

    const source = {
      ...s,

      job,

      receipt,

      entries,

      format: "approved-source-v1"
    };

    /* RECONSTRUCT PRODUCTION PLAN */

    const plan = productionPlan(
      source,

      chunks,

      a.design,

      process.env
    );

    /* UNRESOLVED EXTERNAL SERVICES */

    if (
      plan.finance.length ||
      plan.integrations.length
    ) {
      throw new Blocked(
        "Financial features or external services need review. Contact support before paying.",

        409
      );
    }

    /* UNRESOLVED DEMONSTRATION CODE */

    if (plan.changes.length) {
      throw new Blocked(
        "The preview still contains demonstration features. Contact support before paying.",

        409
      );
    }

    /* REQUIRED PLATFORM SETTINGS */

    if (plan.missingSettings.length) {
      throw new Blocked(
        "Website hosting setup is incomplete. Please contact support before paying.",

        503
      );
    }

    /* ======================================
       VERIFY PLATFORM-MANAGED SERVICES
       ====================================== */

    const managed =
      plan.managedServices ?? [];

    if (managed.length) {
      requireReady(
        Number.isSafeInteger(
          a.design.version
        ) &&
        a.design.version > 0
      );

      const brief = (
        await tx.get(
          db.collection("customers")
            .doc(owner)
            .collection("interviews")
            .doc("scope")
            .collection("versions")
            .doc(
              String(a.design.version)
            )
        )
      ).data();

      requireReady(
        brief &&

        brief.fingerprint ===
          a.design.fingerprint &&

        brief.version ===
          a.design.version &&

        managed.every(
          id =>
            (
              id === "email" ||
              id === "payments"
            ) &&
            approvedBrief(id, brief)
        )
      );

      /* ====================================
         VERIFIED RESEND SENDER
         ==================================== */

      if (managed.includes("email")) {
        const review = (
          await tx.get(
            db.doc(
              "coreWebsiteIntegrationReviews/" +
              job
            )
          )
        ).data();

        const from =
          process.env.RESEND_FROM
            ?.trim() || "";

        const mailbox =
          from.match(
            /^[^<>\r\n]*<([^<>]+)>$/
          )?.[1] || from;

        const sender = mailbox
          .match(
            /^[^\s@,;<>]+@([a-z0-9.-]+\.[a-z]{2,})$/i
          )?.[1]
          ?.toLowerCase();

        const check =
          review?.senderCheck;

        if (
          !sender ||

          /[\r\n]/.test(from) ||

          !review ||

          review.owner !== owner ||

          review.project !== project ||

          review.job !== job ||

          review.digest !== a.digest ||

          review.states?.email !==
            "testing" ||

          check?.passed !== true ||

          check.domain !== sender ||

          !Number.isSafeInteger(
            check.checkedAt
          ) ||

          check.checkedAt > Date.now() ||

          Date.now() -
            check.checkedAt >
            86400000
        ) {
          throw new Blocked(
            "Ask support to recheck the enquiry sender for this design before paying.",

            409
          );
        }
      }
    }

    /* ======================================
       TRIAL PRODUCTION CONVERSION
       ====================================== */

    convertWebsiteSource(
      source,

      chunks,

      a.design.screens,

      original
    );

  } catch (error) {
    if (error instanceof Blocked) {
      throw error;
    }

    throw new Blocked(
      "The approved website needs a production review before payment.",

      409
    );
  }
}
