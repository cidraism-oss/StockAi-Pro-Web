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
  inspect
} from "@/lib/buildGuard";

import {
  modules
} from "@/lib/databaseSchema";

import {
  websiteSourcePlan
} from "@/lib/sourcePlan";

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
    const user = await identity(req);

    if (
      user?.role !== "admin" ||

      !process.env.STOCKAI_OWNER_UID ||

      user.uid !== process.env.STOCKAI_OWNER_UID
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

    const id = b.id;

    if (
      ![
        "load",
        "save"
      ].includes(b.action) ||

      typeof id !== "string" ||

      !/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(id) ||

      Object.hasOwn(
        Object.prototype,
        id
      )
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
          catalogue,
          guard,
          old
        ] = await tx.getAll(
          db.doc("settings/app_pricing"),

          db.doc("settings/buildGuard"),

          ref
        );

        const p = catalogue.data()?.[id];

        if (
          !p ||

          typeof p.name !== "string" ||

          p.published !== false ||

          p.visible !== false ||

          p.hidden !== true ||

          p.demoEnabled !== false
        ) {
          return send(
            {
              error:
                "Save an unpublished product with its demo disabled first."
            },
            409
          );
        }

        const stamp = hash(p);

        const revision = old.exists
          ? old.get("revision")
          : 0;

        if (
          old.exists &&

          (
            old.get("owner") !== uid ||

            old.get("product") !== id ||

            !Number.isSafeInteger(revision) ||

            revision < 1
          )
        ) {
          return send({}, 409);
        }

        const info = {
          name: p.name,

          stamp,

          revision,

          options: Object.keys(
            modules
          ).filter(
            k =>
              ![
                "ai",
                "voice",
                "domain"
              ].includes(k)
          )
        };

        if (b.action === "load") {
          return send({
            ...info,

            plan:
              old.get("plan") ?? null,

            changed:
              old.exists &&
              old.get("stamp") !== stamp
          });
        }

        if (
          b.stamp !== stamp ||

          b.revision !== revision ||

          !Number.isSafeInteger(
            revision + 1
          )
        ) {
          return send(
            {
              error:
                "Product or plan changed. Load it again."
            },
            409
          );
        }

        if (
          b.engine !== "website" ||

          b.confirmed !== true ||

          typeof b.brief !== "string" ||

          !b.brief.trim() ||

          b.brief.length > 4000 ||

          !Array.isArray(b.paths) ||

          !b.paths.length ||

          b.paths.length > 100 ||

          b.paths.some(
            (v: unknown) =>
              typeof v !== "string" ||

              v.length > 240
          ) ||

          !Array.isArray(b.selected) ||

          b.selected.length >
            info.options.length ||

          b.selected.some(
            (v: unknown) =>
              typeof v !== "string" ||

              !info.options.includes(v)
          )
        ) {
          return send(
            {
              error:
                "Check the Website brief, routes and modules."
            },
            400
          );
        }

        const text = [
          p.name,

          p.description,

          ...(
            Array.isArray(p.features)
              ? p.features
              : []
          ),

          b.brief,

          ...b.paths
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
                "The content restrictions require review."
            },
            422
          );
        }

        const ids = new Set<string>();

        function include(k: string) {
          if (ids.has(k)) {
            return;
          }

          ids.add(k);

          modules[k].requires.forEach(
            include
          );
        }

        [
          "ai",
          "voice",
          ...b.selected
        ].forEach(include);

        const moduleIds = [
          ...ids
        ].sort();

        const pages = b.paths.map(
          (path: string) => ({
            path,

            title:
              path === "/"
                ? "Home"
                : path
                    .slice(1)
                    .replace(/[-/]/g, " ")
          })
        );

        let generated;

        try {
          generated = websiteSourcePlan(
            {
              owner: uid,

              project: ref.id,

              mode: "test",

              delivery: "demo",

              approvedIds: moduleIds
            },

            {
              needsReview: false,

              moduleIds,

              pages
            }
          );

        } catch {
          return send(
            {
              error:
                "Check for duplicate or reserved paths and include / for Home."
            },
            400
          );
        }

        const plan = {
          brief: b.brief.trim(),

          paths: b.paths,

          selected: b.selected,

          moduleIds,

          files: generated.files.map(
            f => f.path
          )
        };

        const row = {
          owner: uid,

          product: id,

          engine: "website",

          state: "planned",

          stamp,

          revision: revision + 1,

          plan,

          at: Date.now()
        };

        tx.set(
          ref,
          row
        );

        tx.create(
          ref.collection("versions")
            .doc(
              String(row.revision)
            ),

          row
        );

        return send({
          ...info,

          revision: row.revision,

          plan,

          changed: false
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
