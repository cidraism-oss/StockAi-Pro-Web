import {
  bindStore
} from "./websiteStorefront";

import {
  websiteCapability
} from "./websiteCapabilities";

import {
  databasePlan
} from "./databasePlan";

import {
  financialModule
} from "./databaseSchema";

import {
  hash
} from "./previewAccess.mjs";

import {
  verifySource
} from "./releaseSource.mjs";

/* ==========================================
   STOCKAI-PRO
   WEBSITE PRODUCTION CONVERSION PLANNER
   ========================================== */

type Design = {
  engine: string;

  domain: string;

  needsReview: boolean;

  modules: {
    id: string;
    kind: string;
  }[];

  integrations: {
    id: string;
  }[];

  assistant: {
    enabled: boolean;
    voice: boolean;
    microphone: string;
    textFallback: boolean;
  };
};

/* ==========================================
   GENERATE WEBSITE PRODUCTION PLAN
   ========================================== */

export function productionPlan(
  source: Record<string, any>,

  chunks: Buffer[],

  design: Design,

  env: NodeJS.ProcessEnv
) {
  const {
    owner,
    project,
    mode,
    format
  } = source;

  /* VERIFY APPROVED WEBSITE DESIGN */

  if (
    mode !== "live" ||

    format !== "approved-source-v1" ||

    design.engine !== "website" ||

    design.needsReview !== false ||

    ![
      "existing",
      "subdomain"
    ].includes(design.domain)
  ) {
    throw Error(
      "Unapproved design"
    );
  }

  /* ========================================
     IDENTIFY APPROVED MODULES
     ======================================== */

  const ids = design.modules.map(
    module => module.id
  );

  const a = design.assistant;

  /* VERIFY MANDATORY AI AND VOICE */

  if (
    !ids.includes("ai") ||

    !ids.includes("voice") ||

    a.enabled !== true ||

    a.voice !== true ||

    a.microphone !== "opt-in" ||

    a.textFallback !== true
  ) {
    throw Error(
      "Assistant scope changed"
    );
  }

  /* ========================================
     GENERATE PRODUCTION DATABASE PLAN
     ======================================== */

  const database = databasePlan({
    owner,

    project,

    mode: "live",

    delivery: "production",

    approvedIds: ids
  });

  /* ========================================
     VERIFY APPROVED WEBSITE SOURCE
     ======================================== */

  const entries = verifySource(
    source,

    chunks,

    true
  );

  const data = Buffer.concat(
    chunks
  );

  const files =
    new Map<string, string>();

  const changes: {
    path: string;
    reason: string;
  }[] = [];

  let offset = 0;

  /* ========================================
     RECONSTRUCT AND ANALYSE WEBSITE FILES
     ======================================== */

  for (
    const {
      path,
      size
    } of entries
  ) {
    const text = data.toString(
      "utf8",

      offset,

      offset + size
    );

    offset += size;

    files.set(
      path,
      text
    );

    if (
      !path.startsWith("src/")
    ) {
      continue;
    }

    /* IDENTIFY FEATURE MODULES */

    const feature = path.match(
      /^src\/(?:server\/features\/(\w+)\.ts|app\/api\/features\/(\w+)\/route\.ts)$/
    );

    const id =
      feature?.[1] ??
      feature?.[2];

    /* PREVENT UNAPPROVED FEATURES */

    if (
      id &&
      !ids.includes(id)
    ) {
      throw Error(
        "Unapproved feature"
      );
    }

    /* FINANCIAL DEMONSTRATION CONTROL */

    if (
      id &&
      financialModule(id)
    ) {
      changes.push({
        path,

        reason: "finance_demo"
      });

    } else if (
      /\b(?:mock|fixtures?|synthetic|localhost|127\.0\.0\.1|__Host-preview|STOCKAI_PREVIEW_DOMAIN)\b|\/_open\b|["']?\bdemo["']?\s*:\s*true\b|\bfunction\s+preview\s*\(/i.test(
        text
      )
    ) {
      changes.push({
        path,

        reason: "review_demo_code"
      });
    }
  }

  /* ========================================
     VERIFY REQUIRED FEATURE FILES EXIST
     ======================================== */

  for (const id of ids) {
    if (
      id === "ai" ||
      id === "voice"
    ) {
      continue;
    }

    if (
      !files.has(
        "src/server/features/" +
        id +
        ".ts"
      ) ||

      !files.has(
        "src/app/api/features/" +
        id +
        "/route.ts"
      )
    ) {
      throw Error(
        "Missing module source"
      );
    }
  }

  /* ========================================
     VERIFY CUSTOMER STOREFRONT CONNECTION

     The approved source remains unchanged.
     A reconstructed copy is used to prove
     that storefront conversion can succeed.
     ======================================== */

  bindStore(
    files,

    source,

    ids.includes("shop")
  );

  /* ========================================
     VERIFY REMAINING NATIVE CAPABILITIES
     ======================================== */

  for (const module of design.modules) {
    if (
      module.id !== "shop" &&

      websiteCapability(
        module.id,
        module.kind
      ) === "native-preview"
    ) {
      changes.push({
        path:
          "src/server/features/" +
          module.id +
          ".ts",

        reason:
          "requires_live_" +
          module.id +
          "_binding"
      });
    }
  }

  /* ========================================
     IDENTIFY EXTERNAL SERVICE REQUIREMENTS
     ======================================== */

  const external = design.modules
    .filter(
      module =>
        module.kind ===
          "External service"
    )
    .map(
      module => module.id
    )
    .sort();

  if (
    JSON.stringify(external) !==

    JSON.stringify(
      design.integrations
        .map(
          item => item.id
        )
        .sort()
    )
  ) {
    throw Error(
      "Integration scope changed"
    );
  }

  /* ========================================
     REQUIRED PLATFORM SETTINGS
     ======================================== */

  const required = new Set([
    "FIREBASE_ADMIN_PROJECT_ID",

    "FIREBASE_ADMIN_CLIENT_EMAIL",

    "FIREBASE_ADMIN_PRIVATE_KEY",

    "OPENAI_API_KEY"
  ]);

  /* CUSTOMER FILE STORAGE */

  if (
    ids.includes("files")
  ) {
    required.add(
      "FIREBASE_STORAGE_BUCKET"
    );
  }

  /* CUSTOMER PAYMENT INTEGRATION */

  if (
    ids.includes("payments")
  ) {
    required.add(
      "PAYSTACK_SECRET_KEY"
    );
  }

  /* CUSTOMER EMAIL INTEGRATION */

  if (
    ids.includes("email")
  ) {
    required.add(
      "RESEND_API_KEY"
    );

    required.add(
      "RESEND_FROM"
    );
  }

  /* ========================================
     RETURN COMPLETE PRODUCTION PLAN
     ======================================== */

  return {
    schema: 1,

    root: database.root,

    modules: database.approved,

    /* DATABASE COLLECTION REQUIREMENTS */

    collections:
      database.collections.map(
        collection => ({
          name: collection.name,

          service: collection.service,

          appendOnly: collection.appendOnly,

          index: collection.index
        })
      ),

    /* DATABASE ISOLATION */

    databasePolicy: {
      default: "deny",

      clientAccess: false,

      importDemoData: false
    },

    /* WEBSITE DOMAIN */

    domain: design.domain,

    /* CONVERSION REQUIREMENTS */

    changes,

    /* FINANCIAL MODULES */

    finance:
      ids.filter(
        financialModule
      ).sort(),

    /* EXTERNAL INTEGRATIONS */

    integrations:
      external.map(
        id => ({
          id,

          state:
            "needs_project_verification",

          liveAccess: false
        })
      ),

    /* ENVIRONMENT SETTING VALIDATION */

    missingSettings:
      [...required]
        .sort()
        .filter(
          key =>
            !env[key]?.trim()
        ),

    /* PRODUCTION AI ASSISTANT */

    assistant: {
      scope: "project",

      microphone: "opt-in",

      textFallback: true,

      allowedActions: [
        "explain",
        "draft"
      ],

      requireLiveBinding: true
    },

    /* MANDATORY PRODUCTION CHECKS */

    requiredChecks: [
      "tenant_isolation",

      "empty_live_data",

      "assistant_binding",

      "voice_consent",

      "domain_ownership",

      "production_tests"
    ],

    /* VERIFIED SOURCE IDENTITY */

    sourceDigest:
      source.digest,

    manifestDigest:
      hash(
        JSON.stringify(entries)
      ),

    /* PREVENT PREMATURE PUBLICATION */

    deploymentAuthorised: false
  };
}
