import "server-only";

import {
  randomUUID
} from "node:crypto";

import type {
  Firestore,
  Transaction,
  DocumentSnapshot
} from "firebase-admin/firestore";

import {
  templatesReady
} from "../src/lib/componentLibrary";

import {
  enabled,
  validId
} from "../src/lib/engineQueue";

import {
  runNextTask,
  type Handlers
} from "../src/lib/coreTasks";

import {
  configureGeneration,
  runWebsiteStep
} from "../src/lib/generationWorker";

import {
  assembleWebsite
} from "../src/lib/websiteAssembly";

import {
  localAIProvider
} from "../src/lib/localAIProvider";

import {
  AccessDenied
} from "../src/lib/productionAccess";

import {
  checkPreviewWorker,
  isPreviewJob
} from "../src/lib/previewWorkerAccess";

import {
  isolatedHandlers
} from "./isolatedChecks";

type Extensions =
  Required<
    Pick<
      Handlers,
      "assistant" |
      "voice" |
      "packageDemo"
    >
  > &
  Pick<
    Handlers,
    "finance"
  >;

export type Register = (
  db: Firestore,
  id: string,
  token: string
) => Extensions;

type Pool = {
  claim: (
    tx: Transaction,

    job: DocumentSnapshot,

    token: string
  ) => Promise<boolean>;

  renew: (
    id: string,

    token: string,

    release?: boolean
  ) => Promise<boolean>;
};

export async function runWebsiteJob(
  db: Firestore,

  mode: "test" | "live",

  image: string,

  register: Register,

  pool?: Pool
) {
  if (
    (
      mode !== "test" &&
      mode !== "live"
    ) ||

    !/^[a-f0-9]{64}$/.test(image) ||

    typeof register !== "function"
  ) {
    throw Error(
      "Invalid website worker configuration"
    );
  }

  configureGeneration({
    assemble: assembleWebsite,

    local: localAIProvider(db)
  });

  const queue = db
    .collection("coreBuildJobs")

    .where(
      "engine",
      "==",
      "website"
    )

    .where(
      "scope.delivery",
      "==",
      "demo"
    )

    .where(
      "scope.mode",
      "==",
      mode
    )

    .where(
      "status",
      "==",
      "queued"
    )

    .orderBy(
      "updated",
      "asc"
    )

    .limit(1);

  const claim =
    await db.runTransaction(
      async tx => {
        const flags = await tx.get(
          db.doc(
            "settings/coreEngines"
          )
        );

        if (
          !enabled(
            flags.data() ?? {},
            "website"
          ) ||

          (
            pool &&
            flags.get(
              "websiteWorkerPool"
            ) !== true
          )
        ) {
          return {
            state: "disabled"
          } as const;
        }

        const [job] = (
          await tx.get(queue)
        ).docs;

        if (!job) {
          return {
            state: "idle"
          } as const;
        }

        const id = job.id;

        const attempts =
          job.get("attempts");

        const index =
          job.get(
            "workflow.index"
          ) ?? 0;

        const finance = Boolean(
          job.get("finance")
        );

        function hold(
          stage: string
        ) {
          tx.update(
            job.ref,
            {
              status: "held",

              stage,

              updated: Date.now(),

              retryable: false
            }
          );

          return {
            state: "held",
            id
          } as const;
        }

        if (
          !validId(id) ||

          job.get("scope.quoteId") !== id ||

          job.get("scope.assistant") !== true ||

          job.get("scope.voice") !== true ||

          job.get("active") ||

          job.get("token") ||

          job.get("retryAt") ||

          !Number.isSafeInteger(attempts) ||

          attempts < 0 ||

          !Number.isSafeInteger(
            attempts + 1
          ) ||

          !Number.isInteger(index) ||

          index < 0 ||

          index >= (
            finance ? 9 : 8
          ) ||

          (
            job.get("workflow") &&

            job.get(
              "workflow.version"
            ) !== 1
          )
        ) {
          return hold(
            "Review required: queue data"
          );
        }

        if (isPreviewJob(job)) {
          try {
            await checkPreviewWorker(
              db,
              tx,
              job
            );
          } catch (e) {
            if (
              !(e instanceof AccessDenied)
            ) {
              throw e;
            }

            return hold(
              "Preview authorisation required"
            );
          }
        }

        const token = randomUUID();

        const extra = register(
          db,
          id,
          token
        );

        const handlers: Handlers = {
          assistant:
            extra?.assistant,

          voice:
            extra?.voice,

          finance:
            extra?.finance,

          packageDemo:
            extra?.packageDemo,

          ...isolatedHandlers(
            db,
            id,
            token,
            image
          )
        };

        for (
          const key of [
            "assistant",
            "voice",
            "finance",
            "isolation",
            "tests",
            "packageDemo"
          ] as const
        ) {
          if (
            key === "finance" &&
            !finance
          ) {
            continue;
          }

          if (
            typeof handlers[key] !==
              "function"
          ) {
            return {
              state: "unconfigured",
              stage: key
            } as const;
          }
        }

        if (
          index <= 2 &&

          !await templatesReady(
            db,
            tx
          )
        ) {
          return {
            state: "disabled"
          } as const;
        }

        if (pool) {
          if (
            !await pool.claim(
              tx,
              job,
              token
            )
          ) {
            return {
              state: "idle"
            } as const;
          }
        } else {
          tx.update(
            job.ref,

            {
              status: "running",

              token,

              workerId: null,

              attempts: attempts + 1,

              updated: Date.now(),

              stage: "Starting",

              retryable: false,

              workflow:
                job.get("workflow") ?? {
                  version: 1,

                  index: 0,

                  receipts: {}
                }
            }
          );
        }

        return {
          state: "claimed",

          id,

          token,

          handlers,

          index
        } as const;
      }
    );

  if (claim.state !== "claimed") {
    return claim;
  }

  const {
    id,
    token,
    handlers
  } = claim;

  let lost = false;

  let pending:
    | Promise<void>
    | undefined;

  function renew() {
    if (
      pool &&
      !lost &&
      !pending
    ) {
      pending = pool
        .renew(id, token)

        .then(
          ok => {
            if (!ok) {
              lost = true;
            }
          },

          () => {
            lost = true;
          }
        )

        .finally(() => {
          pending = undefined;
        });
    }

    return pending;
  }

  const timer = pool
    ? setInterval(
        renew,
        30000
      )
    : undefined;

  try {
    for (
      let i = claim.index;
      i < 9;
      i++
    ) {
      await renew();

      if (lost) {
        throw Error(
          "Worker reservation lost"
        );
      }

      const result =
        i < 3

          ? await runWebsiteStep(
              db,
              id,
              token
            )

          : await runNextTask(
              db,
              id,
              token,
              handlers
            );

      if (
        result.state === "running"
      ) {
        continue;
      }

      if (
        result.state === "failed" ||

        result.state === "completed"
      ) {
        return {
          id,

          state: result.state,

          stage: result.stage,

          progress: result.progress
        };
      }

      throw Error(
        "Unexpected website workflow transition"
      );
    }

    throw Error(
      "Website workflow exceeded stage limit"
    );
  } finally {
    clearInterval(timer);

    await pending;

    if (pool) {
      await pool
        .renew(
          id,
          token,
          true
        )
        .catch(() => false);
    }
  }
}
