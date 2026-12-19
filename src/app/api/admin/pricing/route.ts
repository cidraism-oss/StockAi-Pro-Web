import { createHash } from "node:crypto";

import { identity } from "@/lib/identity";

import {
  cents,
  classify
} from "@/lib/quotes";

import {
  priceBrief
} from "@/lib/briefPricing";

import {
  financeIds,
  featurePlan
} from "@/lib/featurePlan";

const send = (
  data: unknown,
  status = 200
) =>
  Response.json(data, {
    status,

    headers: {
      "Cache-Control":
        "private, no-store"
    }
  });

const ids = (
  "website extraPage subdomain apps software business ai voice auth files documents " +
  "payments shop email messaging maps tracking booking currency"
)
  .split(" ")
  .concat(financeIds);

async function handle(
  req: Request
) {
  try {
    const u = await identity(req);

    if (
      u?.role !== "admin" ||

      !process.env.STOCKAI_OWNER_UID ||

      u.uid !==
        process.env.STOCKAI_OWNER_UID
    ) {
      return send(
        {
          error:
            "Owner access required."
        },
        403
      );
    }

    const { db, uid } = u;

    const card =
      db.doc("settings/coreRateCard");

    const audit =
      db.collection("corePricingAudit");

    const tickets =
      db.collection("corePricingRequests");

    const settings =
      db.doc("settings/coreQuotes");

    if (req.method === "GET") {
      const [
        saved,
        pending,
        changes,
        config
      ] = await Promise.all([
        card.get(),

        tickets
          .where(
            "status",
            "==",
            "checking"
          )
          .limit(50)
          .get(),

        audit
          .orderBy("at", "desc")
          .limit(15)
          .get(),

        settings.get()
      ]);

      const {
        _adjustment = 0,
        ...rates
      } = saved.get("rates") ?? {};

      return send({
        ids,

        rates,

        adjustment: _adjustment,

        version:
          saved.get("version") ?? 0,

        threshold:
          config.get("threshold") ??
          1000000,

        pending: pending.docs.map(
          d => ({
            id: d.id,

            reason: d.get("reason"),

            version: d.get("version")
          })
        ),

        changes: changes.docs.map(
          d => d.data()
        )
      });
    }

    const b = await req
      .json()
      .catch(() => null);

    if (
      !b ||
      !cents(b.version)
    ) {
      return send(
        {
          error: "Invalid request."
        },
        400
      );
    }

    const note =
      typeof b.note === "string"
        ? b.note.trim()
        : "";

    return await db.runTransaction(
      async tx => {
        const saved =
          await tx.get(card);

        const rates =
          saved.get("rates") ?? {};

        if (
          (saved.get("version") ?? 0) !==
          b.version
        ) {
          return send(
            {
              error:
                "Reload rates first."
            },
            409
          );
        }

        const at = Date.now();

        const version =
          b.version + 1;

        if (b.action === "adjust") {
          const value =
            b.adjustment;

          if (
            !Number.isInteger(value) ||

            Math.abs(value) > 20 ||

            !note ||

            note.length > 800
          ) {
            return send(
              {
                error:
                  "Check adjustment and reason."
              },
              400
            );
          }

          tx.set(
            card,

            {
              version,

              rates: {
                _adjustment: value
              }
            },

            {
              merge: true
            }
          );

          tx.create(
            audit.doc(),

            {
              actor: uid,

              at,

              version,

              id: "Complexity",

              note:
                (rates._adjustment ?? 0) +
                "% → " +
                value +
                "% · " +
                note
            }
          );

          return send({
            ok: true
          });
        }

        if (b.action === "rate") {
          const {
            id,
            cost,
            price,
            runningCost,
            monthly,
            verified
          } = b;

          if (
            typeof id !== "string" ||

            (
              b.create &&
              Object.hasOwn(rates, id)
            ) ||

            (
              !ids.includes(id) &&

              !/^custom_[a-z0-9_]{1,60}$/.test(
                id
              )
            ) ||

            ![
              cost,
              price,
              runningCost,
              monthly
            ].every(cents) ||

            typeof verified !==
              "boolean" ||

            !note ||

            note.length > 800 ||

            (
              !Object.hasOwn(rates, id) &&

              Object.keys(rates)
                .filter(
                  k => k !== "_adjustment"
                ).length >= 200
            )
          ) {
            return send(
              {
                error:
                  "Check rate, amounts and reason."
              },
              400
            );
          }

          if (
            ["ai", "voice"].includes(id) &&

            (price || monthly)
          ) {
            return send(
              {
                error:
                  "AI and voice are included. Set both selling prices to zero."
              },
              400
            );
          }

          const rate = {
            cost,

            price,

            runningCost,

            monthly,

            verified,

            override: true
          };

          tx.set(
            card,

            {
              version,

              rates: {
                [id]: rate
              }
            },

            {
              merge: true
            }
          );

          tx.create(
            audit.doc(),

            {
              actor: uid,

              at,

              version,

              id,

              note,

              before:
                rates[id] ?? null,

              after: rate
            }
          );

          return send({
            ok: true
          });
        }

        if (
          ![
            "view",
            "preview",
            "issue"
          ].includes(b.action) ||

          typeof b.id !== "string" ||

          !/^brief-[a-f0-9]{64}$/.test(
            b.id
          )
        ) {
          return send(
            {
              error: "Invalid request."
            },
            400
          );
        }

        const ref =
          tickets.doc(b.id);

        const quote = db
          .collection("coreQuotes")
          .doc(b.id);

        const [
          ticket,
          existing,
          config
        ] = await tx.getAll(
          ref,
          quote,
          settings
        );

        if (
          ticket.get("status") !==
            "checking" ||

          existing.exists
        ) {
          return send(
            {
              error:
                "Request no longer open."
            },
            409
          );
        }

        const owner =
          ticket.get("customer");

        const v =
          ticket.get("version");

        const customer = db
          .collection("customers")
          .doc(owner);

        const head = customer
          .collection("interviews")
          .doc("scope");

        const [
          current,
          record,
          profile,
          user
        ] = await tx.getAll(
          head,

          head.collection("versions")
            .doc(String(v)),

          customer,

          db.collection("users")
            .doc(owner)
        );

        const doc = record.data();

        if (
          current.get("latest") !== v
        ) {
          tx.update(
            ref,

            {
              status: "superseded",

              updated: at
            }
          );

          return send(
            {
              error:
                "Superseded brief removed. Reload."
            },
            409
          );
        }

        if (
          !profile.exists ||

          user.get("role") !==
            "customer" ||

          !doc ||

          doc.owner !== owner ||

          doc.version !== v ||

          doc.fingerprint !==
            ticket.get("fingerprint") ||

          doc.fingerprint !==
            current.get("fingerprint") ||

          doc.status !==
            "Customer confirmed" ||

          doc.pending.length ||

          doc.scope.length > 12000
        ) {
          return send(
            {
              error:
                "Check customer and confirmed scope."
            },
            409
          );
        }

        const plan = featurePlan(
          doc as Parameters<
            typeof featurePlan
          >[0]
        );

        if (b.action === "view") {
          return send({
            id: b.id,

            scope: doc.scope,

            engine: plan.engine,

            features:
              plan.items.map(
                i => i.id
              ),

            checks: plan.checks,

            fingerprint: doc.fingerprint
          });
        }

        if (
          b.fingerprint !==
            doc.fingerprint ||

          !Array.isArray(b.extras) ||

          b.extras.some(
            (e: any) =>
              !e ||
              typeof e.id !== "string"
          )
        ) {
          return send(
            {
              error:
                "Check scope and extras."
            },
            400
          );
        }

        const assessment = {
          fingerprint:
            doc.fingerprint,

          verified: true,

          rationale: note,

          extras: b.extras.map(
            (e: any) => ({
              id: e.id,

              title: e.id,

              units: e.units
            })
          ),

          ...(
            plan.engine === "website"

              ? {
                  pages: b.pages,

                  domain: b.domain
                }

              : {}
          )
        };

        let result;

        try {
          result = priceBrief(
            owner,

            v,

            doc.fingerprint,

            plan,

            assessment,

            rates
          );
        } catch (e) {
          return send(
            {
              error:
                e instanceof Error
                  ? e.message
                  : "Check rates."
            },
            400
          );
        }

        const threshold =
          config.exists
            ? config.get("threshold")
            : 1000000;

        const decision = classify(
          result.estimate,
          threshold
        );

        const status =
          result.cost > result.price ||

          result.runningCost >
            result.monthly

            ? "pending"

            : decision;

        const digest = createHash("sha256")
          .update(
            JSON.stringify([
              b.id,

              assessment,

              result,

              threshold,

              status,

              b.version
            ])
          )
          .digest("hex");

        if (b.action === "preview") {
          return send({
            ...result,

            status,

            threshold,

            digest
          });
        }

        if (
          b.confirm !== true ||

          digest !== b.digest
        ) {
          return send(
            {
              error: "Preview again."
            },
            409
          );
        }

        tx.create(
          quote,

          {
            ...result.estimate,

            created: at,

            threshold,

            status,

            briefVersion: v,

            briefFingerprint:
              doc.fingerprint,

            currency: "ZAR",

            breakdown:
              result.rows,

            rateVersion:
              b.version
          }
        );

        tx.update(
          ref,

          {
            assessment,

            features:
              plan.items.map(
                i => i.id
              ),

            status: "priced",

            quoteId: b.id,

            updated: at
          }
        );

        tx.create(
          audit.doc(),

          {
            actor: uid,

            at,

            id: b.id,

            note,

            version: b.version,

            status
          }
        );

        return send({
          status
        });
      }
    );
  } catch {
    return send(
      {
        error:
          "Pricing unavailable. Refresh before retrying."
      },
      503
    );
  }
}

export {
  handle as GET,
  handle as POST
};
