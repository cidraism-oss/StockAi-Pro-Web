import {
  createHash
} from "node:crypto";

import {
  identity
} from "@/lib/identity";

import {
  cents,
  total,
  type Quote
} from "@/lib/quotes";

import {
  prepareDemo,
  type RequestScope
} from "@/lib/coreDispatch";

import {
  normalise
} from "@/lib/projectFinance";

import {
  enabled
} from "@/lib/engineQueue";

const hash = (
  v: unknown
) =>
  createHash("sha256")
    .update(
      JSON.stringify(v)
    )
    .digest("hex");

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
      db,
      uid
    } = u;

    const post =
      req.method === "POST";

    const body = post

      ? await req
          .json()
          .catch(() => null)

      : null;

    const id = post

      ? body?.id

      : new URL(
          req.url
        ).searchParams.get("id");

    if (
      typeof id !== "string" ||

      !/^brief-[a-f0-9]{64}$/.test(id)
    ) {
      return send(
        {
          error: "Invalid quote."
        },

        400
      );
    }

    const customer =
      db.collection(
        "customers"
      ).doc(uid);

    const head =
      customer.collection(
        "interviews"
      ).doc("scope");

    const agreement =
      db.collection(
        "coreAgreements"
      ).doc(id);

    return await db.runTransaction(
      async tx => {
        const [
          profile,
          account,
          latest,
          saved,
          prior,
          ticket,
          flags,
          platform
        ] = await tx.getAll(
          customer,

          db.collection(
            "users"
          ).doc(uid),

          head,

          db.collection(
            "coreQuotes"
          ).doc(id),

          agreement,

          db.collection(
            "corePricingRequests"
          ).doc(id),

          db.doc(
            "settings/coreEngines"
          ),

          db.doc(
            "settings/platform"
          )
        );

        if (
          !profile.exists ||

          account.get(
            "role"
          ) !== "customer" ||

          saved.get(
            "customer"
          ) !== uid
        ) {
          return send(
            {
              error:
                "Quote unavailable."
            },

            403
          );
        }

        if (prior.exists) {
          if (
            prior.get(
              "owner"
            ) !== uid ||

            (
              post &&

              prior.get(
                "digest"
              ) !== body.digest
            )
          ) {
            return send(
              {
                error:
                  "Reload the accepted quote."
              },

              409
            );
          }

          return send({
            receipt:
              prior.get("receipt")
          });
        }

        const version =
          latest.get("latest");

        const fingerprint =
          latest.get("fingerprint");

        if (
          !Number.isSafeInteger(
            version
          ) ||

          !fingerprint ||

          id !==
            "brief-" +

            hash([
              uid,

              version,

              fingerprint
            ]) ||

          saved.get(
            "briefVersion"
          ) !== version ||

          saved.get(
            "briefFingerprint"
          ) !== fingerprint ||

          ticket.get(
            "status"
          ) !== "priced" ||

          ticket.get(
            "quoteId"
          ) !== id ||

          ticket.get(
            "customer"
          ) !== uid ||

          ticket.get(
            "fingerprint"
          ) !== fingerprint
        ) {
          return send(
            {
              error:
                "Use the latest confirmed brief and quote."
            },

            409
          );
        }

        const brief =
          await tx.get(
            head.collection(
              "versions"
            ).doc(
              String(version)
            )
          );

        const q =
          saved.data() as Omit<
            Quote,
            "id"
          >;

        const scope =
          brief.get("scope");

        const assessment =
          ticket.get("assessment");

        if (
          brief.get(
            "owner"
          ) !== uid ||

          brief.get(
            "fingerprint"
          ) !== fingerprint ||

          brief.get(
            "status"
          ) !== "Customer confirmed" ||

          brief.get(
            "pending"
          )?.length !== 0 ||

          brief.get(
            "answers.engine"
          ) !== q.engine ||

          typeof scope !== "string" ||

          !scope.trim() ||

          scope.length > 12000 ||

          saved.get(
            "currency"
          ) !== "ZAR" ||

          assessment?.verified !== true ||

          assessment.fingerprint !==
            fingerprint ||

          assessment.domain === "new" ||

          ticket.get(
            "features"
          )?.includes("domain") ||

          (
            q.engine === "website" &&

            (
              ![
                "existing",
                "subdomain"
              ].includes(
                assessment.domain
              ) ||

              !Number.isSafeInteger(
                assessment.pages
              ) ||

              assessment.pages < 1
            )
          )
        ) {
          return send(
            {
              error:
                "Scope or domain needs review."
            },

            409
          );
        }

        const d = q.decision;

        if (
          !(
            q.status === "automatic" &&
            !d
          ) &&

          !(
            q.status === "approved" &&

            d &&

            process.env.STOCKAI_OWNER_UID &&

            d.actor ===
              process.env.STOCKAI_OWNER_UID
          )
        ) {
          return send(
            {
              error:
                "This quote is not approved."
            },

            409
          );
        }

        const prices = d

          ? d.prices

          : q.lines.map(
              l => l.price
            );

        const subtotal =
          total(prices);

        const price = d
          ? d.total
          : subtotal;

        const monthly = d
          ? d.monthly
          : q.monthly;

        if (
          !cents(price) ||

          !cents(monthly) ||

          prices.length !==
            q.lines.length ||

          !prices.length
        ) {
          return send(
            {
              error:
                "Check quotation amounts."
            },

            409
          );
        }

        const test =
          process.env
            .CORE_TEST_CUSTOMER_UID === uid;

        const mode =
          test ? "test" : "live";

        const project =
          "project-" +

          hash([
            uid,

            id,

            mode
          ]);

        const terms = {
          id,

          version,

          mode,

          engine: q.engine,

          currency: "ZAR",

          scope,

          lines:
            q.lines.map(
              (
                l,
                i
              ) => ({
                label:
                  l.label,

                price:
                  prices[i]
              })
            ),

          price,

          monthly,

          adjustment:
            price - subtotal,

          pages:
            assessment.pages ?? null,

          domain:
            assessment.domain ?? null,

          websiteTerms:
            q.engine === "website"

              ? "4 initial revisions included. R25 per page after launch."

              : ""
        };

        const digest = hash([
          terms,

          fingerprint,

          q.status,

          d?.at ?? null
        ]);

        if (!post) {
          return send({
            ...terms,

            digest
          });
        }

        if (
          body.confirm !== true ||

          body.digest !== digest
        ) {
          return send(
            {
              error:
                "Quote changed. Review again."
            },

            409
          );
        }

        if (
          platform.get(
            "maintenance"
          ) === true
        ) {
          return send(
            {
              error:
                "Maintenance in progress."
            },

            503
          );
        }

        const receipt = {
          id,

          project,

          mode,

          version,

          price,

          monthly,

          acceptedAt:
            Date.now(),

          status:
            test

              ? "Test demo queued"

              : "Awaiting verified payment"
        };

        if (test) {
          if (
            platform.get(
              "demosPaused"
            ) === true ||

            !enabled(
              flags.data() ?? {},

              q.engine
            )
          ) {
            return send(
              {
                error:
                  "Test demos are paused for this engine."
              },

              409
            );
          }

          const ids: string[] =
            saved.get(
              "breakdown"
            ).map(
              (
                row: {
                  id: string;
                }
              ) => row.id
            );

          const selected =
            normalise([
              ...(
                ids.includes("ledger")

                  ? ["ledger"]

                  : []
              ),

              ...(
                ids.includes("payroll")

                  ? ["payroll"]

                  : []
              ),

              ...(
                ids.includes("stock")

                  ? ["inventory"]

                  : []
              )
            ]);

          const buildBrief =
            q.engine === "website"

              ? scope +

                "\nConfirmed website: " +

                terms.pages +

                " pages, domain: " +

                terms.domain

              : scope;

          if (
            buildBrief.length > 12000
          ) {
            return send(
              {
                error:
                  "Shorten the build brief."
              },

              409
            );
          }

          const link: RequestScope = {
            owner: uid,

            project,

            mode: "test",

            brief: buildBrief,

            ...(
              selected.length

                ? {
                    finance: {
                      version: 1,

                      selected
                    }
                  }

                : {}
            )
          };

          const dispatch =
            await prepareDemo(
              db,

              tx,

              id,

              q,

              link,

              true
            );

          tx.create(
            db.collection(
              "coreDemoRequests"
            ).doc(id),

            link
          );

          dispatch();
        }

        tx.create(
          agreement,

          {
            owner: uid,

            terms,

            receipt,

            digest,

            fingerprint,

            paymentStatus:
              test

                ? "test_only"

                : "unverified"
          }
        );

        return send({
          receipt
        });
      }
    );
  } catch {
    return send(
      {
        error:
          "Unable to confirm. Reload to check your agreement."
      },

      503
    );
  }
}

export {
  handle as GET,

  handle as POST
};
