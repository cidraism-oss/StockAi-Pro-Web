import {
  execFileSync
} from "node:child_process";

import {
  createHash,
  randomUUID
} from "node:crypto";

import {
  pathToFileURL
} from "node:url";

import {
  setTimeout as sleep
} from "node:timers/promises";

import {
  loadService
} from "./startWebsite.mjs";

const {
  preflight
} = await loadService();

const {
  isolatedCheck
} = await import(
  "./isolatedChecks.ts"
);

const {
  database
} = await import(
  "../src/lib/store.ts"
);

const {
  inspectSources
} = await import(
  "../src/lib/sourceInspection.ts"
);

const {
  templatesReady
} = await import(
  "../src/lib/componentLibrary.ts"
);

const hash = v =>
  createHash("sha256")
    .update(JSON.stringify(v))
    .digest("hex");

async function current(
  db,
  tx,
  job
) {
  const {
    owner,
    id,
    revision,
    digest
  } = job;

  if (
    !owner ||

    owner !== process.env.STOCKAI_OWNER_UID ||

    !Number.isSafeInteger(revision) ||

    revision < 1 ||

    typeof id !== "string" ||

    !/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(id)
  ) {
    return null;
  }

  const plan = db
    .collection("coreInternalWebsites")
    .doc(hash([owner, id]));

  const [
    row,
    source,
    products,
    version
  ] = await tx.getAll(
    plan,

    plan.collection("sources")
      .doc(String(revision)),

    db.doc("settings/app_pricing"),

    plan.collection("versions")
      .doc(String(revision))
  );

  const p = products.data()?.[id];

  if (
    !p ||

    p.hidden !== true ||

    p.visible !== false ||

    p.published !== false ||

    p.demoEnabled !== false ||

    row.get("stamp") !== hash(p) ||

    row.get("owner") !== owner ||

    row.get("product") !== id ||

    row.get("revision") !== revision ||

    row.get("engine") !== "website" ||

    !version.exists ||

    hash(row.data()) !== hash(version.data()) ||

    source.get("owner") !== owner ||

    source.get("revision") !== revision ||

    source.get("state") !== "inspected" ||

    source.get("digest") !== digest ||

    !await templatesReady(db, tx)
  ) {
    return null;
  }

  let entries;

  try {
    entries = JSON.parse(
      source.get("source")
    );

  } catch {
    return null;
  }

  if (
    !Array.isArray(entries) ||

    entries.some(
      e =>
        !Array.isArray(e) ||

        e.length !== 2 ||

        typeof e[0] !== "string" ||

        typeof e[1] !== "string"
    )
  ) {
    return null;
  }

  if (hash(entries) !== digest) {
    return null;
  }

  const files = new Map(entries);

  const paths = row.get("plan")?.files;

  if (
    !Array.isArray(paths) ||

    files.size !== entries.length ||

    files.size !== paths.length ||

    !paths.every(
      path => files.has(path)
    )
  ) {
    return null;
  }

  return files;
}

export async function verifyOne(
  db,
  image,
  signal,
  check = isolatedCheck
) {
  const page = await db
    .collection("coreInternalChecks")
    .where(
      "due",
      "<=",
      Date.now()
    )
    .orderBy("due")
    .limit(1)
    .get();

  if (page.empty) {
    return false;
  }

  const ref = page.docs[0].ref;

  const lease = randomUUID();

  const claimed = await db.runTransaction(
    async tx => {
      const job = (
        await tx.get(ref)
      ).data();

      if (
        !job ||

        ![
          "queued",
          "running"
        ].includes(job.state) ||

        !(job.due <= Date.now())
      ) {
        return null;
      }

      const files =
        ref.id === hash([
          job.owner,
          job.id,
          job.revision
        ])
          ? await current(db, tx, job)
          : null;

      if (
        !files ||

        (job.restarts ?? 0) >= 2
      ) {
        const {
          due,
          lease: previous,
          ...failed
        } = job;

        tx.set(
          ref,
          {
            ...failed,

            state: "failed",

            at: Date.now(),

            detail:
              "Check source, templates, plan revision or interrupted worker."
          }
        );

        return null;
      }

      tx.update(
        ref,
        {
          state: "running",

          lease,

          due:
            Date.now() + 480000,

          restarts:
            (job.restarts ?? 0) +

            Number(job.state === "running"),

          at: Date.now()
        }
      );

      return {
        job,
        files
      };
    }
  );

  if (!claimed) {
    return false;
  }

  const {
    job,
    files
  } = claimed;

  const base =
    "source-v1-" + job.digest;

  const digest = hash([
    base,
    [...files]
  ]);

  let detail =
    "Source inspection failed.";

  try {
    if (!inspectSources(files).length) {
      const result = await check(
        image,
        base
      )({
        files,

        digest,

        signal
      });

      detail =
        result.passed === true &&

        result.digest === digest &&

        !result.errors.length

          ? ""

          : "Type check or verification failed.";
    }

  } catch (e) {
    detail =
      /^Isolated (typecheck|build|test) failed$/.test(
        e.message
      )

        ? e.message

        : "Checker unavailable or timed out.";
  }

  signal.throwIfAborted();

  await db.runTransaction(
    async tx => {
      const active = (
        await tx.get(ref)
      ).data();

      if (
        active?.lease !== lease ||

        active.state !== "running" ||

        active.due <= Date.now()
      ) {
        return;
      }

      if (
        !detail &&

        !await current(
          db,
          tx,
          job
        )
      ) {
        detail =
          "Source or catalogue changed during verification.";
      }

      const {
        lease: unused,
        due,
        ...record
      } = active;

      tx.set(
        ref,
        {
          ...record,

          state:
            detail
              ? "failed"
              : "verified",

          detail,

          at: Date.now(),

          image,

          checkedDigest: digest
        }
      );
    }
  );

  return true;
}

if (
  process.argv[1] &&

  pathToFileURL(
    process.argv[1]
  ).href === import.meta.url
) {
  const image = process.argv[2];

  if (
    !process.env.STOCKAI_OWNER_UID ||

    !/^[a-f0-9]{64}$/.test(image)
  ) {
    throw Error(
      "Owner and pinned checker image required"
    );
  }

  const stop = new AbortController();

  process.once(
    "SIGINT",

    () => stop.abort()
  );

  process.once(
    "SIGTERM",

    () => stop.abort()
  );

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
    process.platform !== "linux" ||

    !process.getuid?.() ||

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
      "Rootless checker image verification failed"
    );
  }

  await preflight(
    image,

    stop.signal
  );

  const db = database();

  try {
    while (!stop.signal.aborted) {
      try {
        if (
          await verifyOne(
            db,
            image,
            stop.signal
          )
        ) {
          continue;
        }

      } catch {
        if (!stop.signal.aborted) {
          console.error(
            "Internal verification unavailable"
          );
        }
      }

      await sleep(
        10000,

        undefined,

        {
          signal: stop.signal
        }
      ).catch(() => {});
    }

  } finally {
    await db.terminate();
  }
}
