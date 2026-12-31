import {
  identity
} from "@/lib/identity";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

import {
  specialistRef,
  specialistReport
} from "@/lib/specialists";

import {
  sectorReport
} from "@/lib/sectorMemory";

/* ==========================================
   STOCKAI-CORE LEARNING MANAGEMENT API
   ========================================== */

const send = (
  body: unknown,
  status = 200
) =>
  Response.json(body, {
    status,

    headers: {
      "Cache-Control": "private, no-store"
    }
  });

export async function POST(req: Request) {
  try {
    const user = await identity(req);

    /* VERIFY SUPER ADMIN ACCESS */

    if (
      user?.role !== "admin" ||

      !process.env.STOCKAI_OWNER_UID ||

      user.uid !== process.env.STOCKAI_OWNER_UID
    ) {
      return send({}, 403);
    }

    const {
      db,
      uid
    } = user;

    const {
      action,
      mode,
      team,
      paused,
      revision,
      reason
    } = await readJson(req, 4096);

    if (
      mode !== "test" &&
      mode !== "live"
    ) {
      return send({}, 400);
    }

    /* ======================================
       RETRIEVE INTELLIGENCE REPORT
       ====================================== */

    if (action === "list") {
      const [
        rows,
        sectors
      ] = await Promise.all([
        specialistReport(
          db,
          mode
        ),

        sectorReport(
          db,
          mode
        ).catch(() => null)
      ]);

      return send({
        mode,
        rows,
        sectors,
        at: Date.now()
      });
    }

    /* ======================================
       VALIDATE SPECIALIST CONTROL REQUEST
       ====================================== */

    if (
      action !== "control" ||

      typeof team !== "string" ||

      typeof paused !== "boolean" ||

      !Number.isSafeInteger(revision) ||

      revision < 0 ||

      revision >= Number.MAX_SAFE_INTEGER ||

      typeof reason !== "string" ||

      !reason.trim() ||

      reason.length > 300
    ) {
      return send({}, 400);
    }

    let ref;

    try {
      ref = specialistRef(
        db,
        mode,
        team
      );
    } catch {
      return send({}, 400);
    }

    const next = revision + 1;

    /* ======================================
       UPDATE SPECIALIST GUIDANCE CONTROLS
       ====================================== */

    return await db.runTransaction(
      async tx => {
        const current = await tx.get(ref);

        const before =
          (
            current.get("paused") ?? false
          ) !== false;

        if (
          (
            current.get(
              "controlRevision"
            ) ?? 0
          ) !== revision ||

          before === paused
        ) {
          return send({}, 409);
        }

        tx.set(
          ref,
          {
            paused,
            controlRevision: next
          },
          {
            merge: true
          }
        );

        /* RECORD ADMIN CONTROL HISTORY */

        tx.create(
          ref.collection("controls")
            .doc(String(next)),

          {
            by: uid,
            mode,
            team,
            before,
            paused,
            reason: reason.trim(),
            at: Date.now()
          }
        );

        return send({
          paused,
          revision: next
        });
      }
    );
  } catch (e) {
    return send(
      {},

      e instanceof Blocked
        ? e.status
        : 503
    );
  }
}
