import {
  randomUUID
} from "node:crypto";

import {
  buildAccess
} from "./paidBuildAccess.mjs";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   AUTOMATED PAID REVISION BUILD CHECKS
   ========================================== */

/* ==========================================
   VALIDATE ISOLATED TEST RESULTS
   ========================================== */

export function verdict(
  result,

  digest
) {
  if (
    result?.digest !== digest ||

    !Array.isArray(result.errors)
  ) {
    return "review";
  }

  if (
    result.passed === true &&

    result.errors.length === 0
  ) {
    return "checks_passed";
  }

  if (
    result.passed === false &&

    result.errors.length
  ) {
    return "checks_failed";
  }

  return "review";
}

/* ==========================================
   PROCESS NEXT WEBSITE CANDIDATE
   ========================================== */

export async function checkPaid(
  db,

  image,

  signal,

  api
) {
  signal.throwIfAborted();

  if (
    !/^[a-f0-9]{64}$/.test(image)
  ) {
    throw Error(
      "Invalid image"
    );
  }

  const token =
    randomUUID();

  const jobs =
    db.collection(
      "paidRevisionCandidates"
    );

  /* ========================================
     CLAIM A SINGLE DEVELOPMENT JOB
     ======================================== */

  const claim = await db.runTransaction(
    async tx => {
      const [
        flags,

        platform
      ] = await tx.getAll(
        db.doc(
          "settings/coreEngines"
        ),

        db.doc(
          "settings/platform"
        )
      );

      if (
        !platform.exists ||

        platform.get("maintenance") ||

        flags.get("core") !== true ||

        flags.get("website") !== true
      ) {
        return null;
      }

      /* ====================================
         RECOVER INTERRUPTED WORKER JOBS
         ==================================== */

      const expired = await tx.get(
        jobs
          .where(
            "state",

            "==",

            "checking"
          )
          .where(
            "leaseUntil",

            "<=",

            Date.now()
          )
          .limit(1)
      );

      const row =
        expired.docs[0] ??

        (
          await tx.get(
            jobs
              .where(
                "state",

                "==",

                "pending_build"
              )
              .limit(1)
          )
        ).docs[0];

      if (!row) {
        return null;
      }

      const attempts =
        row.get("attempts") ?? 0;

      /* ====================================
         LIMIT REPEATED PROCESSING FAILURES
         ==================================== */

      if (
        !Number.isInteger(attempts) ||

        attempts < 0 ||

        attempts >= 3
      ) {
        tx.update(
          row.ref,

          {
            state:
              "review",

            reason:
              "retry_limit",

            token:
              null,

            leaseUntil:
              0
          }
        );

        return null;
      }

      /* ====================================
         RESERVE TEN-MINUTE WORKER LEASE
         ==================================== */

      const until =
        Date.now() + 600000;

      tx.update(
        row.ref,

        {
          state:
            "checking",

          attempts:
            attempts + 1,

          token,

          leaseUntil:
            until
        }
      );

      return {
        ref:
          row.ref,

        attempts:
          attempts + 1,

        until,

        digest:
          row.get("digest"),

        base:
          row.get("base")
      };
    }
  );

  if (!claim) {
    return {
      state:
        "idle"
    };
  }

  /* ========================================
     VERIFY ACTIVE WORKER OWNERSHIP
     ======================================== */

  const current = async tx => {
    const row =
      await tx.get(claim.ref);

    if (
      row.get("state") !== "checking" ||

      row.get("token") !== token ||

      row.get("leaseUntil") !==
        claim.until ||

      Date.now() >= claim.until ||

      row.get("digest") !==
        claim.digest ||

      row.get("base") !==
        claim.base
    ) {
      throw Error(
        "Lost lease"
      );
    }

    return row;
  };

  let state =
    "review";

  let reason =
    "validation";

  try {
    /* ======================================
       LOAD AND VERIFY WEBSITE CANDIDATE
       ====================================== */

    const files =
      await db.runTransaction(
        async tx =>
          buildAccess(
            db,

            tx,

            await current(tx),

            api
          )
      );

    /* ======================================
       LIMIT ISOLATED PROCESSING TIME
       ====================================== */

    const stop = AbortSignal.any([
      signal,

      AbortSignal.timeout(
        480000
      )
    ]);

    stop.throwIfAborted();

    reason =
      "runner";

    /* ======================================
       EXECUTE ISOLATED WEBSITE TESTS
       ====================================== */

    const result =
      await api.isolatedCheck(
        image,

        claim.base
      )({
        files,

        digest:
          claim.digest,

        signal:
          stop
      });

    stop.throwIfAborted();

    /* ======================================
       EVALUATE AUTOMATED TEST RESULTS
       ====================================== */

    state = verdict(
      result,

      claim.digest
    );

    reason =
      "result";
  } catch {
    signal.throwIfAborted();

    if (
      reason === "runner" &&

      claim.attempts < 3
    ) {
      state =
        "pending_build";
    }
  }

  /* ========================================
     SAVE VERIFIED TEST RESULTS
     ======================================== */

  return db.runTransaction(
    async tx => {
      const row =
        await current(tx);

      /* RECHECK AUTHORITY BEFORE PASSING */

      if (
        state === "checks_passed"
      ) {
        await buildAccess(
          db,

          tx,

          row,

          api
        );
      }

      signal.throwIfAborted();

      if (
        Date.now() >= claim.until
      ) {
        throw Error(
          "Expired lease"
        );
      }

      tx.update(
        row.ref,

        {
          state,

          reason,

          token:
            null,

          leaseUntil:
            0,

          checkedAt:
            Date.now(),

          checkedDigest:
            claim.digest,

          image,

          executionAuthorised:
            false,

          deploymentAuthorised:
            false
        }
      );

      return {
        state
      };
    }
  );
}
