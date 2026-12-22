import {
  createHash
} from "node:crypto";

import {
  identity
} from "@/lib/identity";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

import {
  templatesReady
} from "@/lib/componentLibrary";

import {
  inspect
} from "@/lib/buildGuard";

import {
  internalSource
} from "@/lib/internalWebsiteSource";

const hash = (
  v: unknown
) =>
  createHash("sha256")
    .update(JSON.stringify(v))
    .digest("hex");

const send = (
  body: unknown,
  status = 200
) =>
  Response.json(
    body,
    {
      status,

      headers: {
        "Cache-Control": "private, no-store"
      }
    }
  );

export async function POST(req: Request) {
  try {
    const u = await identity(req);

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

    const {
      id,
      action,
      revision,
      copy
    } = await readJson(
      req,
      180000
    );

    if (
      typeof id !== "string" ||

      !/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(id) ||

      Object.hasOwn(
        Object.prototype,
        id
      ) ||

      ![
        "load",
        "generate"
      ].includes(action)
    ) {
      return send({}, 400);
    }

    const ref = db
      .collection("coreInternalWebsites")
      .doc(
        hash([uid, id])
      );

    return await db.runTransaction(
      async tx => {
        const [
          row,
          catalogue,
          guard
        ] = await tx.getAll(
          ref,

          db.doc("settings/app_pricing"),

          db.doc("settings/buildGuard")
        );

        const p =
          catalogue.data()?.[id];

        const n =
          row.get("revision");

        if (
          !row.exists ||

          row.get("owner") !== uid ||

          row.get("product") !== id ||

          row.get("engine") !== "website" ||

          row.get("state") !== "planned" ||

          !Number.isSafeInteger(n) ||

          n < 1 ||

          !p ||

          p.hidden !== true ||

          p.visible !== false ||

          p.published !== false ||

          p.demoEnabled !== false ||

          row.get("stamp") !== hash(p) ||

          (
            action === "generate" &&
            revision !== n
          )
        ) {
          return send(
            {
              error:
                "Reload and save the current unpublished Website plan."
            },
            409
          );
        }

        const plan =
          row.get("plan");

        const output = ref
          .collection("sources")
          .doc(String(n));

        const [
          saved,
          version
        ] = await tx.getAll(
          output,

          ref.collection("versions")
            .doc(String(n))
        );

        if (
          !version.exists ||

          hash(version.data()) !==
            hash(row.data())
        ) {
          return send({}, 409);
        }

        const extra = plan.moduleIds.filter(
          (k: string) =>
            ![
              "ai",
              "voice"
            ].includes(k)
        );

        if (extra.length) {
          return send(
            {
              error:
                "Additional generation required for " +
                extra.join(", ")
            },
            422
          );
        }

        if (
          JSON.stringify(plan.moduleIds) !==
          '["ai","voice"]'
        ) {
          return send({}, 409);
        }

        const info = {
          name: p.name,

          revision: n,

          paths: plan.paths
        };

        if (saved.exists) {
          if (action === "generate") {
            return send(
              {
                error:
                  "Source already exists. Load it again."
              },
              409
            );
          }

          const files = JSON.parse(
            saved.get("source")
          );

          if (
            saved.get("digest") !== hash(files)
          ) {
            return send({}, 409);
          }

          return send({
            ...info,
            files
          });
        }

        if (action === "load") {
          return send(info);
        }

        if (
          !Array.isArray(copy) ||

          copy.length !==
            plan.paths.length ||

          copy.some(
            v =>
              typeof v !== "string" ||

              !v.trim() ||

              v.length > 4000
          )
        ) {
          return send(
            {
              error:
                "Enter 1 to 4,000 characters for each page."
            },
            400
          );
        }

        const text = [
          p.name,

          p.description,

          ...(p.features ?? []),

          plan.brief,

          ...plan.paths,

          ...copy
        ].join("\n");

        if (
          inspect(
            text,

            guard.get("rules") ?? []
          ).action !== "allow"
        ) {
          return send(
            {
              error:
                "Content requires review."
            },
            422
          );
        }

        if (
          !await templatesReady(db, tx)
        ) {
          return send(
            {
              error:
                "Activate the approved Website templates in the CORE library."
            },
            409
          );
        }

        let files;

        try {
          files = internalSource(
            uid,

            ref.id,

            p.name,

            plan.paths,

            copy,

            plan.files
          );

        } catch {
          return send(
            {
              error:
                "Source inspection failed. Review the plan and page content."
            },
            422
          );
        }

        tx.create(
          output,
          {
            owner: uid,

            revision: n,

            source: JSON.stringify(files),

            digest: hash(files),

            state: "inspected",

            at: Date.now()
          }
        );

        return send({
          ...info,
          files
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
