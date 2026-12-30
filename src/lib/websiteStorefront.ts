import "server-only";

import ts from "typescript";

import {
  hash
} from "./previewAccess.mjs";

/* ==========================================
   STOCKAI-PRO
   WEBSITE STOREFRONT GENERATION
   AND PRODUCTION CONNECTION
   ========================================== */

const service =
  "src/server/features/shop.ts";

const endpoint =
  "src/app/api/features/shop/route.ts";

const layout =
  "src/app/layout.tsx";

const marker =
  "data-stockai-catalogue";

/* ==========================================
   REUSABLE SHOP PREVIEW COMPONENTS
   ========================================== */

export function storeTemplate(
  path: string
) {
  /* PREVIEW PRODUCT CATALOGUE */

  if (path === service) {
    return [
      "export function catalogue() {",

      '  return [{ name: "Example product", priceMinor: 10000, currency: "ZAR" }];',

      "}",

      ""
    ].join("\n");
  }

  /* READ-ONLY PREVIEW CATALOGUE ENDPOINT */

  if (path === endpoint) {
    return [
      'import { catalogue } from "../../../../server/features/shop";',

      'export const dynamic = "force-dynamic";',

      "export async function GET() {",

      '  return Response.json({ products: catalogue(), ordering: false },',

      '    { headers: { "Cache-Control": "no-store" } });',

      "}",

      ""
    ].join("\n");
  }

  return null;
}

/* ==========================================
   CONNECT APPROVED CUSTOMER STOREFRONT
   ========================================== */

export function bindStore(
  files: Map<string, string>,

  source: Record<string, any>,

  approved?: boolean
) {
  const text = files.get(layout) ?? "";

  const present =
    files.has(service) ||
    files.has(endpoint) ||
    text.includes(marker);

  /* ========================================
     PRESERVE INFORMATIONAL WEBSITES
     ======================================== */

  if (!present && !approved) {
    return;
  }

  /* ========================================
     VERIFY APPROVED SHOP COMPONENTS
     ======================================== */

  if (
    approved === false ||

    files.get(service) !==
      storeTemplate(service) ||

    files.get(endpoint) !==
      storeTemplate(endpoint)
  ) {
    throw Error(
      "Unverified storefront"
    );
  }

  /* ========================================
     VERIFY CUSTOMER AND PROJECT IDENTITY
     ======================================== */

  const {
    owner,
    project,
    job,
    receipt
  } = source;

  if (
    typeof owner !== "string" ||

    !owner ||

    !/^brief-[a-f0-9]{64}$/.test(job) ||

    !/^package-v1-[a-f0-9]{64}$/.test(
      receipt
    ) ||

    project !==
      "project-" +
      hash(
        JSON.stringify([
          owner,
          job,
          "live"
        ])
      )
  ) {
    throw Error(
      "Invalid storefront scope"
    );
  }

  /* ========================================
     GENERATE VERIFIED LIVE RELEASE ID
     ======================================== */

  const id = hash(
    JSON.stringify([
      "live",
      owner,
      project,
      job,
      receipt
    ])
  );

  if (
    source.reviewId !== undefined &&
    source.reviewId !== id
  ) {
    throw Error(
      "Storefront release mismatch"
    );
  }

  /* ========================================
     PREVENT UNAPPROVED SHOP REFERENCES
     ======================================== */

  for (
    const [path, code] of files
  ) {
    if (
      !path.startsWith("src/") ||
      path === service ||
      path === endpoint
    ) {
      continue;
    }

    if (
      /features\/shop\b|\/shop\/|\bExample product\b/i.test(
        code
      ) ||

      (
        path !== layout &&
        code.includes(marker)
      )
    ) {
      throw Error(
        "Unexpected store reference"
      );
    }
  }

  /* ========================================
     ANALYSE APPROVED WEBSITE LAYOUT
     ======================================== */

  const tree = ts.createSourceFile(
    layout,

    text,

    ts.ScriptTarget.Latest,

    true,

    ts.ScriptKind.TSX
  );

  const slots:
    ts.JsxSelfClosingElement[] = [];

  function visit(node: ts.Node) {
    if (
      ts.isJsxSelfClosingElement(node) &&

      node.tagName.getText(tree) ===
        "span" &&

      ts.isJsxElement(node.parent) &&

      node.parent.openingElement
        .tagName.getText(tree) === "nav" &&

      node.attributes.properties.length === 1
    ) {
      const attr =
        node.attributes.properties[0];

      if (
        ts.isJsxAttribute(attr) &&

        attr.name.getText(tree) === marker &&

        attr.initializer &&

        ts.isStringLiteral(
          attr.initializer
        ) &&

        attr.initializer.text === "active"
      ) {
        slots.push(node);
      }
    }

    ts.forEachChild(
      node,
      visit
    );
  }

  visit(tree);

  /* ========================================
     VERIFY UNIQUE NAVIGATION CONNECTION
     ======================================== */

  if (
    slots.length !== 1 ||

    text.split(marker).length !== 2
  ) {
    throw Error(
      "Expected one navigation catalogue slot"
    );
  }

  const slot = slots[0];

  /* ========================================
     GENERATE CUSTOMER CATALOGUE LINK
     ======================================== */

  const link =
    '<a href="https://www.stockai-pro.co.za/shop/' +
    id +
    '" rel="noreferrer">View catalogue</a>';

  /* PRESERVE EXISTING WEBSITE LAYOUT */

  files.set(
    layout,

    text.slice(
      0,
      slot.getStart(tree)
    ) +

    link +

    text.slice(slot.end)
  );

  /* ========================================
     REMOVE PREVIEW PRODUCT INFORMATION
     ======================================== */

  files.set(
    service,

    "export function catalogue() { return []; }\n"
  );

  /* DISABLE THE GENERATED PREVIEW ENDPOINT */

  files.set(
    endpoint,

    "export async function GET() { return new Response(null, { status: 404 }); }\n"
  );
}
