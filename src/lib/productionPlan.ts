import {
  supports,
  platformTemplate
} from "./websiteProviderScope";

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
   STOCKAI-PRO PRODUCTION PLANNING
   ========================================== */

type Design = {
  requirements?: unknown;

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

  const ids = design.modules.map(
    module => module.id
  );

  const a = design.assistant;

  /* MANDATORY AI AND VOICE */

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

  /* PRODUCTION DATABASE REQUIREMENTS */

  const database = databasePlan({
    owner,

    project,

    mode: "live",

    delivery: "production",

    approvedIds: ids
  });

  const entries = verifySource(
    source,
    chunks,
    true
  );

  const data =
    Buffer.concat(chunks);

  const files =
    new Map<string, string>();

  const changes: {
    path: string;
    reason: string;
  }[] = [];

  let offset = 0;

  /* ========================================
     VERIFY APPROVED SOURCE CONTENT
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

    files.set(path, text);

    if (!path.startsWith("src/")) {
      continue;
    }

    const feature = path.match(
      /^src\/(?:server\/features\/(\w+)\.ts|app\/api\/features\/(\w+)\/route\.ts)$/
    );

    const id =
      feature?.[1] ??
      feature?.[2];

    if (
      id &&
      !ids.includes(id)
    ) {
      throw Error(
        "Unapproved feature"
      );
    }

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

  /* VERIFY REQUIRED FEATURE FILES */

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

  /* VERIFY NATIVE STOREFRONT SERVICES */

  bindStore(
    files,
    source,
    ids
  );

  for (const module of design.modules) {
    if (
      ![
        "shop",
        "booking"
      ].includes(module.id) &&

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
     VERIFY EXTERNAL INTEGRATION SCOPE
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
        .map(item => item.id)
        .sort()
    )
  ) {
    throw Error(
      "Integration scope changed"
    );
  }

  /* ========================================
     IDENTIFY SUPPORTED PLATFORM SERVICES
     ======================================== */

  const managed = external.filter(
    id => {
      if (
        !supports(
          id,
          design.requirements
        )
      ) {
        return false;
      }

      if (
        id === "payments" &&
        !ids.includes("shop")
      ) {
        return false;
      }

      return [
        "src/server/features/" +
          id +
          ".ts",

        "src/app/api/features/" +
          id +
          "/route.ts"
      ].every(
        path =>
          files.get(path) ===
          platformTemplate(
            path,
            design.requirements
          )
      );
    }
  );

  /* ========================================
     REQUIRED PLATFORM CONFIGURATION
     ======================================== */

  const required = new Set([
    "FIREBASE_ADMIN_PROJECT_ID",
    "FIREBASE_ADMIN_CLIENT_EMAIL",
    "FIREBASE_ADMIN_PRIVATE_KEY",
    "OPENAI_API_KEY"
  ]);

  if (ids.includes("files")) {
    required.add(
      "FIREBASE_STORAGE_BUCKET"
    );
  }

  if (ids.includes("payments")) {
    required.add(
      "PAYSTACK_SECRET_KEY"
    );
  }

  if (ids.includes("email")) {
    required.add(
      "RESEND_API_KEY"
    );

    required.add(
      "RESEND_FROM"
    );
  }

  if (managed.includes("email")) {
    required.add(
      "CRON_SECRET"
    );

    required.add(
      "WEBSITE_ENQUIRY_MAIL_ENABLED"
    );
  }

  /* ========================================
     RETURN VERIFIED PRODUCTION PLAN
     ======================================== */

  return {
    schema: 1,

    ...(
      managed.length
        ? {
            managedServices: managed
          }
        : {}
    ),

    root: database.root,

    modules: database.approved,

    collections:
      database.collections.map(
        collection => ({
          name: collection.name,

          service: collection.service,

          appendOnly:
            collection.appendOnly,

          index: collection.index
        })
      ),

    databasePolicy: {
      default: "deny",

      clientAccess: false,

      importDemoData: false
    },

    domain: design.domain,

    changes,

    finance:
      ids.filter(financialModule)
        .sort(),

    integrations:
      external
        .filter(
          id => !managed.includes(id)
        )
        .map(
          id => ({
            id,

            state:
              "needs_project_verification",

            liveAccess: false
          })
        ),

    missingSettings:
      [...required]
        .sort()
        .filter(
          key =>
            key ===
            "WEBSITE_ENQUIRY_MAIL_ENABLED"

              ? env[key] !== "true"

              : !env[key]?.trim()
        ),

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

    requiredChecks: [
      "tenant_isolation",

      "empty_live_data",

      "assistant_binding",

      "voice_consent",

      "domain_ownership",

      "production_tests"
    ],

    sourceDigest: source.digest,

    manifestDigest:
      hash(
        JSON.stringify(entries)
      ),

    deploymentAuthorised: false
  };
}
