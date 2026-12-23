import "server-only";

import {
  isDeepStrictEqual
} from "node:util";

import type {
  Firestore,
  Transaction
} from "firebase-admin/firestore";

import {
  databasePlan
} from "./databasePlan";

import {
  schema
} from "./databaseSchema";

import {
  hash
} from "./previewAccess.mjs";

import type {
  productionPlan
} from "./productionPlan";

/* ==========================================
   STOCKAI CORE
   PRODUCTION DATABASE REGISTRATION
   ========================================== */

type Scope = {
  owner: string;

  project: string;

  reviewId: string;

  mode: string;

  architecture: string;

  plan: ReturnType<typeof productionPlan>;
};

/* ==========================================
   REGISTER CUSTOMER PRODUCTION ENVIRONMENT
   ========================================== */

export async function registerProductionDatabase(
  db: Firestore,

  tx: Transaction,

  scope: Scope
) {
  const {
    owner,

    project,

    reviewId,

    mode,

    architecture,

    plan
  } = scope;

  /* ========================================
     VERIFY PRODUCTION IDENTITY
     ======================================== */

  if (
    mode !== "live" ||

    ![
      reviewId,

      architecture,

      plan.sourceDigest
    ].every(
      value =>
        typeof value === "string" &&

        /^[a-f0-9]{64}$/.test(value)
    )
  ) {
    throw Error(
      "Invalid production identity"
    );
  }

  /* ========================================
     RECONSTRUCT APPROVED DATABASE STRUCTURE
     ======================================== */

  const spec = databasePlan({
    owner,

    project,

    mode: "live",

    delivery: "production",

    approvedIds:
      plan.modules
  });

  /* VERIFY EXPECTED DATABASE COLLECTIONS */

  const expected =
    spec.collections.map(
      ({
        name,

        service,

        appendOnly,

        index
      }) => ({
        name,

        service,

        appendOnly,

        index
      })
    );

  /* ========================================
     PREVENT DATABASE SCOPE CHANGES
     ======================================== */

  if (
    plan.root !== spec.root ||

    !isDeepStrictEqual(
      plan.collections,

      expected
    ) ||

    plan.databasePolicy.default !==
      "deny" ||

    plan.databasePolicy.clientAccess !==
      false ||

    plan.databasePolicy.importDemoData !==
      false ||

    plan.deploymentAuthorised !==
      false
  ) {
    throw Error(
      "Database scope mismatch"
    );
  }

  /* ========================================
     CUSTOMER DATA PROTECTION REQUIREMENTS
     ======================================== */

  const policy = {
    staff:
      "explicit_project_grants_only",

    finance:
      "separate_finance_permission",

    payroll:
      "separate_payroll_permission",

    /* AI ASSISTANT MEMORY REQUIREMENTS */

    assistantMemory: {
      optIn: true,

      subjectOnly: true,

      requireExpiry: true,

      rawVoice: false
    },

    /* PREVENT DEMONSTRATION DATA IMPORT */

    importDemoData: false,

    /* SERVER-CONTROLLED DATABASE ACCESS */

    clientAccess: false,

    default: "deny"
  };

  /* ========================================
     GENERATE PRODUCTION DATABASE DEFINITION
     ======================================== */

  const definition = {
    owner,

    project,

    environment:
      "live-production",

    version: 1,

    modules:
      spec.approved,

    collections:
      spec.collections,

    access:
      spec.access,

    validation:
      spec.validation,

    policy
  };

  /* CREATE UNIQUE DATABASE SCHEMA IDENTITY */

  const schemaId = hash(
    JSON.stringify(definition)
  );

  /* ========================================
     IDENTIFY CUSTOMER DATABASE LOCATION
     ======================================== */

  const root = db.doc(
    spec.root
  );

  const config = root

    .collection("_system")

    .doc("schema-v1");

  const binding = root

    .collection("_releases")

    .doc(reviewId);

  /* ========================================
     CHECK EXISTING DATABASE REGISTRATION
     ======================================== */

  const [
    current,

    saved,

    prior
  ] = await tx.getAll(
    root,

    config,

    binding
  );

  /* CREATE APPROVED RELEASE ASSOCIATION */

  const registration = {
    owner,

    project,

    reviewId,

    architecture,

    schemaId,

    sourceDigest:
      plan.sourceDigest
  };

  /* ========================================
     HANDLE EXISTING CUSTOMER DATABASE
     ======================================== */

  if (current.exists) {
    /* VERIFY REGISTERED CUSTOMER OWNERSHIP */

    if (
      current.get("owner") !==
        owner ||

      current.get("project") !==
        project ||

      current.get("environment") !==
        "live-production" ||

      current.get("schemaId") !==
        schemaId ||

      ![
        "registered",

        "active"
      ].includes(
        current.get("status")
      ) ||

      !isDeepStrictEqual(
        saved.data(),

        definition
      )
    ) {
      throw Error(
        "Existing environment requires review"
      );
    }

    /* ======================================
       PREVENT DUPLICATE RELEASE REGISTRATION
       ====================================== */

    if (prior.exists) {
      if (
        !isDeepStrictEqual(
          prior.data(),

          registration
        )
      ) {
        throw Error(
          "Release binding changed"
        );
      }

      return schemaId;
    }

  } else {
    /* ======================================
       PREPARE NEW CUSTOMER DATABASE
       ====================================== */

    if (
      saved.exists ||
      prior.exists
    ) {
      throw Error(
        "Incomplete registration"
      );
    }

    /*
      Inspect known business collections before
      registering a new production environment.

      Existing customer data must never be
      overwritten by automatic provisioning.
    */

    const names = [
      ...Object.keys(schema),

      "_system",

      "_releases"
    ];

    const checks = await Promise.all(
      names.map(
        name =>
          tx.get(
            root

              .collection(name)

              .limit(1)
          )
      )
    );

    /* STOP IF UNREGISTERED DATA EXISTS */

    if (
      checks.some(
        result => !result.empty
      )
    ) {
      throw Error(
        "Unregistered production data requires review"
      );
    }

    /* ======================================
       REGISTER NEW PRODUCTION ENVIRONMENT
       ====================================== */

    tx.create(
      root,

      {
        owner,

        project,

        environment:
          "live-production",

        schemaId,

        status:
          "registered",

        createdAt:
          Date.now()
      }
    );

    /* SAVE APPROVED DATABASE DEFINITION */

    tx.create(
      config,

      definition
    );
  }

  /* ========================================
     ASSOCIATE WEBSITE RELEASE WITH DATABASE
     ======================================== */

  tx.create(
    binding,

    registration
  );

  return schemaId;
}
