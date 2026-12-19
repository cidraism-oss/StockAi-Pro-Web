import {
  identity
} from "@/lib/identity";

import {
  cents,
  total
} from "@/lib/quotes";

const send = (
  data: object,
  status = 200
) =>
  Response.json(data, {
    status,

    headers: {
      "Cache-Control":
        "private, no-store"
    }
  });

async function handle(
  req: Request
) {
  try {
    const u =
      await identity(req);

    if (
      u?.role !== "admin" ||

      !process.env.STOCKAI_OWNER_UID ||

      u.uid !== process.env.STOCKAI_OWNER_UID
    ) {
      return send({}, 403);
    }

    const {
      db,
      uid
    } = u;

    const rights =
      db.collection("coreRights");

    if (req.method === "GET") {
      const page =
        await rights
          .where("state", "==", "pending")
          .limit(25)
          .get();

      return send({
        items:
          page.docs.map(
            d => {
              const {
                kind,
                detail,
                base,
                monthly,
                version,
                at
              } = d.data();

              return {
                id: d.id,
                kind,
                detail,
                base,
                monthly,
                version,
                at
              };
            }
          )
      });
    }

    const b =
      await req.json()
        .catch(() => null);

    const reason =
      typeof b?.reason === "string"
        ? b.reason.trim()
        : "";

    if (
      typeof b?.id !== "string" ||

      !/^brief-[a-f0-9]{64}$/.test(b.id) ||

      ![
        "approved",
        "rejected"
      ].includes(b.state) ||

      !reason ||

      reason.length > 800 ||

      !cents(b.fee) ||

      (
        b.state === "rejected" &&
        b.fee !== 0
      )
    ) {
      return send(
        {
          error:
            "Check decision, reason and fee."
        },
        400
      );
    }

    const ref =
      rights.doc(b.id);

    const quote =
      db.collection("coreQuotes")
        .doc(b.id);

    return await db.runTransaction(
      async tx => {
        const [
          request,
          saved,
          accepted,
          job
        ] = await tx.getAll(
          ref,

          quote,

          db.collection("coreAgreements")
            .doc(b.id),

          db.collection("coreBuildJobs")
            .doc(b.id)
        );

        const r =
          request.data();

        if (
          !r ||

          r.state !== "pending" ||

          r.at !== b.at ||

          accepted.exists ||

          job.exists ||

          ![
            "restricted",
            "exclusive"
          ].includes(r.kind) ||

          r.share !== false
        ) {
          return send(
            {
              error:
                "Request changed. Refresh."
            },
            409
          );
        }

        const head =
          await tx.get(
            db.collection("customers")
              .doc(r.owner)
              .collection("interviews")
              .doc("scope")
          );

        if (
          head.get("latest") !== r.version ||

          head.get("fingerprint") !==
            r.fingerprint
        ) {
          tx.update(
            ref,

            {
              state: "superseded"
            }
          );

          return send(
            {
              error:
                "Superseded brief removed. Refresh."
            },
            409
          );
        }

        const q =
          saved.data();

        if (
          !q ||

          !saved.updateTime?.isEqual(
            r.quoteTime
          ) ||

          q.customer !== r.owner ||

          q.briefFingerprint !== r.fingerprint ||

          q.briefVersion !== r.version ||

          ![
            "approved",
            "automatic"
          ].includes(q.status)
        ) {
          return send(
            {
              error:
                "Check quote."
            },
            409
          );
        }

        const prices =
          q.decision?.prices ??

          q.lines.map(
            (l: { price: number }) =>
              l.price
          );

        const subtotal =
          total(prices);

        if (
          (
            q.decision?.total ?? subtotal
          ) !== r.base ||

          (
            q.decision?.monthly ?? q.monthly
          ) !== r.monthly
        ) {
          return send({}, 409);
        }

        const at = Date.now();

        const change = {
          state: b.state,

          actor: uid,

          reason,

          fee: b.fee,

          decidedAt: at
        };

        if (b.state === "approved") {
          const price =
            total([
              r.base,
              b.fee
            ]);

          if (
            b.confirmTotal !== price
          ) {
            return send(
              {
                error:
                  "Confirm the final price."
              },
              409
            );
          }

          const decision = {
            actor: uid,

            at,

            note: reason,

            prices,

            subtotal,

            total: price,

            monthly: r.monthly
          };

          tx.update(
            quote,

            {
              status: "approved",

              decision,

              rightsFee:
                b.fee
            }
          );

          tx.create(
            db.collection("coreQuoteAudit")
              .doc(),

            {
              id: b.id,

              action:
                "rights-approved",

              previous:
                q.decision ?? null,

              ...decision
            }
          );
        }

        tx.update(
          ref,
          change
        );

        tx.create(
          ref.collection("events")
            .doc("decision"),

          change
        );

        return send({
          ok: true
        });
      }
    );
  } catch {
    return send(
      {
        error:
          "Review unavailable. Refresh before retrying."
      },
      503
    );
  }
}

export {
  handle as GET,
  handle as POST
};
