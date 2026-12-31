import "server-only";

import {
  library
} from "./componentLibrary";

import {
  brainPath,
  apiPath,
  demoSource
} from "./demoAssistant";

import {
  widgetPath,
  widget
} from "./voiceWidget";

import {
  financeIds
} from "./featurePlan";

import {
  digest,
  fingerprint
} from "./knowledgePrivacy";

/* ==========================================
   STOCKAI-CORE TEMPLATE EVIDENCE
   ========================================== */

export const groups: Record<
  string,
  string
> = {
  config: "Build configuration",

  assistant: "Assistant and API",

  voice: "Voice widget",

  ...Object.fromEntries(
    financeIds.map(
      id => [
        id,
        "Finance · " + id
      ]
    )
  )
};

/* ==========================================
   VERIFY GENERATED TEMPLATE CONTENT
   ========================================== */

export function compareTemplates(
  entries: unknown,
  pages: unknown,
  features: string[]
) {
  if (
    !Array.isArray(entries) ||
    !entries.length ||
    entries.length > 512 ||
    !Array.isArray(features)
  ) {
    return null;
  }

  const files =
    new Map<string, string>();

  /* REJECT DUPLICATE OR INVALID FILES */

  for (const e of entries) {
    if (
      typeof e?.path !== "string" ||

      !e.path.trim() ||

      files.has(e.path) ||

      !fingerprint(e.digest)
    ) {
      return null;
    }

    files.set(
      e.path,
      e.digest
    );
  }

  /* VERIFY EXACT SOURCE MATCH */

  const matches = (
    path: string,
    source: string | null
  ) =>
    typeof source === "string" &&
    files.get(path) === digest(source);

  try {
    const checks: Record<
      string,
      boolean
    > = {
      config:
        library.length > 0 &&

        library.every(
          t =>
            matches(
              t.path,
              t.source
            )
        ),

      assistant:
        [
          brainPath,
          apiPath
        ].every(
          p =>
            matches(
              p,
              demoSource(p, pages)
            )
        ),

      voice:
        matches(
          widgetPath,
          widget
        )
    };

    /* VERIFY FINANCIAL COMPONENTS */

    for (const id of financeIds) {
      if (!features.includes(id)) {
        continue;
      }

      checks[id] = [
        "src/server/features/" +
          id +
          ".ts",

        "src/app/api/features/" +
          id +
          "/route.ts"
      ].every(
        p =>
          matches(
            p,
            demoSource(p, pages)
          )
      );
    }

    return checks;
  } catch {
    return null;
  }
}
