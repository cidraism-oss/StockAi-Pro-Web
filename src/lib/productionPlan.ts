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
   GENERATE CUSTOMER PRODUCTION PLAN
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

  /* ========================================
     VERIFY APPROVED WEBSITE DESIGN
     ======================================== */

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

  /* ========================================
     VERIFY MANDATORY AI AND VOICE
     ======================================== */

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
     GENERATE LIVE DATABASE REQUIREMENTS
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

  const paths = new Set<string>();

  const changes: {
    path: string;
    reason: string;
  }[] = [];

  let offset = 0;

  /* ========================================
     ANALYSE WEBSITE IMPLEMENTATION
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

    paths.add(path);

    if (
      !path.startsWith("src/")
    ) {
      continue;
    }

    /* IDENTIFY INDIVIDUAL FEATURE MODULES */

    const feature = path.match(
      /^src\/(?:server\/features\/(\w+)\.ts|app\/api\/features\/(\w+)\/route\.ts)$/
    );

    const id =
      feature?.[1] ??
      feature?.[2];

    /* PREVENT UNAPPROVED FUNCTIONALITY */

    if (
      id &&
      !ids.includes(id)
    ) {
      throw Error(
        "Unapproved feature"
      );
    }

    /* ======================================
       IDENTIFY FINANCIAL DEMONSTRATION CODE
       ====================================== */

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
      /* IDENTIFY DEMONSTRATION FUNCTIONALITY */

      changes.push({
        path,

        reason: "review_demo_code"
      });
    }
  }

  /* ========================================
     CONFIRM REQUIRED FEATURE FILES EXIST
     ======================================== */

  for (const id of ids) {
    if (
      id === "ai" ||
      id === "voice"
    ) {
      continue;
    }

    if (
      !paths.has(
        "src/server/features/" +
        id +
        ".ts"
      ) ||

      !paths.has(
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
     VERIFY NATIVE PREVIEW REQUIREMENTS

     Shopping and booking demonstration
     implementations require approved
     production connections before payment.
     ======================================== */

  for (const module of design.modules) {
    const capability = websiteCapability(
      module.id,
      module.kind
    );

    if (
      capability === "native-preview"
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
     IDENTIFY EXTERNAL PROVIDER REQUIREMENTS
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

  /* VERIFY INTEGRATION SCOPE */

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
     REQUIRED PLATFORM ENVIRONMENT SETTINGS
     ======================================== */

  const required = new Set([
    "FIREBASE_ADMIN_PROJECT_ID",

    "FIREBASE_ADMIN_CLIENT_EMAIL",

    "FIREBASE_ADMIN_PRIVATE_KEY",

    "OPENAI_API_KEY"
  ]);

  /* CUSTOMER FILE STORAGE */

  if (ids.includes("files")) {
    required.add(
      "FIREBASE_STORAGE_BUCKET"
    );
  }

  /* CUSTOMER PAYMENT INTEGRATION */

  if (ids.includes("payments")) {
    required.add(
      "PAYSTACK_SECRET_KEY"
    );
  }

  /* CUSTOMER EMAIL INTEGRATION */

  if (ids.includes("email")) {
    required.add(
      "RESEND_API_KEY"
    );

    required.add(
      "RESEND_FROM"
    );
  }

  /* ========================================
     RETURN CUSTOMER PRODUCTION PLAN
     ======================================== */

  return {
    schema: 1,

    root: database.root,

    modules: database.approved,

    /* ======================================
       REQUIRED DATABASE COLLECTIONS
       ====================================== */

    collections:
      database.collections.map(
        collection => ({
          name: collection.name,

          service: collection.service,

          appendOnly: collection.appendOnly,

          index: collection.index
        })
      ),

    /* ======================================
       CUSTOMER DATABASE ISOLATION
       ====================================== */

    databasePolicy: {
      default: "deny",

      clientAccess: false,

      importDemoData: false
    },

    /* CUSTOMER DOMAIN REQUIREMENTS */

    domain: design.domain,

    /* SOURCE CONVERSION REQUIREMENTS */

    changes,

    /* FINANCIAL MODULE REQUIREMENTS */

    finance:
      ids.filter(
        financialModule
      ).sort(),

    /* ======================================
       EXTERNAL SERVICE VERIFICATION
       ====================================== */

    integrations:
      external.map(
        id => ({
          id,

          state:
            "needs_project_verification",

          liveAccess: false
        })
      ),

    /* ======================================
       MISSING ENVIRONMENT SETTINGS
       ====================================== */

    missingSettings:
      [...required]
        .sort()
        .filter(
          key =>
            !env[key]?.trim()
        ),

    /* ======================================
       PRODUCTION AI ASSISTANT
       ====================================== */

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

    /* ======================================
       MANDATORY PRODUCTION VERIFICATION
       ====================================== */

    requiredChecks: [
      "tenant_isolation",

      "empty_live_data",

      "assistant_binding",

      "voice_consent",

      "domain_ownership",

      "production_tests"
    ],

    /* ======================================
       ORIGINAL CUSTOMER-APPROVED SOURCE
       ====================================== */

    sourceDigest:
      source.digest,

    manifestDigest:
      hash(
        JSON.stringify(entries)
      ),

    /* ======================================
       PREVENT PREMATURE PUBLICATION
       ====================================== */

    deploymentAuthorised: false
  };
}
