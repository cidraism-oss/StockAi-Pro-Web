import { createHash } from "node:crypto";

import {
  identity
} from "@/lib/identity";

/* ==========================================
   STOCKAI-PRO SUPER ADMIN AI USAGE
   ========================================== */

const headers = {
  "Cache-Control": "private, no-store"
};

const valid = (
  n: unknown
): n is number =>
  typeof n === "number" &&
  Number.isSafeInteger(n) &&
  n >= 0;

const label = (
  v: unknown
) =>
  typeof v === "string"
    ? v.slice(0, 120)
    : "Unknown";

export async function GET(req: Request) {
  try {
    const u = await identity(req);

    if (
      u?.role !== "admin" ||
      !process.env.STOCKAI_OWNER_UID ||
      u.uid !== process.env.STOCKAI_OWNER_UID
    ) {
      return new Response(null, {
        status: 403,
        headers
      });
    }

    /* ======================================
       RETRIEVE ASSISTANT AND BUILD USAGE
       ====================================== */

    const [
      page,
      spend
    ] = await Promise.all([
      u.db
        .collectionGroup("assistantRequests")
        .orderBy("at", "desc")
        .limit(100)
        .get(),

      u.db
        .collection("coreBuildSpend")
        .orderBy("started", "desc")
        .limit(100)
        .get()
        .catch(() => null)
    ]);

    /* LIVE CUSTOMER ASSISTANT TRANSACTIONS */

    const requests = page.docs.filter(
      d =>
        /^coreCreditAccounts\/[^/]+\/wallets\/live\/assistantRequests\/chat-[a-f0-9]{64}$/.test(
          d.ref.path
        )
    );

    const entries = requests.length
      ? await u.db.getAll(
          ...requests.map(d => {
            const key = createHash("sha256")
              .update(d.id)
              .digest("hex");

            return d.ref
              .parent
              .parent!
              .collection("entries")
              .doc("settle-" + key);
          })
        )
      : [];

    /* ======================================
       CALCULATE CUSTOMER AI USAGE
       ====================================== */

    const rows = requests.map(
      (d, i) => {
        const {
          at,
          state,
          model,
          incoming,
          outgoing,
          inputRate,
          outputRate
        } = d.data();

        const entry = entries[i];

        const known = [
          incoming,
          outgoing,
          inputRate,
          outputRate
        ].every(
          n => valid(n) && n <= 100000000
        );

        const cost = known
          ? (
              incoming * inputRate +
              outgoing * outputRate
            ) / 1000000
          : null;

        const charge =
          entry.get("charge");

        const settled =
          entry.exists &&
          entry.get("ref") === d.id &&
          valid(charge);

        return {
          at: valid(at) ? at : null,

          model: label(model),

          cost,

          charge:
            settled ? charge : null,

          status:
            settled
              ? entry.get("recovery")
                ? "Released"
                : state === "failed"
                  ? "Failed"
                  : "Settled"
              : state === "failed"
                ? "Failed / check"
                : "Pending"
        };
      }
    );

    /* ======================================
       DEVELOPMENT EXPENDITURE
       ====================================== */

    const builds = spend?.docs.map(
      d => {
        const b = d.data();

        return {
          at:
            valid(b.started)
              ? b.started
              : null,

          model: label(b.model),

          provider: label(b.provider),

          task: label(b.task),

          status: label(b.status),

          cost:
            b.status === "metered" &&
            valid(b.costCents)
              ? b.costCents
              : null
        };
      }
    ) ?? null;

    return Response.json(
      {
        rows,
        builds
      },
      {
        headers
      }
    );
  } catch {
    return Response.json(
      {
        error: "Usage unavailable"
      },
      {
        status: 503,
        headers
      }
    );
  }
}
