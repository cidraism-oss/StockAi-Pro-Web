import {
  createHash
} from "node:crypto";

import {
  identity
} from "@/lib/identity";

import {
  featurePlan
} from "@/lib/featurePlan";

import {
  priceBrief,

  type Assessment
} from "@/lib/briefPricing";

import {
  classify,

  total
} from "@/lib/quotes";

const send = (
  data: unknown,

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

async function handle(
  req: Request
) {
  try {
    const u = await identity(req);

    if (
      u?.role !== "customer"
    ) {
      return send(
        {
          error:
            "Customer sign-in required."
        },

        403
      );
    }

    const {
      uid,
      db
    } = u;

    const customer = db.collection(
      "customers"
    ).doc(uid);

    const head = customer.collection(
      "interviews"
    ).doc("scope");

    const post =
      req.method === "POST";

    const body = post

      ? await req
          .json()
          .catch(() => null)

      : null;

    return await db.runTransaction(
      async tx => {
        const [
          profile,
          account,
          latest
        ] = await tx.getAll(
          customer,

          db.collection(
            "users"
          ).doc(uid),

          head
        );

        if (
          !profile.exists ||

          account.get(
            "role"
          ) !== "customer"
        ) {
          return send(
            {
              error:
                "Customer account required."
            },

            403
          );
        }

        const version =
          latest.get("latest");

        if (
          !Number.isSafeInteger(
            version
          ) ||

          version < 1
        ) {
          return send(
            {
              error:
                "Save a brief first."
            },

            409
          );
        }

        const ref =
          head.collection(
            "versions"
          ).doc(
            String(version)
          );

        const brief = (
          await tx.get(ref)
        ).data();

        if (
          !brief ||

          brief.owner !== uid ||

          brief.version !== version ||

          !brief.fingerprint ||

          brief.fingerprint !==
            latest.get(
              "fingerprint"
            ) ||

          brief.status !==
            "Customer confirmed" ||

          brief.pending.length ||

          brief.scope.length > 12000
        ) {
          return send(
            {
              error:
                "Resolve the latest brief's open decisions first."
            },

            409
          );
        }

        const id =
          "brief-" +

          createHash("sha256")
            .update(
              JSON.stringify([
                uid,

                version,

                brief.fingerprint
              ])
            )
            .digest("hex");

        if (
          post &&

          (
            body?.id !== id ||

            body.confirm !== true
          )
        ) {
          return send(
            {
              error:
                "Reload the latest version before requesting pricing."
            },

            409
          );
        }

        const quote =
          db.collection(
            "coreQuotes"
          ).doc(id);

        const request =
          db.collection(
            "corePricingRequests"
          ).doc(id);

        const [
          old,
          ticket,
          card,
          config
        ] = await tx.getAll(
          quote,

          request,

          db.doc(
            "settings/coreRateCard"
          ),

          db.doc(
            "settings/coreQuotes"
          )
        );

        function display(
          q: FirebaseFirestore.DocumentData
        ) {
          const status = q.status;

          if (
            q.customer !== uid ||

            q.briefFingerprint !==
              brief!.fingerprint
          ) {
            throw Error(
              "Mismatch"
            );
          }

          if (
            status !== "automatic" &&

            status !== "approved"
          ) {
            return send({
              version,

              id,

              status
            });
          }

          const decision =
            status === "approved"

              ? q.decision

              : null;

          if (
            status === "approved" &&

            !decision
          ) {
            throw Error(
              "Missing decision"
            );
          }

          return send({
            version,

            id,

            status,

            engine:
              q.engine,

            lines:
              q.lines.map(
                (
                  line: {
                    label: string;

                    price: number;
                  },

                  i: number
                ) => ({
                  label:
                    line.label,

                  price:
                    decision

                      ? decision.prices[i]

                      : line.price
                })
              ),

            monthly:
              decision

                ? decision.monthly

                : q.monthly,

            price:
              decision

                ? decision.total

                : total(
                    q.lines.map(
                      (
                        l: {
                          price: number;
                        }
                      ) => l.price
                    )
                  )
          });
        }

        if (old.exists) {
          return display(
            old.data()!
          );
        }

        if (!post) {
          return send({
            version,

            id,

            status:
              ticket.exists

                ? "checking"

                : "new"
          });
        }

        const plan = featurePlan(
          brief as Parameters<
            typeof featurePlan
          >[0]
        );

        function hold(
          reason: string
        ) {
          tx.set(
            request,

            {
              customer: uid,

              version,

              fingerprint:
                brief!.fingerprint,

              status: "checking",

              reason,

              features:
                plan.items.map(
                  x => x.id
                ),

              checks:
                plan.checks,

              requested:
                ticket.get(
                  "requested"
                ) ?? Date.now()
            },

            {
              merge: true
            }
          );

          return send({
            version,

            id,

            status: "checking"
          });
        }

        let result;

        try {
          result = priceBrief(
            uid,

            version,

            brief.fingerprint,

            plan,

            ticket.get(
              "assessment"
            ) as Assessment,

            card.get("rates")
          );
        } catch (e) {
          return hold(
            e instanceof Error

              ? e.message

              : "Verify pricing"
          );
        }

        const threshold =
          config.exists

            ? config.get(
                "threshold"
              )

            : 1000000;

        const decision = classify(
          result.estimate,

          threshold
        );

        const status =
          result.price < result.cost ||

          result.monthly <
            result.runningCost

            ? "pending"

            : decision;

        const record = {
          ...result.estimate,

          created:
            Date.now(),

          threshold,

          status,

          briefVersion:
            version,

          briefFingerprint:
            brief.fingerprint,

          currency: "ZAR",

          breakdown:
            result.rows,

          rateVersion:
            card.get(
              "version"
            ) ?? null
        };

        tx.create(
          quote,

          record
        );

        tx.set(
          request,

          {
            status: "priced",

            quoteId: id
          },

          {
            merge: true
          }
        );

        return display(
          record
        );
      }
    );
  } catch {
    return send(
      {
        error:
          "Pricing unavailable. Check again before retrying."
      },

      503
    );
  }
}

export {
  handle as GET,

  handle as POST
};
