import {
  checkRepair
} from "./paidRepairCheck.mjs";

import {
  randomUUID
} from "node:crypto";

import {
  buildAccess
} from "./paidBuildAccess.mjs";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   PAID BUILD AND AUTOMATED REPAIR WORKER
   ========================================== */

/* ==========================================
   VALIDATE ISOLATED BUILD RESULTS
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
   PROCESS NEXT PAID WEBSITE CANDIDATE
   ========================================== */

export async function checkPaid(
  db,

  image,

  signal,

  api,

  access = buildAccess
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
     CLAIM DEVELOPMENT JOB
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
         RECOVER EXPIRED PROCESSING LEASES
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
     CONFIRM WORKER LEASE OWNERSHIP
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

  let details = {
    issues:
      [],

    repair:
      null
  };

  try {
    /* ======================================
       LOAD VERIFIED DEVELOPMENT SOURCE
       ====================================== */

    const read = () =>
      db.runTransaction(
        async tx => {
          const row =
            await current(tx);

          const files =
            await access(
              db,

              tx,

              row,

              api
            );

          const plan =
            await tx.get(
              db.doc(
                "paidRevisionPlans/" +
                row.id
              )
            );

          return {
            files,

            targets:
              plan.get("targets")
          };
        }
      );

    const {
      files
    } = await read();

    /* ======================================
       LIMIT PROCESSING TIME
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
       EXECUTE INITIAL ISOLATED BUILD
       ====================================== */

    const runner =
      api.isolatedCheck(
        image,

        claim.base
      );

    const result =
      await runner({
        files,

        digest:
          claim.digest,

        signal:
          stop
      });

    stop.throwIfAborted();

    state = verdict(
      result,

      claim.digest
    );

    reason =
      "result";

    /* ======================================
       ATTEMPT AUTOMATED SOURCE REPAIR
       ====================================== */

    if (
      state === "checks_failed"
    ) {
      const fresh =
        await read();

      reason =
        "runner";

      const outcome =
        await checkRepair(
          fresh.files,

          fresh.targets,

          result.errors,

          claim.base,

          runner,

          stop
        );

      state =
        outcome.state;

      details = {
        issues:
          outcome.issues,

        repair:
          outcome.repair ?? null
      };

      reason =
        outcome.repair

          ? "repair_checked"

          : "compiler";
    }
  } catch {
    signal.throwIfAborted();

    state =
      reason === "runner" &&

      claim.attempts < 3

        ? "pending_build"

        : "review";
  }

  /* ========================================
     SAVE AUTOMATED DEVELOPMENT RESULTS
     ======================================== */

  return db.runTransaction(
    async tx => {
      const row =
        await current(tx);

      /* ====================================
         REVALIDATE APPROVED SOURCE
         ==================================== */

      if (
        state === "checks_passed" ||

        state === "repair_review"
      ) {
        await access(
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

      /* ====================================
         STORE DIAGNOSTICS AND REPAIR RESULTS
         ==================================== */

      tx.update(
        row.ref,

        {
          state,

          reason,

          ...details,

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
