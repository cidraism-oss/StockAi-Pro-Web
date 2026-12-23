import "server-only";

import type {
  Firestore,
  Transaction,
  DocumentSnapshot
} from "firebase-admin/firestore";

import {
  safeId
} from "./projectFinance";

import {
  modules,
  financialModule
} from "./databaseSchema";

/* ==========================================
   STOCKAI CORE
   PRODUCTION ACCESS CONTROL
   ========================================== */

export class AccessDenied extends Error {}

/* ==========================================
   CENTRAL ACCESS REQUIREMENT
   ========================================== */

function requireAccess(
  ok: unknown
): asserts ok {
  if (!ok) {
    throw new AccessDenied();
  }
}

/* ==========================================
   VALIDATE STAFF PERMISSIONS
   ========================================== */

export function validGrants(
  value: unknown,

  approved: string[]
): value is string[] {
  if (
    !Array.isArray(value) ||

    value.length > 64 ||

    new Set(value).size !==
      value.length
  ) {
    return false;
  }

  return value.every(
    grant => {
      if (
        typeof grant !== "string"
      ) {
        return false;
      }

      /* FINANCIAL ACCESS PERMISSION */

      if (grant === "finance") {
        return approved.some(
          sensitive
        );
      }

      /* PAYROLL ACCESS PERMISSION */

      if (grant === "payroll") {
        return approved.includes(
          "payroll"
        );
      }

      /* VALIDATE MODULE AND ACTION */

      const match =
        /^([a-z]+):(read|write)$/.exec(
          grant
        );

      if (
        !match ||

        !approved.includes(
          match[1]
        ) ||

        match[1] === "auth"
      ) {
        return false;
      }

      /* PREVENT GENERIC WRITE ACCESS */

      if (
        match[2] === "write" &&

        [
          "ai",

          "voice",

          "domain",

          "payments"
        ].includes(match[1])
      ) {
        return false;
      }

      /* REQUIRE ADDITIONAL SENSITIVE GRANTS */

      return (
        (
          !sensitive(match[1]) ||

          value.includes("finance")
        ) &&

        (
          match[1] !== "payroll" ||

          value.includes("payroll")
        )
      );
    }
  );
}

/* ==========================================
   IDENTIFY FINANCIAL AND PAYMENT MODULES
   ========================================== */

function sensitive(
  id: string
) {
  return (
    financialModule(id) ||

    id === "currency" ||

    id === "payments"
  );
}

/* ==========================================
   CHECK ACCOUNT OPERATING STATUS
   ========================================== */

function enabled(
  doc: DocumentSnapshot
) {
  return (
    doc.exists &&

    doc.get("active") !== false &&

    doc.get("disabled") !== true &&

    doc.get("suspended") !== true &&

    ![
      "disabled",

      "suspended",

      "blocked",

      "closed"
    ].includes(
      doc.get("status")
    )
  );
}

/* ==========================================
   VERIFY STOCKAI ACCOUNT AND RESTRICTIONS
   ========================================== */

export async function checkAccount(
  db: Firestore,

  tx: Transaction,

  uid: string
) {
  requireAccess(
    safeId(uid)
  );

  const [
    user,

    customer,

    hold
  ] = await tx.getAll(
    db.doc(
      "users/" + uid
    ),

    db.doc(
      "customers/" + uid
    ),

    db.doc(
      "shieldRestrictions/" + uid
    )
  );

  /* VERIFY CUSTOMER ACCOUNT */

  requireAccess(
    enabled(user) &&

    user.get("role") ===
      "customer" &&

    enabled(customer)
  );

  /* VERIFY STOCKAI SHIELD RESTRICTIONS */

  requireAccess(
    !hold.exists ||

    (
      hold.get("actor") === uid &&

      Number.isSafeInteger(
        hold.get("until")
      ) &&

      hold.get("until") <=
        Date.now()
    )
  );
}

/* ==========================================
   SUPPORTED PRODUCTION OPERATIONS
   ========================================== */

type Operation =
  | "manage"
  | "read"
  | "write"
  | "explain"
  | "draft";

/* ==========================================
   VERIFY CUSTOMER PRODUCTION ACCESS
   ========================================== */

export async function productionAccess(
  db: Firestore,

  tx: Transaction,

  uid: string,

  owner: string,

  project: string,

  action: Operation,

  feature: string
) {
  /* VERIFY ACCOUNT AND PROJECT IDENTITIES */

  requireAccess(
    [
      uid,

      owner,

      project
    ].every(safeId)
  );

  /* ========================================
     IDENTIFY ISOLATED CUSTOMER ENVIRONMENT
     ======================================== */

  const root = db.doc(
    "tenants/" +

    owner +

    "/projects/" +

    project +

    "/environments/live-production"
  );

  const [
    env,

    config,

    platform,

    flags
  ] = await tx.getAll(
    root,

    root
      .collection("_system")
      .doc("schema-v1"),

    db.doc(
      "settings/platform"
    ),

    db.doc(
      "settings/coreEngines"
    )
  );

  const approved =
    config.get("modules");

  /* ========================================
     VERIFY DATABASE OWNERSHIP AND SCHEMA
     ======================================== */

  requireAccess(
    env.get("owner") === owner &&

    env.get("project") === project &&

    env.get("environment") ===
      "live-production" &&

    config.get("owner") === owner &&

    config.get("project") === project &&

    config.get("environment") ===
      "live-production" &&

    config.get("policy.default") ===
      "deny" &&

    config.get(
      "policy.clientAccess"
    ) === false &&

    Array.isArray(approved) &&

    approved.every(
      id =>
        Object.hasOwn(modules, id)
    ) &&

    /^[a-f0-9]{64}$/.test(
      env.get("schemaId")
    )
  );

  /* VERIFY BUSINESS OWNER */

  await checkAccount(
    db,

    tx,

    owner
  );

  /* VERIFY INDIVIDUAL STAFF ACCOUNT */

  if (
    uid !== owner
  ) {
    await checkAccount(
      db,

      tx,

      uid
    );
  }

  /* ========================================
     BUSINESS OWNER MANAGEMENT PERMISSIONS
     ======================================== */

  if (
    action === "manage"
  ) {
    requireAccess(
      uid === owner &&

      approved.includes("auth") &&

      [
        "registered",

        "active"
      ].includes(
        env.get("status")
      )
    );

    return {
      root,

      approved:
        approved as string[],

      owner,

      project,

      uid
    };
  }

  /* ========================================
     VERIFY LIVE BUSINESS OPERATING STATUS
     ======================================== */

  requireAccess(
    [
      "read",

      "write",

      "explain",

      "draft"
    ].includes(action) &&

    flags.get("core") === true &&

    flags.get("website") === true &&

    platform.exists &&

    platform.get("maintenance") !==
      true &&

    env.get("status") ===
      "active" &&

    approved.includes(feature) &&

    feature !== "auth"
  );

  /* ========================================
     VERIFY CURRENT PRODUCTION RELEASE
     ======================================== */

  const id =
    env.get("activeReviewId");

  requireAccess(
    typeof id === "string" &&

    /^[a-f0-9]{64}$/.test(id)
  );

  const [
    binding,

    plan
  ] = await tx.getAll(
    root

      .collection("_releases")

      .doc(id),

    db.doc(
      "coreWebsiteConversionPlans/" +
      id
    )
  );

  /* VERIFY APPROVED DEPLOYMENT IDENTITY */

  requireAccess(
    binding.get("schemaId") ===
      env.get("schemaId") &&

    binding.get("owner") === owner &&

    binding.get("project") ===
      project &&

    binding.get("reviewId") === id &&

    plan.get("reviewId") === id &&

    plan.get("mode") === "live" &&

    plan.get("owner") === owner &&

    plan.get("project") === project &&

    plan.get("databaseSchemaId") ===
      env.get("schemaId") &&

    plan.get("sourceDigest") ===
      binding.get("sourceDigest") &&

    plan.get(
      "deploymentAuthorised"
    ) === true &&

    safeId(
      plan.get("job")
    )
  );

  /* ========================================
     VERIFY CUSTOMER PAYMENT AUTHORITY
     ======================================== */

  const agreement = await tx.get(
    db.doc(
      "coreAgreements/" +

      plan.get("job")
    )
  );

  requireAccess(
    agreement.get("owner") ===
      owner &&

    agreement.get(
      "receipt.project"
    ) === project &&

    agreement.get(
      "terms.mode"
    ) === "live" &&

    agreement.get(
      "terms.engine"
    ) === "website" &&

    agreement.get(
      "paymentStatus"
    ) === "verified"
  );

  /* ========================================
     VERIFY AI ASSISTANT PERMISSIONS
     ======================================== */

  const assistant =
    action === "explain" ||

    action === "draft";

  if (assistant) {
    const allowed = plan.get(
      "assistant.allowedActions"
    );

    requireAccess(
      approved.includes("ai") &&

      Array.isArray(allowed) &&

      allowed.includes(action)
    );
  }

  /* ========================================
     RESTRICT HIGH-IMPACT WRITE OPERATIONS
     ======================================== */

  if (
    action === "write"
  ) {
    requireAccess(
      ![
        "ai",

        "voice",

        "domain",

        "payments"
      ].includes(feature)
    );
  }

  /* ========================================
     VERIFY STAFF MEMBERSHIP AND GRANTS
     ======================================== */

  if (
    uid !== owner
  ) {
    requireAccess(
      approved.includes("auth")
    );

    const member = await tx.get(
      root

        .collection("members")

        .doc(uid)
    );

    const grants =
      member.get("grants");

    requireAccess(
      enabled(member) &&

      member.get("active") ===
        true &&

      member.get("role") ===
        "staff" &&

      member.get("subject") ===
        uid &&

      member.get("owner") ===
        owner &&

      member.get("project") ===
        project &&

      validGrants(
        grants,

        approved
      ) &&

      grants.includes(
        feature +

        ":" +

        (
          action === "write"
            ? "write"
            : "read"
        )
      ) &&

      (
        !assistant ||

        grants.includes("ai:read")
      )
    );
  }

  /* ========================================
     RETURN VERIFIED PRODUCTION CONTEXT
     ======================================== */

  return {
    root,

    approved:
      approved as string[],

    owner,

    project,

    uid
  };
}
