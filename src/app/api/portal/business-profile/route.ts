import {
  createHash
} from "node:crypto";

import {
  identity
} from "@/lib/identity";

import {
  validId
} from "@/lib/engineQueue";

import {
  environment,
  safeId
} from "@/lib/projectFinance";

import {
  inspect
} from "@/lib/buildGuard";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

import {
  clean,
  keys,
  type Facts,
  type Profile
} from "@/lib/businessProfile";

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
    const user =
      await identity(req);

    if (
      user?.role !== "customer"
    ) {
      return send({}, 403);
    }

    const {
      db,
      uid
    } = user;

    const job = new URL(
      req.url
    ).searchParams.get(
      "job"
    ) ?? "";

    if (!validId(job)) {
      return send({}, 400);
    }

    const body =
      req.method === "POST"
        ? await readJson(
            req,
            80000
          )
        : null;

    const action = body?.action;

    if (
      body &&

      (
        ![
          "save",
          "approve",
          "withdraw"
        ].includes(action) ||

        !Number.isSafeInteger(
          body.version
        ) ||

        body.version < 0
      )
    ) {
      return send({}, 400);
    }

    return await db.runTransaction(
      async tx => {
        const build = await tx.get(
          db.doc(
            "coreBuildJobs/" + job
          )
        );

        const s = build.get(
          "scope"
        );

        if (
          build.get("engine") !==
            "website" ||

          s?.owner !== uid ||

          s.quoteId !== job ||

          !safeId(s.project) ||

          ![
            "test",
            "live"
          ].includes(s.mode)
        ) {
          return send({}, 403);
        }

        const id = createHash(
          "sha256"
        )
          .update(
            JSON.stringify([
              uid,
              s.project,
              s.mode,
              job
            ])
          )
          .digest("hex");

        const ref = db.doc(
          "coreBusinessProfiles/" +
            id
        );

        const [
          customer,
          account,
          purchase,
          doc,
          guard
        ] = await tx.getAll(
          db.collection(
            "customers"
          ).doc(uid),

          db.collection(
            "users"
          ).doc(uid),

          db.collection(
            "appBuilderPurchases"
          ).doc(s.project),

          ref,

          db.doc(
            "settings/buildGuard"
          )
        );

        if (
          !customer.exists ||

          account.get("role") !==
            "customer" ||

          purchase.get(
            "ownerUid"
          ) !== uid ||

          purchase.get(
            "quoteId"
          ) !== job ||

          environment(
            purchase.get("mode"),

            purchase.get("status")
          ) !== s.mode
        ) {
          return send({}, 403);
        }

        const scope = {
          owner: uid,

          project: s.project,

          mode: s.mode,

          job
        };

        if (
          doc.exists &&

          Object.entries(scope).some(
            ([k, v]) =>
              doc.get(k) !== v
          )
        ) {
          return send({}, 403);
        }

        const current: Profile =
          doc.exists
            ? {
                version:
                  doc.get("version"),

                draft:
                  doc.get("draft"),

                approved:
                  doc.get("approved"),

                approvedAt:
                  doc.get("approvedAt")
              }
            : {
                version: 0,

                draft:
                  Object.fromEntries(
                    keys.map(
                      k => [k, ""]
                    )
                  ) as Facts,

                approved: null,

                approvedAt: null
              };

        if (
          !Number.isSafeInteger(
            current.version + 1
          ) ||

          !clean(current.draft) ||

          (
            current.approved !== null &&

            !clean(current.approved)
          )
        ) {
          return send({}, 503);
        }

        if (!body) {
          return send(current);
        }

        if (
          body.version !==
          current.version
        ) {
          return send({}, 409);
        }

        const next = {
          ...current,

          version:
            current.version + 1
        };

        const at = Date.now();

        if (action === "save") {
          const draft =
            clean(body.draft);

          if (!draft) {
            return send({}, 400);
          }

          next.draft = draft;
        } else if (
          action === "approve"
        ) {
          const draft =
            clean(current.draft);

          if (
            body.confirmed !== true ||

            !draft?.name ||

            !draft.overview
          ) {
            return send({}, 400);
          }

          const result = inspect(
            keys
              .map(k => draft[k])
              .join(" "),

            guard.get("rules") ?? []
          );

          if (
            result.action !== "allow"
          ) {
            tx.create(
              db.collection(
                "coreGuardEvents"
              ).doc(),

              {
                ...result,

                uid,

                stage:
                  "business-profile",

                at,

                version:
                  guard.get(
                    "version"
                  ) ?? 0
              }
            );

            return send(
              {
                reason:
                  result.action
              },

              422
            );
          }

          next.approved = draft;

          next.approvedAt = at;
        } else {
          next.approved = null;

          next.approvedAt = null;
        }

        tx.set(
          ref,

          {
            ...scope,

            ...next,

            updated: at
          }
        );

        tx.create(
          ref.collection(
            "events"
          ).doc(
            String(next.version)
          ),

          {
            by: uid,

            action,

            at,

            version:
              next.version
          }
        );

        return send(next);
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

export {
  handle as GET,
  handle as POST
};
