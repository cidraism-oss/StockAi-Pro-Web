import {
  bindStore
} from "./websiteStorefront";

import "server-only";

import {
  hash
} from "./previewAccess.mjs";

import {
  verifySource
} from "./releaseSource.mjs";

import {
  apiPath,
  brainPath,
  demoSource
} from "./demoAssistant";

import {
  widget,
  widgetPath
} from "./voiceWidget";

/* ==========================================
   STOCKAI-PRO
   PRODUCTION WEBSITE SOURCE CONVERSION
   ========================================== */

/* ==========================================
   GENERATE PRODUCTION ASSISTANT CONNECTION
   ========================================== */

function liveRoute(
  route: string,

  product: string,

  pack: string
) {
  const marker = "answer(text),";

  /* VERIFY EXISTING ASSISTANT TEMPLATE */

  if (
    route.split(marker).length !== 2
  ) {
    throw Error(
      "Assistant template changed"
    );
  }

  /* ========================================
     GENERATE CUSTOMER WEBSITE SERVER CODE
     ======================================== */

  return route.replace(
    marker,
    "await directory(text),"
  ) + `

const product = "${product}";

const release = "${hash(pack)}";

const origin =
  "https://www.stockai-pro.co.za";

let validUntil = 0;

let nextCheck = 0;

/* ==========================================
   PRODUCTION ASSISTANT DIRECTORY CONNECTION
   ========================================== */

async function directory(
  message: string
) {
  /* RETAIN LOCAL WEBSITE NAVIGATION */

  const local = answer(message);

  const now = Date.now();

  const secret =
    process.env.STOCKAI_DIRECTORY_SECRET;

  if (
    !secret ||
    !/^[a-f0-9]{64}$/.test(secret)
  ) {
    return local;
  }

  /* ========================================
     VERIFY CURRENT PRODUCT CONNECTION
     ======================================== */

  if (now >= nextCheck) {
    nextCheck = now + 15000;

    validUntil = 0;

    try {
      const res = await fetch(
        origin + "/api/connected/directory",
        {
          headers: {
            Authorization:
              "Bearer " +
              product +
              "." +
              secret
          },

          redirect: "error",

          cache: "no-store",

          signal:
            AbortSignal.timeout(2500)
        }
      );

      if (!res.ok) {
        return local;
      }

      const data = await res.json();

      const pages = answer("").links;

      /* ====================================
         VERIFY PRODUCT, RELEASE AND PAGES
         ==================================== */

      if (
        data.protocol === 1 &&

        data.product === product &&

        data.release === release &&

        Array.isArray(data.pages) &&

        data.pages.length === pages.length &&

        pages.every(
          (page, i) =>
            page.path === data.pages[i]?.path &&

            page.title === data.pages[i]?.title
        )
      ) {
        validUntil = now + 15000;
      }
    } catch {
      /* RETAIN LOCAL ASSISTANT AVAILABILITY */

      return local;
    }
  }

  return {
    ...local,

    connected:
      Date.now() < validUntil
  };
}

/* ==========================================
   AUTHORISED STOCKAI-PRO WORKSPACE LINK

   Only the public product identifier is
   included in the redirect.

   Customer authentication remains enforced
   by the StockAI-Pro workspace.
   ========================================== */

export async function GET(
  req: Request
) {
  if (
    new URL(req.url).search !==
      "?workspace=1"
  ) {
    return new Response(
      null,
      {
        status: 404
      }
    );
  }

  return new Response(
    null,
    {
      status: 303,

      headers: {
        Location:
          origin +
          "/connected/" +
          product,

        "Cache-Control":
          "private, no-store",

        "Referrer-Policy":
          "no-referrer"
      }
    }
  );
}
`;
}

/* ==========================================
   CONVERT CUSTOMER-APPROVED WEBSITE SOURCE
   ========================================== */

export function convertWebsiteSource(
  source: Record<string, any>,

  chunks: Buffer[],

  pages: unknown,

  pack: string
) {
  /* ========================================
     VERIFY ORIGINAL LIVE RELEASE
     ======================================== */

  if (
    source.mode !== "live" ||

    source.format !==
      "approved-source-v1" ||

    !/^package-v1-[a-f0-9]{64}$/.test(
      pack
    )
  ) {
    throw Error(
      "Invalid release"
    );
  }

  /* ========================================
     VERIFY ORIGINAL APPROVED WEBSITE FILES
     ======================================== */

  const entries = verifySource(
    source,

    chunks,

    true
  );

  const data = Buffer.concat(chunks);

  const files =
    new Map<string, string>();

  let offset = 0;

  /* ========================================
     RECONSTRUCT CUSTOMER WEBSITE

     Preserve existing file order, design,
     styling, content and translations.
     ======================================== */

  for (const entry of entries) {
    files.set(
      entry.path,

      data.toString(
        "utf8",

        offset,

        offset + entry.size
      )
    );

    offset += entry.size;
  }

  /* ========================================
     VERIFY EXISTING ASSISTANT COMPONENTS
     ======================================== */

  const route = demoSource(
    apiPath,

    pages
  );

  if (
    !route ||

    files.get(apiPath) !== route ||

    files.get(brainPath) !==
      demoSource(
        brainPath,
        pages
      ) ||

    files.get(widgetPath) !== widget ||

    !files.has(
      "src/app/page.tsx"
    ) ||

    !files.has(
      "src/app/layout.tsx"
    ) ||

    !files.has(
      "tests/website.test.ts"
    )
  ) {
    throw Error(
      "Unexpected assistant or website source"
    );
  }

  /* ========================================
     CONNECT CUSTOMER STOREFRONT

     Verify approved product components,
     replace the catalogue placeholder,
     remove example product information and
     disable the generated preview endpoint.
     ======================================== */

  bindStore(
    files,
    source
  );

  /* ========================================
     IDENTIFY EXISTING PRODUCT CONNECTION
     ======================================== */

  const product = hash(
    "website-demo-v1:" +
    source.job
  );

  /* ========================================
     INSTALL PRODUCTION ASSISTANT ROUTE
     ======================================== */

  files.set(
    apiPath,

    liveRoute(
      route,

      product,

      pack
    )
  );

  /* ========================================
     GENERATE SEPARATE PRODUCTION SOURCE
     ======================================== */

  const output = Buffer.from(
    [...files.values()].join(""),

    "utf8"
  );

  const parts: Buffer[] = [];

  /* ========================================
     STORE PRODUCTION SOURCE IN CHUNKS
     ======================================== */

  for (
    let i = 0;
    i < output.length;
    i += 400000
  ) {
    parts.push(
      output.subarray(
        i,
        i + 400000
      )
    );
  }

  /* ========================================
     GENERATE PRODUCTION SOURCE MANIFEST
     ======================================== */

  const manifest = {
    format:
      "production-source-v1",

    base:
      source.base,

    digest:
      hash(
        JSON.stringify([
          source.base,
          [...files]
        ])
      ),

    bytes:
      output.length,

    count:
      parts.length,

    /* INDIVIDUAL WEBSITE FILE INFORMATION */

    entries:
      [...files].map(
        ([path, text]) => ({
          path,

          size:
            Buffer.byteLength(text),

          digest:
            hash(
              JSON.stringify(text)
            )
        })
      ),

    /* EXISTING PRODUCT DIRECTORY IDENTITY */

    product,

    directoryRelease:
      hash(pack)
  };

  /* ========================================
     INDEPENDENT PRODUCTION SOURCE CHECK

     Validate file sizes, source checksums,
     chunk integrity and package identity.
     ======================================== */

  verifySource(
    manifest,

    parts,

    true
  );

  return {
    manifest,

    parts
  };
}
