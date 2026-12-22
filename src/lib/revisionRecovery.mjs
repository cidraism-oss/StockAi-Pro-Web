import {
  access,
  hash
} from "./previewAccess.mjs";

/* ==========================================
   STOCKAI CORE
   WEBSITE REVISION RECOVERY MANAGEMENT
   ========================================== */

const hex = value =>
  typeof value === "string" &&

  /^[a-f0-9]{64}$/.test(value);

const key = value =>
  typeof value === "string" &&

  /^[\w-]{1,128}$/.test(value) &&

  !/^__.*__$/.test(value);

/* ==========================================
   AUTHORISED WEBSITE HOSTING RECOVERY

   Permits one additional hosting attempt
   after the automatic retry allowance
   has been exhausted.

   No new AI generation is authorised.
   ========================================== */

export async function retryRelease(
  db,
  input,
  uid
) {
  const {
    mode,
    receipt,
    updated,
    reason
  } = input;

  /* ========================================
     VALIDATE RECOVERY REQUEST
     ======================================== */

  if (
    !["test", "live"].includes(mode) ||

    !key(uid) ||

    typeof receipt !== "string" ||

    !/^package-v1-[a-f0-9]{64}$/.test(
      receipt
    ) ||

    !Number.isSafeInteger(updated) ||

    typeof reason !== "string" ||

    !reason.trim() ||

    reason.length > 500
  ) {
    return "invalid";
  }

  const ref = db.doc(
    "coreDemoDeployments/" + receipt
  );

  /* PERMANENT RECOVERY DECISION RECORD */

  const audit = ref
    .collection("recoveryDecisions")
    .doc("extra-host-attempt");

  /* ========================================
     TRANSACTIONAL RECOVERY AUTHORISATION
     ======================================== */

  return db.runTransaction(
    async tx => {
      const [
        row,
        prior
      ] = await tx.getAll(
        ref,
        audit
      );

      const s = row.data();

      /* PREVENT REPEATED MANUAL RETRIES */

      if (prior.exists) {
        return "already_used";
      }

      /* ====================================
         CONFIRM AUTOMATIC RETRIES EXHAUSTED
         ==================================== */

      if (
        !s ||

        s.mode !== mode ||

        s.receipt !== receipt ||

        s.status !== "hosting_failed" ||

        s.updated !== updated ||

        s.hostAttempts !== 3 ||

        s.lease != null ||

        s.leaseUntil != null ||

        ![
          "Preview launch or health check failed",

          "Invalid deployment or hosting retry limit"
        ].includes(s.reason)
      ) {
        return "ineligible";
      }

      const {
        revisionId: id,
        candidateId,
        digest,
        owner,
        job,
        project
      } = s;

      /* ====================================
         VERIFY WEBSITE RELEASE IDENTITY
         ==================================== */

      if (
        !hex(id) ||

        !hex(digest) ||

        ![
          candidateId,
          owner,
          job,
          project
        ].every(key) ||

        receipt !==
          "package-v1-" +
          hash(
            JSON.stringify([
              "revision-v1",

              id,

              candidateId,

              digest
            ])
          )
      ) {
        return "invalid_release";
      }

      /* ====================================
         RETRIEVE ORIGINAL REVISION RECORD
         ==================================== */

      const revision = db.doc(
        "coreWebsiteRevisions/" + id
      );

      const [
        record,
        ledger
      ] = await tx.getAll(
        revision,

        db.doc(
          "coreWebsiteDeliveries/" + id
        )
      );

      const d = record.data();

      /* ====================================
         VERIFY APPROVED WEBSITE SOURCE
         ==================================== */

      if (
        !d ||

        d.reviewId !== id ||

        !key(d.qualityRun) ||

        d.repairPending ||

        d.checkedDigest !== digest ||

        d.candidateDigest !== digest ||

        [
          "mode",
          "owner",
          "job",
          "project",
          "candidateId"
        ].some(
          field =>
            d[field] !== s[field]
        ) ||

        id !== hash(
          JSON.stringify([
            mode,

            owner,

            project,

            job,

            d.sourceReceipt
          ])
        )
      ) {
        return "revision_changed";
      }

      /* ====================================
         VERIFY PREVIOUS QUALITY APPROVAL
         ==================================== */

      const q = (
        await tx.get(
          revision
            .collection("qualityRuns")
            .doc(d.qualityRun)
        )
      ).data();

      if (
        !q ||

        q.outcome !== "passed" ||

        q.mode !== mode ||

        q.candidateId !== candidateId ||

        q.digest !== digest
      ) {
        return "quality_changed";
      }

      /* ====================================
         CONFIRM CURRENT CUSTOMER AUTHORITY
         ==================================== */

      const active = await access(
        db,
        tx,
        job,
        owner
      );

      if (
        !active ||

        active.mode !== mode ||

        active.project !== project
      ) {
        return "blocked";
      }

      /* ====================================
         PROTECT CURRENT WEBSITE VERSION
         ==================================== */

      if (
        d.status === "quality_passed"
      ) {
        /*
          The new revision has not yet been
          delivered. Preserve the previous
          approved website until activation.
        */

        if (
          ledger.exists ||

          active.receipt !==
            d.sourceReceipt
        ) {
          return "stale";
        }

      } else if (
        d.status !== "delivered" ||

        !ledger.exists ||

        active.receipt !== receipt ||

        d.deliveredReceipt !== receipt ||

        ledger.get("receipt") !== receipt
      ) {
        return "stale";
      }

      /* ====================================
         RECORD SUPER ADMIN AUTHORISATION
         ==================================== */

      const now = Date.now();

      tx.create(
        audit,
        {
          uid,

          mode,

          receipt,

          revisionId: id,

          reason: reason.trim(),

          previousReason: s.reason,

          failedAt: updated,

          created: now
        }
      );

      /* ====================================
         AUTHORISE ONE ADDITIONAL ATTEMPT

         The hosting worker increments the
         attempt count when claiming work.
         ==================================== */

      tx.update(
        ref,
        {
          status: "verified",

          hostAttempts: 2,

          verifiedAt: now,

          updated: now,

          lease: null,

          leaseUntil: null,

          expires: null,

          reason: null
        }
      );

      return "queued";
    }
  );
}
