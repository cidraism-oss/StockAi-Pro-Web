import {
  createHash
} from "node:crypto";

import {
  FieldPath
} from "firebase-admin/firestore";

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
  searchApproved,
  terms
} from "@/lib/businessKnowledge";

const send = (
  body: unknown,

  status = 200
) =>
  Response.json(
    body,

    {
      status,

      headers: {
        "Cache-Control":
          "private, no-store"
      }
    }
  );

const codeOK = (
  v: unknown
) =>
  typeof v === "string" &&

  /^[A-Z0-9][A-Z0-9_-]{0,63}$/.test(
    v
  );

const textOK = (
  v: unknown,

  max: number
) =>
  typeof v === "string" &&

  v.trim() &&

  v.length <= max &&

  !/[\x00-\x08\x0b-\x1f]/.test(v);

export async function POST(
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

    const b = await readJson(
      req,
      32000
    );

    const {
      job,
      action,
      code
    } = b;

    if (
      !validId(job) ||

      ![
        "list",
        "search",
        "save",
        "approve",
        "withdraw"
      ].includes(action)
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
            "live",
            "test"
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

        const [
          profile,
          customer,
          account,
          purchase,
          guard
        ] = await tx.getAll(
          db.doc(
            "coreBusinessProfiles/" +
              id
          ),

          db.collection(
            "customers"
          ).doc(uid),

          db.collection(
            "users"
          ).doc(uid),

          db.collection(
            "appBuilderPurchases"
          ).doc(s.project),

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

        if (!profile.exists) {
          return send(
            {
              error:
                "Save your business profile first."
            },

            409
          );
        }

        if (
          profile.get("owner") !==
            uid ||

          profile.get("job") !==
            job ||

          profile.get("project") !==
            s.project ||

          profile.get("mode") !==
            s.mode
        ) {
          return send({}, 403);
        }

        const items =
          profile.ref.collection(
            "knowledge"
          );

        const rules =
          guard.get("rules") ?? [];

        if (action === "search") {
          if (
            !textOK(
              b.question,
              500
            )
          ) {
            return send({}, 400);
          }

          return send(
            await searchApproved(
              tx,

              profile,

              b.question,

              rules
            )
          );
        }

        if (action === "list") {
          if (
            b.after &&
            !codeOK(b.after)
          ) {
            return send({}, 400);
          }

          const q = items.orderBy(
            FieldPath.documentId()
          );

          const page = await tx.get(
            (
              b.after
                ? q.startAfter(b.after)
                : q
            ).limit(21)
          );

          return send({
            rows: page.docs
              .slice(0, 20)
              .map(
                d => ({
                  code: d.id,

                  draft:
                    d.get("draft"),

                  approved:
                    d.get("approved"),

                  version:
                    d.get("version")
                })
              ),

            next:
              page.size > 20
                ? page.docs[19].id
                : ""
          });
        }

        if (
          !codeOK(code) ||

          !Number.isSafeInteger(
            b.version
          ) ||

          b.version < 0
        ) {
          return send({}, 400);
        }

        const ref = items.doc(code);

        const old = await tx.get(
          ref
        );

        const version = old.exists
          ? old.get("version")
          : 0;

        if (
          version !== b.version ||

          !Number.isSafeInteger(
            version + 1
          )
        ) {
          return send(
            {
              error:
                "Record changed or code already used. Reload the list."
            },

            409
          );
        }

        let draft =
          old.get("draft");

        let approved =
          old.get("approved") ?? null;

        const at = Date.now();

        if (action === "save") {
          if (
            ![
              "Product",
              "Service",
              "Policy",
              "FAQ"
            ].includes(b.kind) ||

            !textOK(
              b.title,
              160
            ) ||

            !textOK(
              b.text,
              4000
            )
          ) {
            return send({}, 400);
          }

          draft = {
            kind: b.kind,

            title: b.title.trim(),

            text: b.text.trim()
          };
        } else {
          if (
            !old.exists ||

            b.confirmed !== true
          ) {
            return send({}, 400);
          }

          approved =
            action === "approve"
              ? draft
              : null;

          if (approved) {
            const result = inspect(
              [
                code,

                draft.kind,

                draft.title,

                draft.text
              ].join(" "),

              rules
            );

            if (
              result.action !==
              "allow"
            ) {
              tx.create(
                db.collection(
                  "coreGuardEvents"
                ).doc(),

                {
                  ...result,

                  uid,

                  stage:
                    "business-library",

                  at,

                  version:
                    guard.get(
                      "version"
                    ) ?? 0
                }
              );

              return send(
                {
                  error:
                    "Approval blocked or requires review. Contact support."
                },

                422
              );
            }
          }
        }

        const row = {
          code,

          draft,

          approved,

          version: version + 1
        };

        tx.set(
          ref,

          {
            ...row,

            updated: at,

            terms: approved
              ? terms(
                  [
                    code,

                    approved.kind,

                    approved.title,

                    approved.text
                  ].join(" ")
                )
              : []
          }
        );

        tx.create(
          ref.collection(
            "events"
          ).doc(
            String(row.version)
          ),

          {
            action,

            by: uid,

            at
          }
        );

        return send(row);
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
