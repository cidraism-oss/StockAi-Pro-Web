import {
  randomUUID
} from "node:crypto";

import {
  setTimeout as wait
} from "node:timers/promises";

import {
  startDemo
} from "./demoHost.mjs";

export const previews = new Map();

export async function hostOne(
  db,
  mode,
  image,
  signal,
  api,
  launch = startDemo
) {
  signal.throwIfAborted();

  if (
    !["test", "live"].includes(mode)
  ) {
    throw Error("Invalid mode");
  }

  const queue = db
    .collection("coreDemoDeployments")
    .where("mode", "==", mode);

  const lease = randomUUID();

  async function paused(tx) {
    const [
      flags,
      platform
    ] = await tx.getAll(
      db.doc("settings/coreEngines"),
      db.doc("settings/platform")
    );

    return (
      !api.enabled(
        flags.data() ?? {},
        "website"
      ) ||

      platform.get("maintenance") ===
        true ||

      platform.get("demosPaused") ===
        true
    );
  }

  const claim = await db.runTransaction(
    async tx => {
      if (await paused(tx)) {
        return "paused";
      }

      const now = Date.now();

      const old = await tx.get(
        queue
          .where(
            "status",
            "in",
            ["starting", "hosting"]
          )
          .where(
            "leaseUntil",
            "<=",
            now
          )
          .orderBy("leaseUntil")
          .limit(1)
      );

      const batch = old.empty
        ? await tx.get(
            queue
              .where(
                "status",
                "==",
                "verified"
              )
              .orderBy("verifiedAt")
              .limit(1)
          )
        : old;

      const row = batch.docs[0];

      if (!row) {
        return "idle";
      }

      const {
        job,
        owner,
        project,
        receipt,
        hostAttempts = 0
      } = row.data();

      if (
        !api.validId(job) ||

        !api.safeId(owner) ||

        !api.safeId(project) ||

        receipt !== row.id ||

        !/^package-v1-[a-f0-9]{64}$/.test(
          row.id
        ) ||

        !Number.isSafeInteger(
          hostAttempts
        ) ||

        hostAttempts < 0 ||

        hostAttempts >= 3
      ) {
        tx.update(
          row.ref,
          {
            status: "hosting_failed",

            updated: now,

            lease: null,

            leaseUntil: null,

            reason:
              "Invalid deployment or hosting retry limit"
          }
        );

        return "hosting_failed";
      }

      const attempt =
        hostAttempts + 1;

      tx.update(
        row.ref,
        {
          status: "starting",

          hostAttempts: attempt,

          lease,

          leaseUntil:
            now + 240000,

          updated: now,

          reason: null
        }
      );

      return {
        ref: row.ref,

        job,

        owner,

        project,

        receipt,

        attempt
      };
    }
  );

  if (
    typeof claim === "string"
  ) {
    return claim;
  }

  const {
    ref,
    job,
    owner,
    project,
    receipt,
    attempt
  } = claim;

  const source = db.doc(
    "coreBuildJobs/" + job
  );

  const link = db.doc(
    "coreProductLinks/" +
      api.productId(job)
  );

  let host;

  let expires = 0;

  async function update(action) {
    return db.runTransaction(
      async tx => {
        const row =
          await tx.get(ref);

        const stopped =
          await paused(tx);

        const [
          build,
          product
        ] = await tx.getAll(
          source,
          link
        );

        const now = Date.now();

        if (
          row.get("lease") !==
            lease ||

          !(
            row.get("leaseUntil") >
            now
          ) ||

          ![
            "starting",
            "hosting"
          ].includes(
            row.get("status")
          ) ||

          row.get("receipt") !==
            receipt ||

          row.get("mode") !==
            mode ||

          row.get("job") !==
            job ||

          row.get("owner") !==
            owner ||

          row.get("project") !==
            project
        ) {
          return "stale";
        }

        const scope =
          build.get("scope");

        const blocked =
          build.get("status") !==
            "completed" ||

          build.get(
            "workflow.receipts.packageDemo"
          ) !== receipt ||

          scope?.owner !== owner ||

          scope.project !== project ||

          scope.mode !== mode ||

          product.get("paused") !==
            false ||

          product.get("owner") !==
            owner ||

          product.get("project") !==
            project ||

          product.get("mode") !==
            mode;

        const common = {
          updated: now,

          lease: null,

          leaseUntil: null,

          expires: null
        };

        if (
          stopped ||
          signal.aborted
        ) {
          tx.update(
            ref,
            {
              ...common,

              status: "verified",

              hostAttempts:
                attempt - 1
            }
          );

          return "paused";
        }

        if (
          blocked ||
          action === "failed"
        ) {
          const status =
            blocked || attempt >= 3
              ? "hosting_failed"
              : "verified";

          tx.update(
            ref,
            {
              ...common,

              status,

              reason: blocked
                ? "Deployment authority changed"
                : "Preview startup or health check failed"
            }
          );

          return status;
        }

        if (now >= expires) {
          tx.update(
            ref,
            {
              ...common,

              status: "expired"
            }
          );

          return "expired";
        }

        tx.update(
          ref,
          {
            status: "hosting",

            updated: now,

            expires,

            leaseUntil: Math.min(
              expires + 30000,
              now + 90000
            )
          }
        );

        return "hosting";
      }
    );
  }

  try {
    const files =
      await api.readDemoPackage(
        db,

        job,

        {
          owner,
          project,
          mode
        },

        receipt
      );

    const manifest = await source
      .collection("artifacts")
      .doc("package-v1")
      .get();

    if (
      manifest.get("receipt") !==
      receipt
    ) {
      throw Error();
    }

    const base =
      manifest.get("base");

    const digest =
      manifest.get("digest");

    if (signal.aborted) {
      return await update("failed");
    }

    const current =
      await ref.get();

    if (
      current.get("lease") !==
        lease ||

      current.get("leaseUntil") <
        Date.now() + 160000
    ) {
      return "stale";
    }

    host = await launch(
      image,

      {
        base,
        digest,
        files
      },

      signal
    );

    expires =
      Date.now() + 1800000;

    while (true) {
      if (host.closed) {
        throw Error();
      }

      const status =
        await update("running");

      if (status !== "hosting") {
        return status;
      }

      previews.set(
        receipt,
        {
          owner,

          project,

          mode,

          lease,

          expires,

          host
        }
      );

      await wait(
        Math.min(
          30000,

          Math.max(
            0,
            expires - Date.now()
          )
        ),

        undefined,

        {
          signal
        }
      );

      if (
        Date.now() >= expires
      ) {
        return await update(
          "running"
        );
      }

      const home =
        await host.page("/");

      if (
        home.status !== 200 ||

        home.type !== "text/html" ||

        !home.body?.length
      ) {
        throw Error();
      }
    }
  } catch {
    return await update("failed");
  } finally {
    if (
      previews.get(receipt)?.lease ===
      lease
    ) {
      previews.delete(receipt);
    }

    host?.close();
  }
}
