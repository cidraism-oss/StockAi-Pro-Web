import {
  createHash
} from "node:crypto";

import {
  identity
} from "@/lib/identity";

const headers = {
  "Cache-Control":
    "private, no-store"
};

export async function GET(
  req: Request
) {
  try {
    const u =
      await identity(req);

    if (
      u?.role !== "admin" ||

      !process.env.STOCKAI_OWNER_UID ||

      u.uid !==
        process.env.STOCKAI_OWNER_UID
    ) {
      return new Response(
        null,

        {
          status: 403,

          headers
        }
      );
    }

    const page =
      await u.db.collectionGroup(
        "assistantRequests"
      )
        .orderBy(
          "at",
          "desc"
        )
        .limit(100)
        .get();

    const requests =
      page.docs.filter(
        d =>
          /^coreCreditAccounts\/[^/]+\/wallets\/live\/assistantRequests\/chat-[a-f0-9]{64}$/.test(
            d.ref.path
          )
      );

    const entries =
      requests.length

        ? await u.db.getAll(
            ...requests.map(
              d => {
                const key =
                  createHash("sha256")
                    .update(d.id)
                    .digest("hex");

                return d.ref
                  .parent
                  .parent!
                  .collection(
                    "entries"
                  )
                  .doc(
                    "settle-" + key
                  );
              }
            )
          )

        : [];

    const rows =
      requests.map(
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

          const entry =
            entries[i];

          const known = [
            incoming,
            outgoing,
            inputRate,
            outputRate
          ].every(
            n =>
              Number.isSafeInteger(n) &&

              n >= 0 &&

              n <= 100000000
          );

          const cost =
            known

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

            Number.isSafeInteger(
              charge
            ) &&

            charge >= 0;

          return {
            at,

            model,

            cost,

            charge:
              settled
                ? charge
                : null,

            status:
              entry.get("recovery")

                ? "Released"

                : settled

                  ? (
                      state === "failed"

                        ? "Failed"

                        : "Settled"
                    )

                  : state === "failed"

                    ? "Failed / check"

                    : "Pending"
          };
        }
      );

    return Response.json(
      {
        rows
      },

      {
        headers
      }
    );
  } catch {
    return Response.json(
      {
        error:
          "Usage unavailable"
      },

      {
        status: 503,

        headers
      }
    );
  }
}
