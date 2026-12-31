import type { AIResult } from "./aiProviders";
import type { Attempt } from "./buildRouter";

export async function assembleWebsite(
  input: string,
  signal: AbortSignal
): Promise<Attempt<AIResult>> {
  const miss = {
    kind: "miss"
  } as const;

  const stop = {
    kind: "stop",
    reason: "invalid-layout"
  } as const;

  if (signal.aborted) {
    return {
      kind: "stop",
      reason: "cancelled"
    };
  }

  let data;

  try {
    data = JSON.parse(input);
  } catch {
    return stop;
  }

  const path = "src/app/layout.tsx";

  if (data?.file?.path !== path) {
    return miss;
  }

  const {
    pages,
    paths,
    dependencies,
    requirements
  } = data;

  if (typeof requirements?.product !== "string") {
    return miss;
  }

  const layouts = requirements.product
    .split(/\r?\n/)
    .filter(
      (s: string) =>
        /^\s*layout\s*:/i.test(s)
    );

  if (
    layouts.length !== 1 ||
    !/^layout:\s*StockAI Standard$/i.test(
      layouts[0].trim()
    )
  ) {
    return miss;
  }

  if (
    !Array.isArray(paths) ||
    !paths.includes(path) ||
    new Set(paths).size !== paths.length ||
    !Array.isArray(pages) ||
    !pages.length ||
    pages.length > 100 ||
    !Array.isArray(dependencies) ||
    data.assistant?.enabled !== true ||
    data.assistant.voice !== true
  ) {
    return stop;
  }

  const widget = dependencies.find(
    d =>
      d?.path === "src/components/Assistant.tsx"
  );

  if (
    typeof widget?.source !== "string" ||
    !/^export default function Assistant\(\s*\)/m.test(
      widget.source
    )
  ) {
    return miss;
  }

  const links: string[] = [];
  const seen = new Set<string>();

  for (const page of pages) {
    const route = page?.path;
    const title = page?.title;

    if (
      route !== (
        links.length
          ? "/page-" + (links.length + 1)
          : "/"
      ) ||

      !paths.includes(
        "src/app" +
        (route === "/" ? "" : route) +
        "/page.tsx"
      ) ||

      typeof title !== "string" ||
      !title.trim() ||
      title.length > 240 ||
      /[\x00-\x1f\x7f]|data-stockai-/i.test(title)
    ) {
      return stop;
    }

    const key = title
      .normalize("NFKC")
      .trim()
      .toLowerCase();

    if (seen.has(key)) {
      return stop;
    }

    seen.add(key);

    links.push(
      '<a href="' +
      route +
      '">{' +
      JSON.stringify(title).replace(/</g, "\\u003c") +
      "}</a>"
    );
  }

  const shop = paths.includes(
    "src/server/features/shop.ts"
  );

  if (
    shop !== paths.includes(
      "src/app/api/features/shop/route.ts"
    )
  ) {
    return stop;
  }

  if (shop) {
    links.push(
      '<span data-stockai-catalogue="active" />'
    );
  }

  const source = [
    'import "./globals.css";',

    'import type { ReactNode } from "react";',

    'import Assistant from "@/components/Assistant";',

    "export default function Layout({children}: {children: ReactNode}) {",

    '  return <html lang="en"><body>',

    '    <nav style={{display:"flex",flexWrap:"wrap",gap:"1rem",padding:"1rem"}}>',

    ...links.map(link => "      " + link),

    "    </nav>",

    "    {children}",

    "    <Assistant />",

    "  </body></html>;",

    "}",

    ""
  ].join("\n");

  return {
    kind: "candidate",

    value: {
      incoming: 0,
      outgoing: 0,

      value: {
        path,
        source
      }
    }
  };
}
