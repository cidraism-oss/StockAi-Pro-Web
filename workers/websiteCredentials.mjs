import {
  createHmac,
  randomBytes
} from "node:crypto";

import {
  isDeepStrictEqual as equal
} from "node:util";

import {
  pathToFileURL
} from "node:url";

import {
  access,
  hash
} from "../src/lib/previewAccess.mjs";

import {
  loadService
} from "./startWebsite.mjs";

/* ==========================================
   STOCKAI-PRO
   PRODUCTION WEBSITE CREDENTIAL SERVICE
   ========================================== */

const valid = (value) =>
  typeof value === "string" &&
  /^[a-f0-9]{64}$/.test(value);

function requireValid(ok) {
  if (!ok) {
    throw Error(
      "Website credential unavailable"
    );
  }
}

/* ==========================================
   PROVISION CUSTOMER DIRECTORY CREDENTIALS
   ========================================== */

export async function provisionDirectory(
  db,
  id
) {
  const root =
    process.env.STOCKAI_RUNTIME_KEY_V1;

  requireValid(
    valid(root) &&
    valid(id)
  );

  const {
    checkAccount
  } = await import(
    "../src/lib/productionAccess.ts"
  );

  const nonce =
    randomBytes(32).toString("hex");

  const runtime = db.doc(
    "coreWebsiteRuntimes/" + id
  );

  const deployment = db.doc(
    "coreWebsiteDeployments/" + id
  );

  return db.runTransaction(
    async (tx) => {
      /* ====================================
         LOAD WEBSITE AUTHORISATION RECORDS
         ==================================== */

      const [
        row,
        task,
        review,
        source,
        platform,
        flags
      ] = await tx.getAll(
        runtime,

        deployment,

        db.doc(
          "coreWebsiteReviews/" + id
        ),

        db.doc(
          "coreWebsiteProductionSources/" + id
        ),

        db.doc(
          "settings/platform"
        ),

        db.doc(
          "settings/coreEngines"
        )
      );

      const plan =
        row.get("plan");

      const t =
        plan?.target;

      const key =
        plan?.directory;

      const s =
        task.get("spec");

      const prior =
        row.get("credential");

      const version =
        key?.expectedKeyVersion;

      /* ====================================
         VALIDATE WEBSITE RUNTIME
         ==================================== */

      requireValid(
        t &&

        key &&

        s &&

        row.get("state") === "queued" &&

        row.get("public") === false &&

        !row.get("token") &&

        !row.get("leaseUntil") &&

        platform.exists &&

        platform.get("maintenance") !== true &&

        flags.get("core") === true &&

        flags.get("website") === true &&

        t.owner &&

        t.owner !==
          process.env.CORE_TEST_CUSTOMER_UID &&

        /^brief-[a-f0-9]{64}$/.test(
          t.job
        ) &&

        /^[a-z0-9.-]{1,240}$/.test(
          t.host
        ) &&

        valid(t.digest) &&

        valid(t.image) &&

        t.reviewId === id &&

        t.project ===
          "project-" +
          hash(
            JSON.stringify([
              t.owner,
              t.job,
              "live"
            ])
          ) &&

        id === hash(
          JSON.stringify([
            "live",
            t.owner,
            t.project,
            t.job,
            s.receipt
          ])
        ) &&

        plan.deploymentPath ===
          deployment.path &&

        plan.routePath ===
          "coreWebsiteRoutes/" + t.host &&

        t.sourcePath ===
          source.ref.path &&

        task.get("status") ===
          "routing_queued" &&

        task.get("deploymentAuthorised") ===
          false &&

        task.get("routePath") ===
          plan.routePath &&

        task.get("hostname") ===
          t.host &&

        task.get("hostingCheck") ===
          t.hostingCheck &&

        task.get("reason") ===
          "passed" &&

        task.get("expectedKeyVersion") ===
          version &&

        Number.isSafeInteger(
          version
        ) &&

        version >= 0 &&

        s.mode === "live" &&

        [
          "owner",
          "job",
          "project",
          "reviewId",
          "digest",
          "image",
          "sourcePath"
        ].every(
          (field) =>
            s[field] === t[field]
        ) &&

        key.product ===
          hash(
            "website-demo-v1:" + t.job
          ) &&

        /^package-v1-[a-f0-9]{64}$/.test(
          key.pack
        ) &&

        key.release ===
          hash(key.pack) &&

        s.directory?.product ===
          key.product &&

        s.directory.pack ===
          key.pack &&

        s.directory.release ===
          key.release &&

        s.directory.variable ===
          "STOCKAI_DIRECTORY_SECRET" &&

        source.get("status") ===
          "converted_checks_passed" &&

        source.get("reason") ===
          "passed" &&

        source.get("deploymentAuthorised") ===
          false &&

        source.get("checkedDigest") ===
          t.digest &&

        source.get("product") ===
          key.product &&

        source.get("directoryRelease") ===
          key.release &&

        [
          "mode",
          "owner",
          "project",
          "job",
          "receipt",
          "digest",
          "reviewId",
          "convertedCheck"
        ].every(
          (field) =>
            source.get(field) === s[field]
        ) &&

        review.get("state") ===
          "approved" &&

        review.get("receipt") ===
          s.receipt
      );

      /* ====================================
         VALIDATE CUSTOMER ACCOUNT
         ==================================== */

      await checkAccount(
        db,
        tx,
        t.owner
      );

      const rights = await access(
        db,
        tx,
        t.job,
        t.owner
      );

      requireValid(
        rights?.mode === "live" &&

        rights.project === t.project &&

        rights.receipt === s.receipt
      );

      /* ====================================
         LOAD PRODUCT AND PAYMENT RECORDS
         ==================================== */

      const ref = db.doc(
        "coreProductLinks/" + key.product
      );

      const [
        link,
        route,
        domain,
        claim,
        build,
        payment,
        agreement
      ] = await tx.getAll(
        ref,

        db.doc(
          plan.routePath
        ),

        db.doc(
          "coreWebsiteDomains/" + id
        ),

        db.doc(
          "coreWebsiteHostnames/" + t.host
        ),

        db.doc(
          "coreBuildJobs/" + t.job
        ),

        db.doc(
          "coreWebsitePayments/" + t.job
        ),

        db.doc(
          "coreAgreements/" + t.job
        )
      );

      /* ====================================
         VERIFY DOMAIN AND PRODUCT OWNERSHIP
         ==================================== */

      requireValid(
        route.get("public") === false &&

        route.get("state") ===
          "awaiting_runtime" &&

        route.get("runtimePath") ===
          runtime.path &&

        equal(
          route.get("target"),
          t
        ) &&

        [
          domain,
          claim
        ].every(
          (record) =>
            record.get("state") ===
              "verified" &&

            [
              "reviewId",
              "host",
              "owner",
              "project",
              "job",
              "kind",
              "method",
              "verifiedAt"
            ].every(
              (field) =>
                record.get(field) ===
                  t[field]
            )
        ) &&

        payment.get("state") ===
          "verified" &&

        payment.get("mode") ===
          "live" &&

        payment.get("uid") ===
          t.owner &&

        payment.get("project") ===
          t.project &&

        payment.get("id") ===
          t.job &&

        payment.get("reference") &&

        payment.get("reference") ===
          agreement.get("paymentReference") &&

        payment.get("digest") &&

        payment.get("digest") ===
          agreement.get("digest") &&

        Number.isSafeInteger(
          payment.get("amount")
        ) &&

        payment.get("amount") > 0 &&

        payment.get("amount") ===
          agreement.get("terms.price") &&

        agreement.get("approval.reviewId") ===
          id &&

        agreement.get("paymentStatus") ===
          "verified" &&

        build.get(
          "workflow.receipts.packageDemo"
        ) === key.pack &&

        link.get("job") ===
          t.job &&

        link.get("owner") ===
          t.owner &&

        link.get("project") ===
          t.project &&

        link.get("mode") ===
          "live" &&

        link.get("paused") ===
          false &&

        link.get("permission") ===
          "directory" &&

        link.get("protocol") ===
          1 &&

        link.get("version") ===
          version &&

        link.get("source") ===
          source.get("base") &&

        link.get("assistant") ===
          build.get(
            "workflow.receipts.assistant"
          )
      );

      /* ====================================
         DETERMINE CREDENTIAL VERSION

         Recover existing production credentials
         during legitimate provisioning retries.
         ==================================== */

      const next =
        prior === undefined
          ? version + 1
          : version;

      requireValid(
        Number.isSafeInteger(next) &&
        next > 0
      );

      const salt =
        prior === undefined
          ? nonce
          : prior?.nonce;

      requireValid(
        valid(salt)
      );

      /* ====================================
         DERIVE CUSTOMER-SPECIFIC CREDENTIAL

         The master key stays inside the
         trusted production worker environment.
         ==================================== */

      const secret = createHmac(
        "sha256",

        Buffer.from(
          root,
          "hex"
        )
      )
        .update(
          JSON.stringify([
            "website-directory-v1",

            id,

            key.product,

            key.release,

            t.digest,

            t.host,

            next,

            salt
          ])
        )
        .digest("hex");

      /* ====================================
         PREPARE PRIVATE DIRECTORY CONNECTION
         ==================================== */

      const config = {
        id:
          key.product,

        release:
          key.release,

        protocol:
          1,

        pages:
          link.get("pages"),

        secret
      };

      /* ====================================
         STORE RECOVERY METADATA ONLY
         ==================================== */

      const marker = {
        scheme:
          1,

        version:
          next,

        nonce:
          salt
      };

      /* ====================================
         RECOVER EXISTING CREDENTIAL

         Prevent duplicate key rotations
         following worker interruptions.
         ==================================== */

      if (prior !== undefined) {
        requireValid(
          equal(
            prior,
            marker
          ) &&

          link.get("pack") ===
            key.pack &&

          link.get("keyHash") ===
            hash(secret)
        );

        return config;
      }

      const now =
        Date.now();

      /* ====================================
         REGISTER PRODUCTION PRODUCT KEY

         Store the credential hash instead of
         the usable credential.
         ==================================== */

      tx.update(
        ref,

        {
          version:
            next,

          keyHash:
            hash(secret),

          pack:
            key.pack,

          updated:
            now,

          hits:
            0,

          windowStart:
            now,

          lastContact:
            null,

          throttled:
            null
        }
      );

      /* ====================================
         RECORD CREDENTIAL ISSUANCE EVENT
         ==================================== */

      tx.create(
        ref
          .collection("events")
          .doc(String(next)),

        {
          action:
            "issue",

          actor:
            "deployment-worker",

          at:
            now,

          pack:
            key.pack,

          reviewId:
            id
        }
      );

      /* ====================================
         SYNCHRONISE DEPLOYMENT KEY VERSION
         ==================================== */

      tx.update(
        deployment,

        {
          expectedKeyVersion:
            next
        }
      );

      /* ====================================
         SYNCHRONISE RUNTIME KEY VERSION
         ==================================== */

      tx.update(
        runtime,

        {
          "plan.directory.expectedKeyVersion":
            next,

          credential:
            marker,

          credentialUpdatedAt:
            now
        }
      );

      return config;
    }
  );
}

/* ==========================================
   DIRECT TRUSTED WORKER EXECUTION
   ========================================== */

if (
  process.argv[1] &&

  pathToFileURL(
    process.argv[1]
  ).href === import.meta.url
) {
  let db;

  try {
    /* ======================================
       LOAD STOCKAI ENGINE SERVICES
       ====================================== */

    await loadService();

    const {
      database
    } = await import(
      "../src/lib/store.ts"
    );

    db = database();

    /* ======================================
       ISSUE OR RECOVER CUSTOMER CREDENTIAL

       Credentials must never be printed
       or included in application logs.
       ====================================== */

    await provisionDirectory(
      db,

      process.argv[2]
    );

    console.info(
      "Website directory credential verified"
    );
  } catch {
    console.error(
      "Website credential provisioning unavailable"
    );

    process.exitCode = 1;
  } finally {
    await db?.terminate();
  }
}
