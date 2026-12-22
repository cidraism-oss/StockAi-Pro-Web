import "server-only";

import {
  library
} from "./componentLibrary";

import {
  demoSource
} from "./demoAssistant";

import {
  websiteSourcePlan
} from "./sourcePlan";

import {
  inspectSources
} from "./sourceInspection";

export function internalSource(
  owner: string,
  project: string,
  name: string,
  paths: string[],
  copy: string[],
  expected: string[]
) {
  const moduleIds = [
    "ai",
    "voice"
  ];

  const pages = paths.map(
    path => ({
      path,

      title:
        path === "/"
          ? "Home"
          : path
              .slice(1)
              .replace(/[-/]/g, " ")
    })
  );

  const plan = websiteSourcePlan(
    {
      owner,

      project,

      mode: "test",

      delivery: "demo",

      approvedIds: moduleIds
    },

    {
      needsReview: false,

      moduleIds,

      pages
    }
  );

  if (
    JSON.stringify(
      plan.files.map(f => f.path)
    ) !== JSON.stringify(expected)
  ) {
    throw Error("Plan changed");
  }

  const files = new Map<string, string>();

  for (const item of library) {
    files.set(
      item.path,
      item.source
    );
  }

  for (const path of expected) {
    const source = demoSource(
      path,
      pages
    );

    if (source !== null) {
      files.set(path, source);
    }
  }

  const content = pages.map(
    (p, i) => ({
      ...p,
      body: copy[i]
    })
  );

  files.set(
    "src/lib/translations.ts",

    "export const assistantLabels = { en: { open: \"Ask CORE\" } };\n" +

    "export const site = " +

    JSON.stringify({
      name,
      pages: content
    }) +

    ";\n"
  );

  files.set(
    "src/server/access.ts",

    `export function publicPath(path: string) {
  return ${JSON.stringify(paths)}.includes(path);
}`
  );

  files.set(
    "src/server/data.ts",

    `import { publicPath } from "./access";
import { site } from "../lib/translations";

export function readPage(path: string) {
  if (!publicPath(path)) {
    throw Error("Unknown page");
  }

  const page = site.pages.find(
    p => p.path === path
  );

  if (!page) {
    throw Error("Missing page");
  }

  return page;
}`
  );

  files.set(
    "src/app/layout.tsx",

    `import "./globals.css";

import Assistant from "@/components/Assistant";

import { site } from "@/lib/translations";

export default function Layout({
  children
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <header>
          <strong>{site.name}</strong>

          <nav>
            {site.pages.map(p => (
              <a key={p.path} href={p.path}>
                {p.title}
              </a>
            ))}
          </nav>
        </header>

        {children}

        <Assistant />
      </body>
    </html>
  );
}`
  );

  files.set(
    "src/app/globals.css",

    `body {
  margin: 0;
  background: #071326;
  color: #effaff;
  font: 18px/1.65 system-ui;
}

header,
main {
  max-width: 68rem;
  margin: auto;
  padding: 2rem;
  overflow-wrap: anywhere;
}

header {
  border-bottom: 1px solid #245471;
}

nav {
  display: flex;
  gap: 1rem;
  flex-wrap: wrap;
}

a {
  color: #79e7ff;
  text-transform: capitalize;
}

main {
  padding-block: 10vh;
}

h1 {
  font-size: clamp(2rem, 6vw, 5rem);
  line-height: 1.1;
  text-transform: capitalize;
}

main p {
  max-width: 65ch;
  white-space: pre-wrap;
  color: #c7dcef;
}`
  );

  for (const path of paths) {
    files.set(
      "src/app" +

        (
          path === "/"
            ? ""
            : path
        ) +

        "/page.tsx",

      `import { site } from "@/lib/translations";

import { readPage } from "@/server/data";

export default function Page() {
  const page = readPage(
    ${JSON.stringify(path)}
  );

  return (
    <main>
      <h1>
        {page.path === "/"
          ? site.name
          : page.title}
      </h1>

      <p>
        {page.body}
      </p>
    </main>
  );
}`
    );
  }

  files.set(
    "tests/website.test.ts",

    `import test from "node:test";

import assert from "node:assert/strict";

import { readPage } from "../src/server/data";

import { answer } from "../src/server/assistant";

test("directory and public routes", () => {
  for (const path of ${JSON.stringify(paths)}) {
    const page = readPage(path);

    assert.ok(
      page.body.trim()
    );

    assert.ok(
      answer(page.title).links.some(
        p => p.path === path
      )
    );
  }

  assert.throws(
    () => readPage("/api/private")
  );
});`
  );

  if (
    files.size !== expected.length ||

    expected.some(
      path => !files.has(path)
    )
  ) {
    throw Error("Incomplete source");
  }

  const findings = inspectSources(files);

  if (findings.length) {
    throw Error(findings[0]);
  }

  return [...files];
}
