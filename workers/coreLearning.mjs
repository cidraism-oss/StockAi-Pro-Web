import {
  registerHooks,
  stripTypeScriptTypes
} from "node:module";

import {
  readFileSync
} from "node:fs";

import {
  execFileSync
} from "node:child_process";

import {
  pathToFileURL
} from "node:url";

const roots = [
  "./",
  "../src/lib/"
].map(
  p =>
    new URL(
      p,
      import.meta.url
    ).href
);

const local = url =>
  roots.some(
    root =>
      url?.startsWith(root)
  );

const hooks = registerHooks({
  resolve(
    name,
    ctx,
    next
  ) {
    if (local(ctx.parentURL)) {
      if (name === "server-only") {
        return {
          shortCircuit: true,

          url:
            "data:text/javascript,export%20%7B%7D"
        };
      }

      if (
        name.startsWith(".") &&
        !/\.[cm]?[jt]s$/.test(name)
      ) {
        const url = new URL(
          name + ".ts",
          ctx.parentURL
        ).href;

        if (local(url)) {
          return {
            shortCircuit: true,
            url
          };
        }
      }
    }

    return next(name, ctx);
  },

  load(
    url,
    ctx,
    next
  ) {
    if (
      !local(url) ||
      !url.endsWith(".ts")
    ) {
      return next(url, ctx);
    }

    return {
      shortCircuit: true,

      format: "module",

      source: stripTypeScriptTypes(
        readFileSync(
          new URL(url),
          "utf8"
        ),

        {
          mode: "transform"
        }
      )
    };
  }
});

const lib = name =>
  import(
    "../src/lib/" + name + ".ts"
  );

const {
  database
} = await lib("store");

const {
  digest
} = await lib("knowledgePrivacy");

const {
  configured,
  modelRef,
  suite
} = await lib("modelRegistry");

const {
  internalSource
} = await lib("internalWebsiteSource");

const {
  websiteSourcePlan
} = await lib("sourcePlan");

const {
  evaluateModel
} = await lib("modelEvaluation");

const {
  runTraining
} = await lib("modelTraining");

const {
  isolatedCheck
} = await import(
  "./isolatedChecks.ts"
);

const {
  preflight
} = await import(
  "./websiteService.ts"
);

hooks.deregister();

export function scenarios() {
  const topics = [
    "catalogue",
    "services",
    "about",
    "contact",
    "hours",
    "delivery",
    "support",
    "returns",
    "locations",
    "team"
  ];

  return topics.map(topic => {
    const paths = [
      "/",
      "/" + topic
    ];

    const pages = paths.map(
      path => ({
        path,

        title:
          path === "/"
            ? "Home"
            : topic
      })
    );

    const moduleIds = [
      "ai",
      "voice"
    ];

    const plan = websiteSourcePlan(
      {
        owner: "demo",

        project: "sample",

        mode: "test",

        delivery: "demo",

        approvedIds: moduleIds
      },

      {
        pages,
        moduleIds,
        needsReview: false
      }
    );

    const names =
      plan.files.map(
        f => f.path
      );

    const files = new Map(
      internalSource(
        "demo",

        "sample",

        "Example",

        paths,

        [
          "Welcome",
          "Our " + topic
        ],

        names
      )
    );

    const file = plan.files.find(
      f =>
        f.path ===
        "src/app/" +
          topic +
          "/page.tsx"
    );

    const input = JSON.stringify({
      file,

      paths: names,

      pages,

      requirements:
        "Render " +
        topic +
        " with a heading and body using readPage and shared translations.",

      dependencies: [
        "src/lib/translations.ts",

        "src/server/data.ts"
      ].map(
        path => ({
          path,

          source: files.get(path)
        })
      )
    });

    return {
      input,
      files
    };
  });
}

export function checker(
  id,

  image,

  make = isolatedCheck
) {
  return async ({
    files,

    digest: expected,

    signal
  }) => {
    const entries = [...files];

    if (
      digest([
        suite,
        id,
        entries
      ]) !== expected
    ) {
      throw Error(
        "Evaluation changed"
      );
    }

    const base =
      "source-v1-" +
      digest([
        suite,
        id
      ]);

    const key = digest([
      base,
      entries
    ]);

    const result =
      await make(
        image,
        base
      )({
        files,

        digest: key,

        signal
      });

    if (result.digest !== key) {
      throw Error(
        "Checker mismatch"
      );
    }

    return {
      ...result,

      digest: expected
    };
  };
}

async function verifyImage(
  image,
  signal
) {
  if (
    process.platform !== "linux" ||

    !process.getuid?.() ||

    !/^[a-f0-9]{64}$/.test(image)
  ) {
    throw Error(
      "Checker unavailable"
    );
  }

  const inspect = (...args) =>
    execFileSync(
      "/usr/bin/podman",

      args,

      {
        encoding: "utf8",

        timeout: 15000,

        env: {
          PATH: "/usr/bin:/bin",

          HOME: process.env.HOME,

          XDG_RUNTIME_DIR:
            process.env.XDG_RUNTIME_DIR
        }
      }
    ).trim();

  if (
    inspect(
      "info",

      "--format",

      "{{.Host.Security.Rootless}}"
    ) !== "true" ||

    inspect(
      "image",

      "inspect",

      "--format",

      "{{.Id}}",

      image
    ).replace(
      /^sha256:/,
      ""
    ) !== image
  ) {
    throw Error(
      "Checker unavailable"
    );
  }

  await preflight(
    image,
    signal
  );
}

export async function cycle(
  db,
  image,
  signal
) {
  const uid =
    process.env.STOCKAI_OWNER_UID;

  const m = configured();

  if (!uid || !m) {
    return "disabled";
  }

  const ref =
    modelRef(db, m.id);

  const attempt =
    crypto.randomUUID();

  const state =
    await db.runTransaction(
      async tx => {
        const [
          row,
          cfg
        ] = await tx.getAll(
          ref,

          db.doc(
            "settings/coreEngines"
          )
        );

        if (
          row.get("status") ===
          "retired"
        ) {
          return "retired";
        }

        if (
          row.get("queue") ===
            "running" &&

          row.get("until") <=
            Date.now()
        ) {
          tx.update(
            ref,

            {
              queue: "expired",

              version:
                row.get("version") + 1
            }
          );

          return "expired";
        }

        if (
          cfg.get("localAI") !== true
        ) {
          return "disabled";
        }

        if (
          row.get("queue") ===
            "queued" &&

          row.get("requestedBy") ===
            uid &&

          row.get("status") ===
            "candidate"
        ) {
          tx.update(
            ref,

            {
              queue: "running",

              attempt,

              until:
                Date.now() + 1800000
            }
          );

          return "evaluate";
        }

        return (
          cfg.get(
            "websiteModelTraining"
          ) === true &&

          row.get("status") ===
            "approved"
        )
          ? "train"
          : "idle";
      }
    );

  if (state === "evaluate") {
    let status = "failed";

    try {
      const limit = AbortSignal.any([
        signal,

        AbortSignal.timeout(
          1740000
        )
      ]);

      await verifyImage(
        image,
        limit
      );

      const result =
        await evaluateModel(
          db,

          uid,

          m.id,

          scenarios(),

          checker(
            m.id,
            image
          ),

          limit
        );

      status = result.passed
        ? "passed"
        : "failed";

      return status;
    } finally {
      await db.runTransaction(
        async tx => {
          const row =
            await tx.get(ref);

          if (
            row.get("queue") ===
              "running" &&

            row.get("attempt") ===
              attempt
          ) {
            tx.update(
              ref,
              {
                queue: status
              }
            );
          }
        }
      );
    }
  }

  if (state !== "train") {
    return state;
  }

  const jobs = db.collection(
    "websiteTrainingJobs"
  );

  const running = await jobs
    .where(
      "status",
      "==",
      "running"
    )
    .get();

  for (const job of running.docs) {
    if (
      job.get("until") >
      Date.now()
    ) {
      continue;
    }

    await db.runTransaction(
      async tx => {
        const current =
          await tx.get(job.ref);

        if (
          current.get("status") ===
            "running" &&

          current.get("until") <=
            Date.now()
        ) {
          tx.update(
            job.ref,

            {
              status: "failed",

              lease: null,

              finished: Date.now()
            }
          );
        }
      }
    );
  }

  const page = await jobs
    .where(
      "status",
      "==",
      "queued"
    )
    .get();

  for (const job of page.docs) {
    signal.throwIfAborted();

    if (
      job.get("model") !== m.id ||

      job.get("uid") !== uid
    ) {
      continue;
    }

    try {
      return await runTraining(
        db,
        job.id,
        signal
      );
    } catch {
      signal.throwIfAborted();
    }
  }

  return "idle";
}

if (
  process.argv[1] &&

  pathToFileURL(
    process.argv[1]
  ).href === import.meta.url
) {
  const stop =
    new AbortController();

  for (
    const sig of [
      "SIGINT",
      "SIGTERM"
    ]
  ) {
    process.once(
      sig,
      () => stop.abort()
    );
  }

  try {
    console.log(
      await cycle(
        database(),

        process.argv[2],

        stop.signal
      )
    );
  } catch {
    console.error(
      "Learning worker failed. Check owner, services and isolation."
    );

    process.exitCode = 1;
  }
}
