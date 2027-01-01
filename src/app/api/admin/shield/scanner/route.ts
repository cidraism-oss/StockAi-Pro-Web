import {
  identity
} from "@/lib/identity";

import {
  policy
} from "@/lib/securityPolicy";

import {
  scannerMode,

  scanFile
} from "@/lib/malwareScanner";

export const runtime =
  "nodejs";

/* ==========================================
   STOCKAI-PRO SCANNER AVAILABILITY API
   ========================================== */

const reply = (
  data: object,

  status = 200
) =>
  Response.json(
    data,

    {
      status,

      headers: {
        "Cache-Control":
          "private, no-store"
      }
    }
  );

/* ==========================================
   VERIFIED SUPER ADMIN SCANNER TEST
   ========================================== */

export async function POST(
  req: Request
) {
  try {
    const u =
      await identity(req);

    if (
      u?.role !== "admin" ||

      !process.env.STOCKAI_OWNER_UID ||

      u.uid !==
        process.env.STOCKAI_OWNER_UID ||

      (
        req.headers.has(
          "sec-fetch-site"
        ) &&

        req.headers.get(
          "sec-fetch-site"
        ) !== "same-origin"
      )
    ) {
      return reply(
        {},
        403
      );
    }

    /* ======================================
       RETRIEVE SECURITY CONFIGURATION
       ====================================== */

    const cfg = policy(
      (
        await u.db.doc(
          "settings/websiteSecurity"
        ).get()
      ).data()
    );

    const mode =
      scannerMode();

    /* ======================================
       SUBMIT HARMLESS AVAILABILITY SAMPLE
       ====================================== */

    const result = await scanFile(
      Buffer.from(
        "StockAI-Pro scanner availability check"
      )
    );

    const ready =
      result === "clean";

    /* ======================================
       RETURN SCANNER HEALTH INFORMATION
       ====================================== */

    return reply(
      {
        mode,

        required:
          cfg.requireScan,

        ready,

        result,

        checkedAt:
          Date.now()
      },

      ready ||

      (
        mode === "off" &&
        !cfg.requireScan
      )

        ? 200

        : 503
    );
  } catch {
    return reply(
      {
        ready:
          false
      },

      503
    );
  }
}
