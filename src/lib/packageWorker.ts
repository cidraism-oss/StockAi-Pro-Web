import "server-only";

import {
  createHash
} from "node:crypto";

import type {
  Firestore,
  Transaction
} from "firebase-admin/firestore";

import type {
  Handlers
} from "./coreTasks";

import {
  expired
} from "./coreRecovery";

import {
  enabled,
  validId
} from "./engineQueue";

import {
  environment,
  safeId
} from "./projectFinance";

import {
  productId
} from "./productLinks";

import {
  inspectSources,
  inspectWebsite
} from "./sourceInspection";

import {
  mounted
} from "./voiceWorker";

import {
  widget,
  widgetPath
} from "./voiceWidget";

import {
  brainPath,
  apiPath,
  demoSource
} from "./demoAssistant";

const hash = (v: unknown) =>
  createHash("sha256")
    .update(JSON.stringify(v))
    .digest("hex");

const chunkSize = 400000;

const limit = 8000000;

type Scope = {
  owner: string;
  project: string;
  mode: string;
};

type Handler =
  NonNullable<Handlers["packageDemo"]>;

type Work =
  Parameters<Handler>[0];

function ensure(
  ok: unknown,
  reason: string
): asserts ok {
  if (!ok) {
    throw Error(reason);
  }
}

// Convert the verified source files into
// an ordered release manifest and byte stream.

function encode(
  files: Map<string, string>
) {
  ensure(
    files.size > 0 &&
    files.size <= 512,

    "Invalid release size"
  );

  const parts: Buffer[] = [];

  const entries = [];

  let bytes = 0;

  for (const [path, text] of files) {
    ensure(
      path.length <= 300 &&

      /^(package\.json|tsconfig\.json|(?:src|tests)\/(?:[\w-]+\/)*[\w.-]+\.(?:tsx?|css))$/.test(
        path
      ) &&

      typeof text === "string" &&

      !text.includes("\0"),

      "Invalid release file"
    );

    const data = Buffer.from(text);

    bytes += data.length;

    ensure(
      data.length <= 200000 &&

      bytes <= limit &&

      data.toString() === text,

      "Invalid release content"
    );

    entries.push({
      path,

      size: data.length,

      digest: hash(text)
    });

    parts.push(data);
  }

  return {
    entries,

    data: Buffer.concat(parts),

    bytes,

    count: Math.ceil(
      bytes / chunkSize
    )
  };
}

// Validate project ownership, approval,
// workflow status and previous task receipts.

async function authority(
  db: Firestore,

  tx: Transaction,

  id: string,

  s: Scope,

  active?: {
    token: string;
    work: Work;
  }
) {
  const {
    owner,
    project,
    mode
  } = s;

  ensure(
    validId(id) &&

    safeId(owner) &&

    safeId(project) &&

    ["test", "live"].includes(mode),

    "Invalid release scope"
  );

  const job = db
    .collection("coreBuildJobs")
    .doc(id);

  const tasks =
    job.collection("tasks");

  const artifacts =
    job.collection("artifacts");

  const release =
    artifacts.doc("package-v1");

  const [
    j,

    task,

    purchase,

    agreement,

    link,

    flags,

    platform,

    report,

    old
  ] = await tx.getAll(
    job,

    tasks.doc("packageDemo"),

    db.collection(
      "appBuilderPurchases"
    ).doc(project),

    db.collection(
      "coreAgreements"
    ).doc(id),

    db.collection(
      "coreProductLinks"
    ).doc(productId(id)),

    db.doc("settings/coreEngines"),

    db.doc("settings/platform"),

    artifacts.doc("repair-v1"),

    release
  );

  const r = j.get(
    "workflow.receipts"
  );

  const scope = j.get("scope");

  ensure(
    j.get("engine") === "website" &&

    scope?.quoteId === id &&

    scope.delivery === "demo" &&

    scope.owner === owner &&

    scope.project === project &&

    scope.mode === mode &&

    scope.voice === true &&

    scope.assistant === true &&

    enabled(
      flags.data() ?? {},
      "website"
    ) &&

    platform.get("maintenance") !==
      true &&

    platform.get("demosPaused") !==
      true &&

    purchase.get("ownerUid") ===
      owner &&

    purchase.get("quoteId") === id &&

    environment(
      purchase.get("mode"),

      purchase.get("status")
    ) === mode &&

    agreement.get("owner") ===
      owner &&

    agreement.get(
      "receipt.project"
    ) === project &&

    agreement.get("terms.id") === id &&

    agreement.get(
      "terms.engine"
    ) === "website" &&

    agreement.get(
      "terms.mode"
    ) === mode &&

    agreement.get(
      "paymentStatus"
    ) === (
      mode === "test"

        ? "test_only"

        : "verified"
    ),

    "Release ownership or approval changed"
  );

  // The assistant connection must still
  // belong to the approved customer project.

  ensure(
    r &&

    link.get("job") === id &&

    link.get("owner") === owner &&

    link.get("project") === project &&

    link.get("mode") === mode &&

    link.get("paused") === false &&

    link.get("permission") ===
      "directory" &&

    link.get("protocol") === 1 &&

    link.get("assistant") ===
      r.assistant &&

    link.get("source") ===
      r.generate &&

    task.get("operation") ===
      id + ":packageDemo",

    "Assistant connection changed"
  );

  if (active) {
    const lease =
      j.get("active.lease");

    ensure(
      j.get("token") ===
        active.token &&

      j.get("status") === "running" &&

      j.get("active.stage") ===
        "packageDemo" &&

      lease &&

      task.get("lease") === lease &&

      task.get("status") ===
        "running" &&

      !r.packageDemo &&

      Number.isSafeInteger(
        j.get("updated")
      ) &&

      Number.isSafeInteger(
        j.get("active.deadline")
      ) &&

      !expired(
        j.get("updated"),

        j.get("active.deadline")
      ),

      "Inactive packaging task"
    );
  } else {
    ensure(
      j.get("status") ===
        "completed" &&

      task.get("status") ===
        "completed" &&

      r.packageDemo &&

      task.get("receipt") ===
        r.packageDemo,

      "Release not completed"
    );
  }

  const stages = [
    "plan",

    "design",

    "generate",

    "assistant",

    "voice",

    "isolation",

    "tests"
  ];

  const selected =
    j.get("finance.selected") ?? [];

  ensure(
    Array.isArray(selected) &&

    Boolean(
      j.get("finance")
    ) === Boolean(selected.length) &&

    hash(
      agreement.get(
        "terms.finance"
      ) ?? []
    ) === hash(selected) &&

    hash(
      agreement.get(
        "receipt.finance"
      ) ?? []
    ) === hash(selected),

    "Finance scope changed"
  );

  if (selected.length) {
    stages.push("finance");
  }

  const prior = await tx.getAll(
    ...stages.map(
      k => tasks.doc(k)
    )
  );

  const proofs = stages.map(
    (k, i) => {
      ensure(
        typeof r[k] === "string" &&

        r[k] &&

        prior[i].get("status") ===
          "completed" &&

        prior[i].get("operation") ===
          id + ":" + k &&

        prior[i].get("receipt") ===
          r[k] &&

        (
          !active ||

          active.work.receipts[
            k as keyof Work["receipts"]
          ] === r[k]
        ),

        "Invalid task receipt for " + k
      );

      return r[k] as string;
    }
  );

  const base =
    r.generate as string;

  const digest =
    report.get("digest");

  ensure(
    /^source-v1-[a-f0-9]{64}$/.test(
      base
    ) &&

    report.get("status") ===
      "checked" &&

    report.get("base") === base &&

    /^[a-f0-9]{64}$/.test(
      digest
    ) &&

    r.tests ===
      "checked-v1-" + digest,

    "Missing verified test result"
  );

  const receipt =
    "package-v1-" +

    hash([
      id,

      owner,

      project,

      mode,

      selected,

      proofs
    ]);

  return {
    receipt,

    base,

    digest,

    report,

    old,

    release,

    pages: link.get("pages"),

    r
  };
}

type State =
  Awaited<ReturnType<typeof authority>>;

// Reconstruct a stored release and verify
// every file against the checked source.

async function unpack(
  tx: Transaction,

  state: State
) {
  const {
    old,

    release,

    receipt,

    digest,

    base
  } = state;

  const count =
    old.get("count");

  const entries =
    old.get("entries");

  ensure(
    old.exists &&

    old.get("receipt") ===
      receipt &&

    old.get("digest") ===
      digest &&

    old.get("base") === base &&

    Number.isInteger(count) &&

    count > 0 &&

    count <= limit / chunkSize &&

    Array.isArray(entries) &&

    entries.length > 0 &&

    entries.length <= 512,

    "Invalid package manifest"
  );

  const refs = Array.from(
    {
      length: count
    },

    (_, i) =>
      release
        .collection("chunks")
        .doc(String(i))
  );

  const chunks = await tx.getAll(
    ...refs
  );

  const data = Buffer.concat(
    chunks.map(
      (doc, i) => {
        const part =
          doc.get("data");

        ensure(
          Buffer.isBuffer(part) &&

          part.length > 0 &&

          part.length <= chunkSize &&

          (
            i === count - 1 ||

            part.length === chunkSize
          ),

          "Missing or damaged package chunk"
        );

        return part;
      }
    )
  );

  const files =
    new Map<string, string>();

  let offset = 0;

  for (const entry of entries) {
    ensure(
      typeof entry.path ===
        "string" &&

      !files.has(entry.path) &&

      Number.isInteger(
        entry.size
      ) &&

      entry.size >= 0 &&

      entry.size <= 200000,

      "Invalid package index"
    );

    const bytes = data.subarray(
      offset,

      offset + entry.size
    );

    const text = bytes.toString();

    ensure(
      bytes.length === entry.size &&

      Buffer.from(text).equals(bytes) &&

      hash(text) === entry.digest,

      "Damaged release file"
    );

    files.set(
      entry.path,
      text
    );

    offset += entry.size;
  }

  ensure(
    offset === data.length &&

    offset === old.get("bytes") &&

    hash([
      base,

      [...files]
    ]) === digest,

    "Release differs from tested source"
  );

  return files;
}

// Main website packaging handler.

export function packageHandler(
  db: Firestore,

  id: string,

  token: string
): Handler {
  return async work => {
    const {
      build,

      signal,

      operation
    } = work;

    const scope =
      build.scope;

    ensure(
      token &&

      validId(id) &&

      build.engine === "website" &&

      scope?.quoteId === id &&

      scope.delivery === "demo" &&

      operation === id + ":packageDemo",

      "Invalid package task"
    );

    signal.throwIfAborted();

    const checked =
      await inspectWebsite(
        db,
        id
      );

    const original =
      checked.files;

    ensure(
      original &&

      checked.receipt ===
        work.receipts.generate,

      "Review generated source"
    );

    return db.runTransaction(
      async tx => {
        signal.throwIfAborted();

        const state =
          await authority(
            db,

            tx,

            id,

            scope,

            {
              token,
              work
            }
          );

        const {
          receipt,

          report,

          base,

          digest,

          release
        } = state;

        // A repeated packaging request must
        // return the same verified release.

        if (state.old.exists) {
          await unpack(
            tx,
            state
          );

          signal.throwIfAborted();

          return {
            ok: true as const,

            receipt
          };
        }

        const files =
          new Map(original);

        const patches =
          report.get("patches");

        ensure(
          Array.isArray(patches) &&

          patches.length <= 3,

          "Invalid repair list"
        );

        // Apply successful automated repairs
        // in their original execution order.

        for (
          const [i, key] of
          patches.entries()
        ) {
          ensure(
            key === String(i + 1),

            "Repair order changed"
          );

          const patch = await tx.get(
            report.ref
              .collection("attempts")
              .doc(key)
          );

          const path =
            patch.get("path");

          const text =
            patch.get("source");

          ensure(
            patch.get("base") ===
              base &&

            patch.get("status") ===
              "saved" &&

            files.has(path) &&

            /^src\/(app|components|lib)\/.+\.tsx?$/.test(
              path
            ) &&

            !path.startsWith(
              "src/app/api/"
            ) &&

            typeof text === "string" &&

            hash(text) ===
              patch.get("hash"),

            "Invalid saved repair"
          );

          files.set(
            path,

            text
          );
        }

        // The release must match the exact
        // version that passed isolated testing.

        ensure(
          hash([
            base,

            [...files]
          ]) === digest &&

          !inspectSources(files).length,

          "Final source differs from isolated checks"
        );

        // Ensure the mandatory AI and voice
        // components survived all repairs.

        ensure(
          files.get(widgetPath) ===
            widget &&

          mounted(
            files.get(
              "src/app/layout.tsx"
            ) ?? ""
          ) &&

          files.get(brainPath) ===
            demoSource(
              brainPath,

              state.pages
            ) &&

          files.get(apiPath) ===
            demoSource(
              apiPath,

              state.pages
            ),

          "Assistant or voice changed"
        );

        const {
          entries,

          data,

          bytes,

          count
        } = encode(files);

        signal.throwIfAborted();

        // Store the source in bounded chunks.

        for (
          let i = 0;
          i < count;
          i++
        ) {
          tx.create(
            release
              .collection("chunks")
              .doc(String(i)),

            {
              data: data.subarray(
                i * chunkSize,

                (i + 1) * chunkSize
              )
            }
          );
        }

        // Store the release manifest in the
        // same transaction as its source files.

        tx.create(
          release,

          {
            receipt,

            base,

            digest,

            entries,

            bytes,

            count,

            repairs: patches.length,

            owner: scope.owner,

            project: scope.project,

            mode: scope.mode,

            created: Date.now()
          }
        );

        return {
          ok: true as const,

          receipt
        };
      }
    );
  };
}

// Trusted deployment worker only.
// Never expose source through the public connector.

export async function readDemoPackage(
  db: Firestore,

  id: string,

  scope: Scope,

  expected: string
) {
  return db.runTransaction(
    async tx => {
      const state =
        await authority(
          db,

          tx,

          id,

          scope
        );

      ensure(
        state.receipt === expected &&

        state.r.packageDemo ===
          expected,

        "Release version changed"
      );

      return unpack(
        tx,

        state
      );
    }
  );
}
