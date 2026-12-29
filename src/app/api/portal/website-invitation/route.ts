import { identity } from "@/lib/identity";

import {
  AccessDenied,
  checkAccount
} from "@/lib/productionAccess";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

function reply(
  data: object,
  status = 200
) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store"
    }
  });
}

export async function POST(req: Request) {
  try {
    const user = await identity(req);

    if (
      user?.role !== "customer" ||
      user.uid === process.env.CORE_TEST_CUSTOMER_UID
    ) {
      throw new AccessDenied();
    }

    const { id, confirm } = await readJson(
      req,
      2048
    );

    if (
      typeof id !== "string" ||
      !/^[a-f0-9]{64}$/.test(id) ||
      confirm !== true
    ) {
      return reply(
        {
          error: "Invalid invitation request."
        },
        400
      );
    }

    const { db, uid } = user;

    const ref = db.doc(
      "coreWebsiteInvitations/" + id
    );

    return await db.runTransaction(async tx => {
      const v = (
        await tx.get(ref)
      ).data();

      if (
        !v ||
        v.owner !== uid ||
        v.email !== user.email.trim().toLowerCase() ||
        !/^[a-f0-9]{64}$/.test(v.reviewId) ||
        !/^brief-[a-f0-9]{64}$/.test(v.job) ||
        !/^project-[a-f0-9]{64}$/.test(v.project) ||
        !v.paymentDigest ||
        !["active", "accepted"].includes(v.state)
      ) {
        throw new AccessDenied();
      }

      await checkAccount(db, tx, uid);

      const [
        handover,
        payment,
        purchase,
        platform,
        flags
      ] = await tx.getAll(
        db.doc(
          "coreWebsiteHandovers/" + v.reviewId
        ),

        db.doc(
          "coreWebsitePayments/" + v.job
        ),

        db.doc(
          "appBuilderPurchases/" + v.project
        ),

        db.doc("settings/platform"),

        db.doc("settings/coreEngines")
      );

      if (
        !platform.exists ||
        platform.get("maintenance") === true ||
        flags.get("core") !== true ||
        flags.get("website") !== true
      ) {
        return reply(
          {
            error:
              "Setup is paused. Please try again later."
          },
          503
        );
      }

      const h = handover.data();
      const o = h?.order;
      const p = payment.data();
      const b = purchase.data();

      if (
        !h ||
        !o ||
        !p ||
        !b ||

        h.invitation?.id !== id ||
        h.invitation.state !== "ready" ||
        h.invitation.expiresAt !== v.expiresAt ||

        h.state !== "accepted" ||
        h.email?.state !== "accepted" ||

        o.owner !== uid ||
        o.reviewId !== v.reviewId ||
        o.job !== v.job ||
        o.project !== v.project ||
        o.email !== v.email ||
        o.paymentDigest !== v.paymentDigest ||

        p.state !== "verified" ||
        p.mode !== "live" ||
        p.uid !== uid ||
        p.id !== v.job ||
        p.email !== v.email ||
        p.project !== v.project ||
        p.digest !== v.paymentDigest ||
        !p.reference ||
        p.reference !== o.paymentReference ||
        p.amount !== o.amount ||

        b.status !== "paid" ||
        b.mode !== "live" ||
        b.ownerUid !== uid ||
        b.reviewId !== v.reviewId ||
        b.approvedReceipt !== o.receipt ||
        b.paymentReference !== p.reference ||
        b.amount !== o.amount
      ) {
        throw new AccessDenied();
      }

      const now = Date.now();

      if (
        !Number.isSafeInteger(v.expiresAt) ||
        v.expiresAt <= now
      ) {
        return reply(
          {
            error:
              "This invitation expired. Contact support for a new link."
          },
          410
        );
      }

      if (v.state === "active") {
        tx.update(ref, {
          state: "accepted",
          acceptedAt: now
        });
      }

      return reply({
        accepted: true
      });
    });
  } catch (error) {
    if (error instanceof AccessDenied) {
      return reply(
        {
          error:
            "Check that you used the purchase account and the latest link."
        },
        403
      );
    }

    if (error instanceof Blocked) {
      return reply(
        {
          error: error.message
        },
        error.status
      );
    }

    return reply(
      {
        error:
          "Setup unavailable. Please try again."
      },
      503
    );
  }
}
