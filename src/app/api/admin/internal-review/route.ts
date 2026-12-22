import { createHash } from "node:crypto";

import { identity } from "@/lib/identity";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

import { inspect } from "@/lib/buildGuard";

const hash = (v: unknown) =>
  createHash("sha256")
    .update(JSON.stringify(v))
    .digest("hex");

const send = (
  body: unknown,
  status = 200
) =>
  Response.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store"
    }
  });

type Page = {
  title: string;
  path: string;
  body: string;
};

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

    const { db, uid } = u;

    const b = await readJson(req, 4096);

    const { id, action } = b;

    if (
      typeof id !== "string" ||

      !/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(id) ||

      Object.hasOwn(Object.prototype, id) ||

      ![
        "load",
        "approve",
        "withdraw"
      ].includes(action)
    ) {
      return send({}, 400);
    }

    const ref = db
      .collection("coreInternalWebsites")
      .doc(hash([uid, id]));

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

        const p = catalogue.data()?.[id];

        const n = row.get("revision");

        if (
          !p ||

          p.hidden !== true ||

          p.visible !== false ||

          p.published !== false ||

          p.demoEnabled !== false ||

          row.get("stamp") !== hash(p) ||

          row.get("owner") !== uid ||

          row.get("product") !== id ||

          row.get("engine") !== "website" ||

          !Number.isSafeInteger(n) ||

          n < 1
        ) {
          return send(
            {
              error:
                "Save the current unpublished product plan first."
            },
            409
          );
        }

        const review = ref
          .collection("reviews")
          .doc(String(n));

        const [
          source,
          check,
          version,
          old
        ] = await tx.getAll(
          ref.collection("sources")
            .doc(String(n)),

          db.collection("coreInternalChecks")
            .doc(hash([uid, id, n])),

          ref.collection("versions")
            .doc(String(n)),

          review
        );

        const digest = source.get("digest");

        if (
          !version.exists ||

          hash(version.data()) !==
            hash(row.data()) ||

          source.get("owner") !== uid ||

          source.get("revision") !== n ||

          source.get("state") !== "inspected" ||

          check.get("state") !== "verified" ||

          check.get("owner") !== uid ||

          check.get("id") !== id ||

          check.get("revision") !== n ||

          check.get("digest") !== digest ||

          !/^[a-f0-9]{64}$/.test(
            check.get("image")
          )
        ) {
          return send(
            {
              error:
                "Complete verification for this revision first."
            },
            409
          );
        }

        const entries: [
          string,
          string
        ][] = JSON.parse(
          source.get("source")
        );

        const checked = hash([
          "source-v1-" + digest,

          entries
        ]);

        if (
          hash(entries) !== digest ||

          check.get("checkedDigest") !== checked
        ) {
          return send(
            {
              error:
                "Source integrity check failed."
            },
            409
          );
        }

        const files = new Map(entries);

        const match = files
          .get("src/lib/translations.ts")
          ?.match(
            /export const site = ([\s\S]+);\s*$/
          );

        const css = files.get(
          "src/app/globals.css"
        );

        if (
          !match ||

          !css ||

          css.includes("<")
        ) {
          return send({}, 422);
        }

        const site = JSON.parse(match[1]);

        const pages: Page[] = site.pages;

        if (
          site.name !== p.name ||

          !Array.isArray(pages) ||

          !pages.length ||

          pages.some(
            v =>
              typeof v.title !== "string" ||

              typeof v.body !== "string" ||

              typeof v.path !== "string"
          ) ||

          hash(
            pages.map(v => v.path)
          ) !== hash(
            row.get("plan").paths
          )
        ) {
          return send({}, 422);
        }

        const token = hash([
          uid,

          id,

          n,

          row.get("stamp"),

          digest,

          checked,

          check.get("image")
        ]);

        let sequence = old.exists
          ? old.get("sequence")
          : 0;

        if (
          !Number.isSafeInteger(sequence) ||

          sequence < 0 ||

          (
            old.exists &&
            old.get("token") !== token
          )
        ) {
          return send({}, 409);
        }

        let approved =
          old.get("approved") === true;

        if (action !== "load") {
          if (
            b.token !== token ||

            b.sequence !== sequence ||

            b.confirmed !== true ||

            approved === (action === "approve")
          ) {
            return send(
              {
                error:
                  "Decision changed. Reload the preview."
              },
              409
            );
          }

          if (
            action === "approve" &&

            inspect(
              [
                p.name,

                ...pages.map(v => v.body)
              ].join("\n"),

              guard.get("rules") ?? []
            ).action !== "allow"
          ) {
            return send(
              {
                error:
                  "The current content rules require review."
              },
              422
            );
          }

          approved = action === "approve";

          sequence++;

          const event = {
            owner: uid,

            product: id,

            revision: n,

            digest,

            checked,

            token,

            sequence,

            approved,

            at: Date.now()
          };

          tx.set(
            review,
            event
          );

          tx.create(
            review.collection("events")
              .doc(String(sequence)),

            event
          );
        }

        return send({
          name: site.name,

          pages: pages.map(
            ({
              path,
              title,
              body
            }) => ({
              path,
              title,
              body
            })
          ),

          css,

          revision: n,

          approved,

          sequence,

          token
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
