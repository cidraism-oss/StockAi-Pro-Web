import "server-only";

import {
  createHash
} from "node:crypto";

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

export const groups: Record<
  string,
  string
> = {
  config:
    "Build configuration",

  assistant:
    "Assistant and API",

  voice:
    "Voice widget",

  ...Object.fromEntries(
    financeIds.map(
      id => [
        id,
        "Finance · " + id
      ]
    )
  )
};

export function compareTemplates(
  entries: unknown,
  pages: unknown,
  features: string[]
) {
  if (
    !Array.isArray(entries) ||

    !entries.length ||

    entries.length > 512
  ) {
    return null;
  }

  const files =
    new Map<string, string>();

  for (const e of entries) {
    if (
      typeof e?.path !== "string" ||

      files.has(e.path) ||

      typeof e.digest !== "string" ||

      !/^[a-f0-9]{64}$/.test(
        e.digest
      )
    ) {
      return null;
    }

    files.set(
      e.path,
      e.digest
    );
  }

  function matches(
    path: string,
    source: string | null
  ) {
    return (
      source !== null &&

      files.get(path) ===
        createHash("sha256")
          .update(
            JSON.stringify(source)
          )
          .digest("hex")
    );
  }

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

              demoSource(
                p,
                pages
              )
            )
        ),

      voice:
        matches(
          widgetPath,
          widget
        )
    };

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

            demoSource(
              p,
              pages
            )
          )
      );
    }

    return checks;
  } catch {
    return null;
  }
}
