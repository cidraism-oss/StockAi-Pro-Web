import "server-only";

import {
  FieldPath,
  type Firestore
} from "firebase-admin/firestore";

import {
  enabled,
  validId
} from "./engineQueue";

import {
  safeId
} from "./projectFinance";

const size = 20;

export async function queueWebsiteDemos(
  db: Firestore
) {
  const cursor = db.doc(
    "coreWorkerState/websiteDemos"
  );

  const queue = db.collection(
    "coreDemoDeployments"
  );

  return db.runTransaction(
    async tx => {
      const [
        state,
        flags,
        platform
      ] = await tx.getAll(
        cursor,

        db.doc(
          "settings/coreEngines"
        ),

        db.doc(
          "settings/platform"
        )
      );

      if (
        !enabled(
          flags.data() ?? {},
          "website"
        ) ||

        platform.get(
          "maintenance"
        ) === true ||

        platform.get(
          "demosPaused"
        ) === true
      ) {
        return {
          paused: true,
          queued: 0
        };
      }

      const after =
        state.get("after");

      const jobs = db
        .collection(
          "coreBuildJobs"
        )
        .where(
          "status",
          "==",
          "completed"
        )
        .orderBy(
          FieldPath.documentId()
        );

      const page = await tx.get(
        (
          after
            ? jobs.startAfter(after)
            : jobs
        ).limit(size)
      );

      const pending = [];

      let skipped = 0;

      let invalid = 0;

      for (const job of page.docs) {
        const id = job.id;

        const s = job.get(
          "scope"
        );

        const receipt = job.get(
          "workflow.receipts.packageDemo"
        );

        if (
          job.get("engine") !==
            "website" ||

          s?.delivery !== "demo"
        ) {
          skipped++;
          continue;
        }

        if (
          !validId(id) ||

          s.quoteId !== id ||

          !safeId(s.owner) ||

          !safeId(s.project) ||

          ![
            "test",
            "live"
          ].includes(s.mode) ||

          s.voice !== true ||

          s.assistant !== true ||

          typeof receipt !==
            "string" ||

          !/^package-v1-[a-f0-9]{64}$/.test(
            receipt
          )
        ) {
          invalid++;
          continue;
        }

        const ref = queue.doc(
          receipt
        );

        const [
          existing,
          task
        ] = await tx.getAll(
          ref,

          job.ref
            .collection("tasks")
            .doc("packageDemo")
        );

        if (
          task.get("status") !==
            "completed" ||

          task.get("operation") !==
            id + ":packageDemo" ||

          task.get("receipt") !==
            receipt
        ) {
          invalid++;
          continue;
        }

        if (existing.exists) {
          if (
            existing.get("job") !==
              id ||

            existing.get("owner") !==
              s.owner ||

            existing.get("project") !==
              s.project ||

            existing.get("mode") !==
              s.mode ||

            existing.get("receipt") !==
              receipt
          ) {
            invalid++;
          } else {
            skipped++;
          }

          continue;
        }

        pending.push({
          job: id,

          owner: s.owner,

          project: s.project,

          mode: s.mode,

          receipt
        });
      }

      const now = Date.now();

      const seen = new Set<string>();

      for (const item of pending) {
        if (
          seen.has(item.receipt)
        ) {
          invalid++;
          continue;
        }

        seen.add(item.receipt);

        tx.create(
          queue.doc(item.receipt),
          {
            ...item,

            status: "queued",

            attempts: 0,

            created: now,

            updated: now
          }
        );
      }

      const result = {
        paused: false,

        scanned: page.size,

        queued: seen.size,

        skipped,

        invalid,

        wrapped: page.size < size
      };

      tx.set(
        cursor,
        {
          ...result,

          at: now,

          after: result.wrapped
            ? ""
            : page.docs[size - 1].id
        }
      );

      return result;
    }
  );
}
