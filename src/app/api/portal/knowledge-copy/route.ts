import { identity } from "@/lib/identity";

import { validId } from "@/lib/engineQueue";

import {
  safeId,
  environment
} from "@/lib/projectFinance";

import {
  learningScopeId
} from "@/lib/assistantLearning";

import {
  inspect
} from "@/lib/buildGuard";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

function send(
  body: unknown,
  status = 200
) {
  return Response.json(
    body,
    {
      status,

      headers: {
        "Cache-Control": "private, no-store"
      }
    }
  );
}

export async function POST(req: Request) {
  try {
    const user = await identity(req);

    if (user?.role !== "customer") {
      return send({}, 403);
    }

    const {
      db,
      uid
    } = user;

    const {
      from,
      to,
      code,
      action,
      version
    } = await readJson(req, 4096);

    if (
      !validId(from) ||

      !validId(to) ||

      from === to ||

      typeof code !== "string" ||

      !/^[A-Z0-9][A-Z0-9_-]{0,63}$/.test(
        code
      ) ||

      ![
        "preview",
        "copy"
      ].includes(action) ||

      (
        action === "copy" &&

        (
          !Number.isSafeInteger(version) ||
          version < 1
        )
      )
    ) {
      return send({}, 400);
    }

    return await db.runTransaction(
      async tx => {
        const [
          account,
          customer,
          guard
        ] = await tx.getAll(
          db.collection("users").doc(uid),

          db.collection("customers").doc(uid),

          db.doc("settings/buildGuard")
        );

        if (
          account.get("role") !== "customer" ||

          !customer.exists
        ) {
          return send({}, 403);
        }

        async function library(job: string) {
          const build = await tx.get(
            db.doc(
              "coreBuildJobs/" + job
            )
          );

          const s = build.get("scope");

          if (
            build.get("engine") !== "website" ||

            s?.delivery !== "demo" ||

            s.owner !== uid ||

            s.quoteId !== job ||

            !safeId(s.project) ||

            ![
              "test",
              "live"
            ].includes(s.mode)
          ) {
            return null;
          }

          const scope = {
            owner: uid,

            project: s.project,

            job,

            mode: s.mode
          };

          const [
            purchase,
            profile
          ] = await tx.getAll(
            db.collection(
              "appBuilderPurchases"
            ).doc(s.project),

            db.doc(
              "coreBusinessProfiles/" +
                learningScopeId(scope)
            )
          );

          if (
            purchase.get("ownerUid") !== uid ||

            purchase.get("quoteId") !== job ||

            environment(
              purchase.get("mode"),
              purchase.get("status")
            ) !== s.mode ||

            !profile.exists ||

            Object.entries(scope).some(
              ([k, v]) =>
                profile.get(k) !== v
            )
          ) {
            return null;
          }

          return {
            mode: s.mode,

            ref: profile.ref
              .collection("knowledge")
              .doc(code)
          };
        }

        const source = await library(from);

        const target = await library(to);

        if (
          !source ||
          !target ||
          source.mode !== target.mode
        ) {
          return send({}, 403);
        }

        const [
          record,
          existing
        ] = await tx.getAll(
          source.ref,
          target.ref
        );

        if (existing.exists) {
          return send(
            {
              error:
                "Destination code already exists."
            },
            409
          );
        }

        const item = record.get("approved");

        const current = record.get("version");

        if (
          !item ||

          record.get("code") !== code ||

          !Number.isSafeInteger(current) ||

          current < 1
        ) {
          return send(
            {
              error:
                "No approved source record found."
            },
            404
          );
        }

        const {
          kind,
          title,
          text
        } = item;

        if (
          ![
            "Product",
            "Service",
            "Policy",
            "FAQ"
          ].includes(kind) ||

          typeof title !== "string" ||

          !title.trim() ||

          title.length > 160 ||

          typeof text !== "string" ||

          !text.trim() ||

          text.length > 4000 ||

          /[\x00-\x08\x0b-\x1f]/.test(
            title + text
          ) ||

          inspect(
            [
              code,
              kind,
              title,
              text
            ].join(" "),

            guard.get("rules") ?? []
          ).action !== "allow"
        ) {
          return send(
            {
              error:
                "Record requires review before copying."
            },
            422
          );
        }

        const draft = {
          kind,
          title,
          text
        };

        if (action === "preview") {
          return send({
            draft,
            version: current
          });
        }

        if (current !== version) {
          return send(
            {
              error:
                "Source changed. Preview again."
            },
            409
          );
        }

        const at = Date.now();

        tx.create(
          target.ref,
          {
            code,

            draft,

            version: 1,

            approved: null,

            terms: [],

            updated: at
          }
        );

        tx.create(
          target.ref
            .collection("events")
            .doc("1"),

          {
            action: "copy",

            by: uid,

            at,

            from,

            sourceVersion: current
          }
        );

        return send({
          copied: true
        });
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
