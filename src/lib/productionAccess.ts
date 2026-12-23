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

function requireAccess(
  ok: unknown
): asserts ok {
  if (!ok) {
    throw new AccessDenied();
  }
}

/* ==========================================
   VALIDATE EMPLOYEE PERMISSIONS
   ========================================== */

export function validGrants(
  value: unknown,
  approved: string[]
): value is string[] {
  if (
    !Array.isArray(value) ||
    value.length > 64 ||
    new Set(value).size !== value.length
  ) {
    return false;
  }

  return value.every(grant => {
    if (typeof grant !== "string") {
      return false;
    }

    if (grant === "finance") {
      return approved.some(sensitive);
    }

    if (grant === "payroll") {
      return approved.includes("payroll");
    }

    const match =
      /^([a-z]+):(read|write)$/.exec(grant);

    if (
      !match ||
      !approved.includes(match[1]) ||
      match[1] === "auth"
    ) {
      return false;
    }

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
  });
}

/* ==========================================
   SENSITIVE BUSINESS MODULES
   ========================================== */

function sensitive(id: string) {
  return (
    financialModule(id) ||

    id === "currency" ||

    id === "payments"
  );
}

/* ==========================================
   ACCOUNT OPERATING STATUS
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
    ].includes(doc.get("status"))
  );
}

/* ==========================================
   VERIFY CUSTOMER ACCOUNT
   ========================================== */

export async function checkAccount(
  db: Firestore,
  tx: Transaction,
  uid: string
) {
  requireAccess(safeId(uid));

  const [
    user,
    customer,
    hold
  ] = await tx.getAll(
    db.doc("users/" + uid),

    db.doc("customers/" + uid),

    db.doc("shieldRestrictions/" + uid)
  );

  requireAccess(
    enabled(user) &&

    user.get("role") === "customer" &&

    enabled(customer)
  );

  requireAccess(
    !hold.exists ||

    (
      hold.get("actor") === uid &&

      Number.isSafeInteger(
        hold.get("until")
      ) &&

      hold.get("until") <= Date.now()
    )
  );
}

/* ==========================================
   CUSTOMER WEBSITE FEATURE REGISTRY
   ========================================== */

export const switches = {
  shop: "Product catalogue",

  cart: "Shopping cart preference",

  booking: "Bookings",

  tracking: "Vehicle records"
};

export type Switch =
  keyof typeof switches;

/* ==========================================
   VERIFY CUSTOMER FEATURE SETTINGS
   ========================================== */

export function featureSettings(
  row: DocumentSnapshot,

  schemaId: string,

  approved: string[]
) {
  /* IDENTIFY APPROVED CUSTOMER FEATURES */

  const selected = Object.keys(switches)
    .filter(
      key =>
        approved.includes(
          key === "cart"
            ? "shop"
            : key
        )
    ) as Switch[];

  /*
    Approved operational modules remain
    enabled by default.

    Shopping cart requires separate opt-in.
  */

  if (!row.exists) {
    return {
      version: 0,

      selected,

      enabled:
        selected.filter(
          key => key !== "cart"
        ) as Switch[]
    };
  }

  const version =
    row.get("version");

  const enabled =
    row.get("enabled");

  /* VERIFY SAVED FEATURE CONFIGURATION */

  requireAccess(
    row.get("schemaId") === schemaId &&

    Number.isSafeInteger(version) &&

    version > 0 &&

    Array.isArray(enabled) &&

    enabled.every(
      key => selected.includes(key)
    ) &&

    new Set(enabled).size ===
      enabled.length &&

    (
      !enabled.includes("cart") ||

      enabled.includes("shop")
    )
  );

  return {
    version: version as number,

    selected,

    enabled: enabled as Switch[]
  };
}

/* ==========================================
   SUPPORTED PRODUCTION OPERATIONS
   ========================================== */

type Operation =
  | "settings"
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
  requireAccess(
    [
      uid,
      owner,
      project
    ].every(safeId)
  );

  /* IDENTIFY CUSTOMER PRODUCTION DATABASE */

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

    db.doc("settings/platform"),

    db.doc("settings/coreEngines")
  );

  const approved =
    config.get("modules");

  /* VERIFY DATABASE OWNERSHIP */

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

    config.get("policy.clientAccess") ===
      false &&

    Array.isArray(approved) &&

    approved.every(
      id => Object.hasOwn(modules, id)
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

  /* VERIFY EMPLOYEE ACCOUNT */

  if (uid !== owner) {
    await checkAccount(
      db,
      tx,
      uid
    );
  }

  /* ========================================
     OWNER MANAGEMENT AND FEATURE SETTINGS
     ======================================== */

  if (
    action === "manage" ||

    action === "settings"
  ) {
    requireAccess(
      uid === owner &&

      (
        action === "settings" ||

        approved.includes("auth")
      ) &&

      [
        "registered",
        "active"
      ].includes(env.get("status"))
    );

    return {
      root,

      approved: approved as string[],

      owner,

      project,

      uid
    };
  }

  /* ========================================
     VERIFY LIVE WEBSITE OPERATING STATUS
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

    platform.get("maintenance") !== true &&

    env.get("status") === "active" &&

    approved.includes(feature) &&

    feature !== "auth"
  );

  /* ========================================
     ENFORCE CUSTOMER FEATURE SWITCHES
     ======================================== */

  const settings = featureSettings(
    await tx.get(
      root
        .collection("_system")
        .doc("features-v1")
    ),

    env.get("schemaId"),

    approved
  );

  if (
    Object.hasOwn(switches, feature)
  ) {
    requireAccess(
      settings.enabled.includes(
        feature as Switch
      )
    );
  }

  /* ========================================
     VERIFY ACTIVE WEBSITE RELEASE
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
      "coreWebsiteConversionPlans/" + id
    )
  );

  requireAccess(
    binding.get("schemaId") ===
      env.get("schemaId") &&

    binding.get("owner") === owner &&

    binding.get("project") === project &&

    binding.get("reviewId") === id &&

    plan.get("reviewId") === id &&

    plan.get("mode") === "live" &&

    plan.get("owner") === owner &&

    plan.get("project") === project &&

    plan.get("databaseSchemaId") ===
      env.get("schemaId") &&

    plan.get("sourceDigest") ===
      binding.get("sourceDigest") &&

    plan.get("deploymentAuthorised") ===
      true &&

    safeId(plan.get("job"))
  );

  /* ========================================
     VERIFY PAYMENT ELIGIBILITY
     ======================================== */

  const agreement = await tx.get(
    db.doc(
      "coreAgreements/" +
      plan.get("job")
    )
  );

  requireAccess(
    agreement.get("owner") === owner &&

    agreement.get("receipt.project") ===
      project &&

    agreement.get("terms.mode") ===
      "live" &&

    agreement.get("terms.engine") ===
      "website" &&

    agreement.get("paymentStatus") ===
      "verified"
  );

  /* ========================================
     AI ASSISTANT ACCESS RESTRICTIONS
     ======================================== */

  const assistant =
    action === "explain" ||

    action === "draft";

  if (assistant) {
    const allowed =
      plan.get("assistant.allowedActions");

    requireAccess(
      approved.includes("ai") &&

      Array.isArray(allowed) &&

      allowed.includes(action)
    );
  }

  /* RESTRICT SENSITIVE WRITE OPERATIONS */

  if (action === "write") {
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
     VERIFY EMPLOYEE PERMISSIONS
     ======================================== */

  if (uid !== owner) {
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

      member.get("active") === true &&

      member.get("role") === "staff" &&

      member.get("subject") === uid &&

      member.get("owner") === owner &&

      member.get("project") === project &&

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

  /* RETURN AUTHORISED PRODUCTION CONTEXT */

  return {
    root,

    approved: approved as string[],

    owner,

    project,

    uid
  };
}

/* ==========================================
   STOCKAI-PRO OPTIONAL COMMERCE ACCESS
   ========================================== */

export async function orderAccess(
  db: Firestore,
  tx: Transaction,
  uid: string,
  owner: string,
  project: string
) {
  /* VERIFY LIVE WEBSITE AND SHOP ACCESS */

  const access = await productionAccess(
    db,
    tx,
    uid,
    owner,
    project,
    "write",
    "shop"
  );

  const {
    root,
    approved
  } = access;

  /* READ CURRENT WEBSITE FEATURE SETTINGS */

  const [env, row] = await tx.getAll(
    root,

    root
      .collection("_system")
      .doc("features-v1")
  );

  const state = featureSettings(
    row,
    env.get("schemaId"),
    approved
  );

  /* REQUIRE EXPLICIT CART ACTIVATION */

  requireAccess(
    state.enabled.includes("cart")
  );

  return access;
}



