import { databasePlan } from "./databasePlan";

import {
  modules,
  financialModule
} from "./databaseSchema";

type Scope = Parameters<typeof databasePlan>[0];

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

const tasks: Record<string, string> = {
  ledger:
    "Compute account balances from balanced journals and reject duplicate source keys",

  reports:
    "Aggregate posted debits and credits by account and reporting period",

  invoices:
    "Compute customer balances from invoice totals less allocated receipts",

  suppliers:
    "Compute supplier balances from expenses less disbursements",

  costing:
    "Sum quantity times unit cost by run and divide by positive output units",

  payroll:
    "Summarise approved gross and net pay by period without personal identifiers",

  bank:
    "Reconcile statement amounts against matches and flag unmatched or overallocated lines",

  tax:
    "Summarise draft tax lines by category and rule version without filing",

  stock:
    "Calculate on-hand units and movement value by SKU and location"
};

export function websiteSourcePlan(
  scope: Scope,
  design: WebsiteDesign
) {
  if (
    design.needsReview !== false ||
    !Array.isArray(design.moduleIds) ||
    !Array.isArray(design.pages) ||
    !design.pages.length ||
    design.pages.length > 100
  ) {
    throw Error(
      "A reviewed website design with pages is required"
    );
  }

  const database = databasePlan(scope);

  const ids = new Set(design.moduleIds);

  if (
    !ids.has("ai") ||
    !ids.has("voice") ||
    ids.size !== design.moduleIds.length ||
    ids.size !== database.approved.length ||
    database.approved.some(id => !ids.has(id))
  ) {
    throw Error(
      "Design differs from approved scope"
    );
  }

  const pages = design.pages.map(
    ({ title, path }) => {
      if (
        typeof title !== "string" ||
        !title.trim() ||
        title.length > 240 ||
        /[\x00-\x1f\x7f]/.test(title) ||
        typeof path !== "string" ||
        path.length > 240 ||
        !/^\/(?:[a-z0-9-]+(?:\/[a-z0-9-]+)*)?$/.test(path) ||
        /^\/(api|_next)(\/|$)/.test(path) ||
        path.split("/").some(
          part =>
            /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(part)
        )
      ) {
        throw Error(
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
    pages[0].path !== "/" ||
    new Set(pages.map(p => p.path)).size !== pages.length
  ) {
    throw Error(
      "Check homepage and duplicate routes"
    );
  }

  const files: FileTask[] = [];
  const seen = new Set<string>();

  function add(
    path: string,
    purpose: string,
    ...deps: string[]
  ) {
    const dependsOn = [...new Set(deps)];

    if (
      seen.has(path) ||
      dependsOn.some(dep => !seen.has(dep))
    ) {
      throw Error(
        "Duplicate file or unresolved dependency " + path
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

  const financial = ids.has("ledger");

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

    financial
      ? "Export async authorizeFinance(req: Request, moduleId: string): Promise<boolean>. " +
        "Require verified project membership and module permission, with separate payroll access. " +
        "Deny by default when identity cannot be verified. Never trust client role headers."
      : "Verify actor and project permissions",

    ts
  );

  const data = add(
    "src/server/data.ts",

    "Enforce database plan and audit writes" +
      (
        financial
          ? ". Demo uses synthetic local fixtures only. No live books or credentials."
          : ""
      ),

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

  const services = new Map<string, string>([
    ["ai", brain],
    ["voice", api]
  ]);

  const visiting = new Set<string>();

  function service(id: string): string {
    const existing = services.get(id);

    if (existing) {
      return existing;
    }

    if (!ids.has(id) || visiting.has(id)) {
      throw Error("Invalid dependency " + id);
    }

    visiting.add(id);

    const deps = modules[id].requires.map(service);

    let purpose =
      id === "domain"
        ? "Existing domain status only. No purchasing"
        : "Implement " + id;

    if (id === "shop") {
      purpose =
        "Provide read-only synthetic catalogue examples. " +
        "No live orders, customer details or payment processing.";
    }

    if (financialModule(id)) {
      if (!tasks[id]) {
        throw Error(
          "Missing financial implementation instructions"
        );
      }

      purpose =
        tasks[id] +
        ". Export async function preview() returning JSON-safe aggregates. " +
        "Use synthetic data only, safe integer minor units, separate currencies and no writes.";
    }

    const path = add(
      "src/server/features/" + id + ".ts",
      purpose,
      data,
      ...deps
    );

    visiting.delete(id);
    services.set(id, path);

    return path;
  }

  const endpoints: string[] = [];
  const internal: string[] = [];

  for (const id of database.approved) {
    if (id === "ai" || id === "voice") {
      continue;
    }

    const privateApi = financialModule(id);

    const path = add(
      "src/app/api/features/" + id + "/route.ts",

      privateApi
        ? "Read-only private financial demo"
        : "Authorize and validate " + id + " requests",

      access,
      service(id)
    );

    if (
      privateApi ||
      (financial && id === "auth")
    ) {
      internal.push(path);
    } else {
      endpoints.push(path);
    }
  }

  const shop = ids.has("shop");

  const layout = add(
    "src/app/layout.tsx",

    "Default function returning html with <Assistant /> directly inside body. Import from @/components/Assistant" +
      (
        shop
          ? ". Include one empty <span data-stockai-catalogue='active' /> in the navigation for production binding. Do not hardcode a store URL, cart or checkout."
          : ". Omit store, cart and checkout controls."
      ),

    css,
    copy,
    widget
  );

  const routes = pages.map(page =>
    add(
      "src/app" +
        (page.path === "/" ? "" : page.path) +
        "/page.tsx",

      "Render approved route " +
        page.path +
        (
          financial
            ? ". Public content only. Never call private finance APIs or embed financial records."
            : ""
        ),

      layout,
      copy,
      ...endpoints
    )
  );

  add(
    "tests/website.test.ts",

    "Check routes, permissions, isolation and approved scope" +
      (
        financial
          ? ". Test unauthorised finance access, read-only methods and synthetic calculations."
          : ""
      ),

    ...routes,
    data,
    api,
    ...internal
  );

  return {
    version: 1,
    target: "website",
    database,
    pages,
    files
  };
}
