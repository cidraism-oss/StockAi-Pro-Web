import {
  FieldPath
} from "firebase-admin/firestore";

import {
  identity
} from "@/lib/identity";

import {
  database
} from "@/lib/store";

import {
  readJson
} from "@/lib/uploadShield";

import {
  fingerprint
} from "@/lib/knowledgePrivacy";

import {
  stagePaidPreview
} from "@/lib/stagePaidPreview";

import {
  reviewId
} from "../../../../../workers/paidPreviewPackage.mjs";

/* ==========================================
   STOCKAI-PRO SUPER ADMIN
   AUTOMATED REPAIR MANAGEMENT
   ========================================== */

export const dynamic =
  "force-dynamic";

export const maxDuration =
  60;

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
   SUPER ADMIN REPAIR MANAGEMENT
   ========================================== */

export async function POST(
  req: Request
) {
  try {
    const u =
      await identity(req);

    /* ======================================
       VERIFY PLATFORM OWNER
       ====================================== */

    if (
      u?.role !== "admin" ||

      u.uid !==
        process.env.STOCKAI_OWNER_UID ||

      req.headers.get(
        "sec-fetch-site"
      ) !== "same-origin"
    ) {
      return reply(
        {
          error:
            "Owner only."
        },

        403
      );
    }

    const {
      action,

      key,

      expected,

      confirmed
    } = await readJson(
      req,

      2048
    );

    /* ======================================
       RETRIEVE PENDING REPAIR APPROVALS
       ====================================== */

    if (action === "list") {
      let q = u.db
        .collection(
          "paidRevisionCandidates"
        )
        .where(
          "state",

          "==",

          "repair_review"
        )
        .orderBy(
          FieldPath.documentId()
        );

      if (
        key &&
        fingerprint(key)
      ) {
        q = q.startAfter(key);
      }

      const page = await q
        .limit(11)
        .get();

      const rows = page.docs
        .slice(0, 10)
        .map(row => {
          const c =
            row.data();

          return {
            key:
              row.id,

            project:
              c.project,

            path:
              c.repair.path,

            types:
              c.repair.types,

            digest:
              c.repair.candidate,

            checkedAt:
              c.checkedAt,

            expected:
              reviewId(c)
          };
        });

      return reply({
        rows,

        next:
          page.size > 10

            ? rows[9].key

            : null
      });
    }

    /* ======================================
       REQUIRE EXPLICIT OWNER CONFIRMATION
       ====================================== */

    if (
      (
        action !== "approve" &&
        action !== "reject"
      ) ||

      confirmed !== true ||

      !fingerprint(key) ||

      !fingerprint(expected)
    ) {
      return reply(
        {
          error:
            "Confirm a valid repair."
        },

        400
      );
    }

    /* ======================================
       EXECUTE OWNER DECISION
       ====================================== */

    return reply({
      state:
        await stagePaidPreview(
          u.db,

          key,

          action,

          u.uid,

          expected
        )
    });
  } catch {
    return reply(
      {
        error:
          "Unable to confirm repair. Refresh the list."
      },

      409
    );
  }
}

/* ==========================================
   AUTOMATED CLEAN BUILD PREVIEW STAGING
   ========================================== */

export async function GET(
  req: Request
) {
  const secret =
    process.env.CRON_SECRET;

  if (
    !secret ||

    req.headers.get("authorization") !==
      "Bearer " + secret
  ) {
    return reply(
      {
        error:
          "Denied"
      },

      403
    );
  }

  try {
    const db =
      database();

    const cursor = db.doc(
      "serviceCursors/paidPreviewStage"
    );

    const last = (
      await cursor.get()
    ).get("last");

    /* ======================================
       FIND SUCCESSFULLY TESTED BUILDS
       ====================================== */

    let query = db
      .collection(
        "paidRevisionCandidates"
      )
      .where(
        "state",

        "==",

        "checks_passed"
      )
      .orderBy(
        FieldPath.documentId()
      );

    if (last) {
      query =
        query.startAfter(last);
    }

    const row = (
      await query
        .limit(1)
        .get()
    ).docs[0];

    /* ======================================
       SAVE PROCESSING POSITION
       ====================================== */

    await cursor.set({
      last:
        row?.id ?? null,

      at:
        Date.now()
    });

    /* ======================================
       AUTOMATICALLY PREPARE CLEAN BUILD
       ====================================== */

    return reply({
      state:
        row

          ? await stagePaidPreview(
              db,

              row.id,

              "clean",

              "scheduler",

              null
            )

          : "idle"
    });
  } catch {
    return reply(
      {
        error:
          "Preview staging unavailable."
      },

      503
    );
  }
}
