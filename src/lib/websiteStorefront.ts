import "server-only";

import ts from "typescript";

import {
  hash
} from "./previewAccess.mjs";

/* ==========================================
   STOCKAI-PRO
   AUTOMATED WEBSITE SERVICE CONNECTIONS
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
   REUSABLE WEBSITE PREVIEW COMPONENTS
   ========================================== */

export function storeTemplate(
  path: string
) {
  if (path === service) {
    return [
      "export function catalogue() {",

      '  return [{ name: "Example product", priceMinor: 10000, currency: "ZAR" }];',

      "}",

      ""
    ].join("\n");
  }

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

  /* BOOKING PREVIEW SERVICE */

  if (
    path ===
      "src/server/features/booking.ts"
  ) {
    return (
      "export function availableTimes() { return []; }\n"
    );
  }

  /* BOOKING PREVIEW ENDPOINT */

  if (
    path ===
      "src/app/api/features/booking/route.ts"
  ) {
    return (
      "export async function GET() { return Response.json({ slots: [], ordering: false }); }\n"
    );
  }

  return null;
}

/* ==========================================
   AUTOMATIC CUSTOMER WEBSITE CONNECTION
   ========================================== */

export function bindStore(
  files: Map<string, string>,

  source: Record<string, any>,

  approved?: string[]
) {
  const text = files.get(layout) ?? "";

  const actions: string[] = [];

  const {
    owner,
    project,
    job,
    receipt
  } = source;

  const id = hash(
    JSON.stringify([
      "live",
      owner,
      project,
      job,
      receipt
    ])
  );

  /* ========================================
     IDENTIFY APPROVED WEBSITE SERVICES
     ======================================== */

  for (const key of ["shop", "booking"]) {
    const a =
      "src/server/features/" +
      key +
      ".ts";

    const b =
      "src/app/api/features/" +
      key +
      "/route.ts";

    const present =
      files.has(a) ||
      files.has(b);

    if (
      approved &&
      approved.includes(key) !== present
    ) {
      throw Error(
        "Website scope mismatch"
      );
    }

    if (!present) {
      continue;
    }

    if (
      files.get(a) !== storeTemplate(a) ||
      files.get(b) !== storeTemplate(b)
    ) {
      throw Error(
        "Unverified " + key + " template"
      );
    }

    const path =
      key === "shop"
        ? "shop"
        : "book";

    const label =
      key === "shop"
        ? "View catalogue"
        : "Book an appointment";

    /* CREATE INACTIVE SERVICE LOCATION */

    actions.push(
      '<span data-stockai-action="' +
      key +
      '" data-release="' +
      id +
      '" data-path="' +
      path +
      '" data-label="' +
      label +
      '" />'
    );

    /* REMOVE DEMONSTRATION PRODUCT DATA */

    files.set(
      a,

      key === "shop"

        ? "export function catalogue() { return []; }\n"

        : storeTemplate(a)!
    );

    /* DISABLE GENERATED PREVIEW ENDPOINTS */

    files.set(
      b,

      "export async function GET() { return new Response(null, { status: 404 }); }\n"
    );
  }

  /* ========================================
     PRESERVE INFORMATIONAL WEBSITES
     ======================================== */

  if (
    !actions.length &&
    !text.includes(marker)
  ) {
    return;
  }

  /* ========================================
     VERIFY CUSTOMER RELEASE IDENTITY
     ======================================== */

  if (
    !actions.length ||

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
      ) ||

    (
      source.reviewId !== undefined &&
      source.reviewId !== id
    )
  ) {
    throw Error(
      "Invalid release"
    );
  }

  /* ========================================
     PREVENT UNAPPROVED SERVICE CONNECTIONS
     ======================================== */

  for (
    const [path, code] of files
  ) {
    if (!path.startsWith("src/")) {
      continue;
    }

    if (
      /features\/(shop|booking)\b|\/(shop|book)\/|\bExample product\b|data-stockai-action/i.test(
        code
      ) ||

      (
        path !== layout &&
        code.includes(marker)
      )
    ) {
      throw Error(
        "Unexpected website action"
      );
    }
  }

  /* ========================================
     ANALYSE WEBSITE LAYOUT STRUCTURE
     ======================================== */

  const tree = ts.createSourceFile(
    layout,

    text,

    ts.ScriptTarget.Latest,

    true,

    ts.ScriptKind.TSX
  );

  const bodies: ts.JsxElement[] = [];

  const slots:
    ts.JsxSelfClosingElement[] = [];

  function visit(node: ts.Node) {
    if (
      ts.isJsxElement(node) &&

      node.openingElement
        .tagName.getText(tree) === "body"
    ) {
      bodies.push(node);
    }

    if (
      ts.isJsxSelfClosingElement(node) &&

      node.tagName.getText(tree) === "span" &&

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
     VERIFY UNAMBIGUOUS WEBSITE STRUCTURE
     ======================================== */

  if (
    bodies.length !== 1 ||

    slots.length > 1 ||

    text.split(marker).length !==
      slots.length + 1
  ) {
    throw Error(
      "Ambiguous website layout"
    );
  }

  const body = bodies[0];

  const slot = slots[0];

  /* ========================================
     AUTOMATIC NAVIGATION DETECTION
     ======================================== */

  const nav = body.children.find(
    (node): node is ts.JsxElement =>
      ts.isJsxElement(node) &&

      node.openingElement
        .tagName.getText(tree) === "nav"
  );

  if (
    slot &&
    (
      !ts.isJsxElement(slot.parent) ||

      slot.parent.openingElement
        .tagName.getText(tree) !== "nav" ||

      slot.pos < body.openingElement.end ||

      slot.end > body.closingElement.pos
    )
  ) {
    throw Error(
      "Invalid catalogue placement"
    );
  }

  /* ========================================
     DETERMINE AUTOMATIC INSERTION POSITION
     ======================================== */

  const start = slot
    ? slot.getStart(tree)

    : nav
      ? nav.closingElement.getStart(tree)

      : body.openingElement.end;

  const links = actions.join(" ");

  /* CREATE NAVIGATION WHEN REQUIRED */

  const insert =
    slot || nav

      ? links

      : '<nav aria-label="Online services">' +
        links +
        "</nav>";

  /* PRESERVE THE APPROVED WEBSITE CONTENT */

  files.set(
    layout,

    text.slice(0, start) +

    insert +

    text.slice(slot?.end ?? start)
  );
}
