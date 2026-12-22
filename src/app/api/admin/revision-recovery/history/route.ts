import {
  identity
} from "@/lib/identity";

/* ==========================================
   STOCKAI CORE
   REVISION RECOVERY HISTORY
   ========================================== */

export const dynamic =
  "force-dynamic";

function reply(
  body: unknown,
  status = 200
) {
  return Response.json(
    body,
    {
      status,

      headers: {
        "Cache-Control":
          "private, no-store"
      }
    }
  );
}

/* ==========================================
   RETRIEVE RECOVERY AUDIT RECORD
   ========================================== */

export async function GET(
  req: Request
) {
  try {
    const user =
      await identity(req);

    /* VERIFY SUPER ADMIN ACCESS */

    if (
      user?.role !== "admin" ||

      !process.env.STOCKAI_OWNER_UID ||

      user.uid !==
        process.env.STOCKAI_OWNER_UID
    ) {
      return reply({}, 403);
    }

    const params =
      new URL(req.url).searchParams;

    const receipt =
      params.get("receipt") ?? "";

    const mode =
      params.get("mode");

    /* VALIDATE RELEASE IDENTITY */

    if (
      !/^package-v1-[a-f0-9]{64}$/.test(
        receipt
      ) ||

      (
        mode !== "test" &&
        mode !== "live"
      )
    ) {
      return reply({}, 400);
    }

    /* RETRIEVE DEPLOYMENT AND AUDIT RECORD */

    const ref = user.db.doc(
      "coreDemoDeployments/" + receipt
    );

    const [
      slot,
      audit
    ] = await user.db.getAll(
      ref,

      ref
        .collection("recoveryDecisions")
        .doc("extra-host-attempt")
    );

    const a = audit.data();

    if (
      !a ||

      a.mode !== mode ||

      a.receipt !== receipt
    ) {
      return reply(
        {
          message:
            "No recovery decision found for this receipt and mode."
        },
        404
      );
    }

    const current =
      slot.get("mode") === mode &&

      slot.get("receipt") === receipt;

    /* RETURN AUTHORISATION HISTORY */

    return reply({
      actor:
        a.uid,

      at:
        a.created,

      reason:
        a.reason,

      failedAt:
        a.failedAt,

      failure:
        a.previousReason,

      revisionId:
        a.revisionId,

      status:
        current
          ? slot.get("status")
          : "unavailable"
    });

  } catch {
    return reply(
      {
        message:
          "Recovery history unavailable."
      },
      503
    );
  }
}
