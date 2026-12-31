import {
  current,
  type Registration
} from "@/lib/domainQuote";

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
  priceBrief
} from "@/lib/briefPricing";

import {
  approval,
  assess,
  eligibility
} from "@/lib/standardPricing";

import {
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

const hash = (
  value: unknown
) =>
  createHash("sha256")
    .update(
      JSON.stringify(value)
    )
    .digest("hex");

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

    const customer =
      db.collection(
        "customers"
      ).doc(uid);

    const head =
      customer.collection(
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

        const doc = (
          await tx.get(
            head.collection(
              "versions"
            ).doc(
              String(version)
            )
          )
        ).data();

        if (
          !doc ||

          doc.owner !== uid ||

          doc.version !== version ||

          !doc.fingerprint ||

          doc.fingerprint !==
            latest.get(
              "fingerprint"
            ) ||

          doc.status !==
            "Customer confirmed" ||

          doc.pending.length ||

          doc.scope.length > 12000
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
          hash([
            uid,
            version,
            doc.fingerprint
          ]);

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
                "Reload the latest version."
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
          const status =
            q.status;

          if (
            q.customer !== uid ||

            q.briefFingerprint !==
              doc!.fingerprint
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

            packageText:
              q.packageText ?? "",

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

        const checking = {
          version,
          id,
          status: "checking"
        };

        if (ticket.exists) {
          return send(checking);
        }

        const brief =
          doc as Parameters<
            typeof featurePlan
          >[0];

        const plan =
          featurePlan(brief);

        const policy =
          card.get(
            "standard"
          ) ?? {};

        const offer =
          eligibility(
            brief,
            plan,
            policy
          );

        const rateVersion =
          card.get(
            "version"
          ) ?? 0;

        const key = hash([
          id,
          rateVersion,
          offer,
          policy
        ]);

        const registrar = (
          await tx.get(
            db.doc(
              "settings/domainRegistrar"
            )
          )
        ).get("config");

        const suffixes: string[] =
          registrar?.enabled &&
          plan.engine === "website" &&
          uid !== process.env.CORE_TEST_CUSTOMER_UID
            ? registrar.rates.map(
                (r: {
                  suffix: string;
                }) => r.suffix
              )
            : [];

        if (!post) {
          return send({
            suffixes,

            registrationRequested:
              plan.registrationRequested,

            version,

            id,

            status: "new",

            engine:
              plan.engine,

            key,

            summary:
              offer.reason
                ? ""
                : offer.summary,

            maxPages:
              offer.maxPages
          });
        }

        if (body.key !== key) {
          return send(
            {
              error:
                "Pricing changed. Load the latest offer."
            },
            409
          );
        }

        const base = {
          customer: uid,

          version,

          fingerprint:
            doc.fingerprint,

          features:
            plan.items.map(
              x => x.id
            ),

          checks:
            plan.checks,

          requested:
            Date.now()
        };

        let registration:
          Registration | undefined;

        let cost = 0;

        if (
          plan.registrationRequested &&
          body.standard &&
          body.domain !== "new"
        ) {
          return send(
            {
              error:
                "Your brief asks for a new domain. Select a registration or revise the brief."
            },
            409
          );
        }

        if (body.domain === "new") {
          if (
            !body.standard ||
            !suffixes.length ||
            typeof body.token !== "string" ||
            !/^\w{20}$/.test(body.token)
          ) {
            return send(
              {
                error:
                  "Check domain availability first."
              },
              409
            );
          }

          const record = (
            await tx.get(
              db.collection(
                "coreDomainOffers"
              ).doc(body.token)
            )
          ).data();

          if (
            !record ||
            record.uid !== uid ||
            record.id !== id ||
            !(record.expires > Date.now())
          ) {
            return send(
              {
                error:
                  "Check this domain again."
              },
              409
            );
          }

          try {
            cost = current(
              registrar,
              record.registration
            ).cost;

            registration =
              record.registration;
          } catch {
            return send(
              {
                error:
                  "Domain pricing changed. Refresh and check again."
              },
              409
            );
          }
        }

        let assessment;

        let result;

        let decision;

        const threshold =
          config.exists
            ? config.get(
                "threshold"
              )
            : 1000000;

        try {
          assessment = assess(
            brief,

            plan,

            policy,

            registration
              ? {
                  ...body,
                  domain: "existing"
                }
              : body
          );

          if (registration) {
            assessment.registration = {
              ...registration,
              cost
            };

            assessment.rationale +=
              " · Register " +
              registration.host +
              " for one year";
          }

          result = priceBrief(
            uid,

            version,

            doc.fingerprint,

            plan,

            assessment,

            card.get("rates")
          );

          decision = approval(
            result,

            threshold,

            policy.minMarginBps
          );
        } catch (e) {
          const details =
            assessment?.pages
              ? " · " +
                assessment.pages +
                " pages · " +
                assessment.domain
              : "";

          tx.create(
            request,

            {
              ...base,

              status:
                "checking",

              reason:
                (
                  e instanceof Error
                    ? e.message
                    : "Verify pricing"
                ) +
                details
            }
          );

          return send(checking);
        }

        const {
          status,
          warnings
        } = decision;

        const record = {
          ...result.estimate,

          ...(
            registration
              ? { registration }
              : {}
          ),

          created:
            Date.now(),

          threshold,

          status,

          reason:
            [
              ...warnings,
              result.estimate.reason
            ].join(" | "),

          briefVersion:
            version,

          briefFingerprint:
            doc.fingerprint,

          currency:
            "ZAR",

          breakdown:
            result.rows,

          rateVersion,

          packageText:
            assessment.rationale
        };

        tx.create(
          quote,
          record
        );

        tx.create(
          request,

          {
            ...base,

            assessment,

            warnings,

            status:
              "priced",

            quoteId: id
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
          "Pricing unavailable. Refresh to check the saved result."
      },
      503
    );
  }
}

export {
  handle as GET,
  handle as POST
};
