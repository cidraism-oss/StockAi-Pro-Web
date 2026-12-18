import {
  databasePlan
} from "./databasePlan";

import {
  modules
} from "./databaseSchema";

type Scope =
  Parameters<typeof databasePlan>[0];

type WebsiteDesign = {
  needsReview: boolean;

  moduleIds: readonly string[];

  pages: readonly {
    title: string;

    path: string;
  }[];
};

type FileTask = {
  path: string;

  purpose: string;

  dependsOn: string[];
};

// Call only after the server verifies
// the design receipt and approved scope.

export function websiteSourcePlan(
  scope: Scope,
  design: WebsiteDesign
) {
  if (
    design.needsReview !== false ||
    !Array.isArray(design.moduleIds) ||
    !Array.isArray(design.pages) ||
    !design.pages.length
  ) {
    throw new Error(
      "A reviewed website design with pages is required"
    );
  }

  const database =
    databasePlan(scope);

  const ids = new Set(
    design.moduleIds
  );

  if (
    ids.size !== design.moduleIds.length ||
    ids.size !== database.approved.length ||
    database.approved.some(
      id => !ids.has(id)
    )
  ) {
    throw new Error(
      "Design differs from approved scope"
    );
  }

  const pages = design.pages.map(
    ({
      title,
      path
    }) => {
      if (
        typeof title !== "string" ||
        !title.trim() ||
        typeof path !== "string" ||
        path.length > 240 ||
        (
          path !== "/" &&
          !/^\/[a-z0-9-]+(?:\/[a-z0-9-]+)*$/.test(
            path
          )
        ) ||
        /^\/(api|_next)(\/|$)/.test(
          path
        ) ||
        path.split("/").some(
          part =>
            /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(
              part
            )
        )
      ) {
        throw new Error(
          "Invalid or reserved website route"
        );
      }

      return {
        title: title.trim(),

        path
      };
    }
  );

  if (
    !pages.some(
      page => page.path === "/"
    )
  ) {
    throw new Error(
      "Missing homepage"
    );
  }

  const files: FileTask[] = [];

  const seen = new Set<string>();

  function add(
    path: string,
    purpose: string,
    ...dependencies: string[]
  ) {
    const dependsOn = [
      ...new Set(dependencies)
    ];

    if (
      seen.has(path) ||
      dependsOn.some(
        dep => !seen.has(dep)
      )
    ) {
      throw new Error(
        "Duplicate file or unresolved dependency " +
        path
      );
    }

    seen.add(path);

    files.push({
      path,

      purpose,

      dependsOn
    });

    return path;
  }

  const pkg = add(
    "package.json",

    "Next.js dependencies and build scripts"
  );

  const ts = add(
    "tsconfig.json",

    "Strict TypeScript settings",

    pkg
  );

  const copy = add(
    "src/lib/translations.ts",

    "All user-facing text and voice prompts",

    ts
  );

  const css = add(
    "src/app/globals.css",

    "Responsive accessible theme",

    pkg
  );

  const access = add(
    "src/server/access.ts",

    "Verify actor and project permissions",

    ts
  );

  const data = add(
    "src/server/data.ts",

    "Enforce database plan and audit writes",

    access
  );

  const brain = add(
    "src/server/assistant.ts",

    "Scoped AI and opt-in memory",

    data
  );

  const api = add(
    "src/app/api/assistant/route.ts",

    "Authenticated AI and voice requests",

    brain
  );

  const widget = add(
    "src/components/Assistant.tsx",

    "Text and voice controls",

    copy,

    api
  );

  const services = new Map<
    string,
    string
  >([
    [
      "ai",
      brain
    ],

    [
      "voice",
      api
    ]
  ]);

  const visiting =
    new Set<string>();

  function service(
    id: string
  ): string {
    const existing =
      services.get(id);

    if (existing) {
      return existing;
    }

    if (
      !ids.has(id) ||
      visiting.has(id)
    ) {
      throw new Error(
        "Invalid dependency " + id
      );
    }

    visiting.add(id);

    const deps =
      modules[id].requires.map(
        service
      );

    const path = add(
      "src/server/features/" +
      id +
      ".ts",

      id === "domain"
        ? "Existing domain status only. No purchasing"
        : "Implement " + id,

      data,

      ...deps
    );

    visiting.delete(id);

    services.set(
      id,
      path
    );

    return path;
  }

  const endpoints: string[] = [];

  for (
    const id
    of database.approved
  ) {
    if (
      id === "ai" ||
      id === "voice"
    ) {
      continue;
    }

    endpoints.push(
      add(
        "src/app/api/features/" +
        id +
        "/route.ts",

        "Authorize and validate " +
        id +
        " requests",

        access,

        service(id)
      )
    );
  }

  const layout = add(
    "src/app/layout.tsx",

    "Navigation and shared assistant",

    css,

    copy,

    widget
  );

  const routes = pages.map(
    page =>
      add(
        "src/app" +
        (
          page.path === "/"
            ? ""
            : page.path
        ) +
        "/page.tsx",

        "Render approved route " +
        page.path,

        layout,

        copy,

        ...endpoints
      )
  );

  add(
    "tests/website.test.ts",

    "Check routes, permissions, isolation and approved scope",

    ...routes,

    data,

    api
  );

  return {
    version: 1,

    target: "website",

    database,

    pages,

    files
  };
}
