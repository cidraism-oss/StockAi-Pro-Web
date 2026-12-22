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

const hash = (v: unknown) =>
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

    const {
      id,
      revision,
      action
    } = await readJson(req, 2048);

    if (
      typeof id !== "string" ||

      !/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(id) ||

      Object.hasOwn(
        Object.prototype,
        id
      ) ||

      !Number.isSafeInteger(revision) ||

      revision < 1 ||

      ![
        "queue",
        "status"
      ].includes(action)
    ) {
      return send({}, 400);
    }

    const plan = db
      .collection("coreInternalWebsites")
      .doc(hash([uid, id]));

    const job = db
      .collection("coreInternalChecks")
      .doc(hash([uid, id, revision]));

    return await db.runTransaction(
      async tx => {
        const [
          row,
          source,
          products,
          old
        ] = await tx.getAll(
          plan,

          plan.collection("sources")
            .doc(String(revision)),

          db.doc("settings/app_pricing"),

          job
        );

        const p = products.data()?.[id];

        const digest = source.get("digest");

        if (
          !p ||

          p.hidden !== true ||

          p.published !== false ||

          p.visible !== false ||

          p.demoEnabled !== false ||

          row.get("stamp") !== hash(p) ||

          row.get("owner") !== uid ||

          row.get("product") !== id ||

          row.get("engine") !== "website" ||

          row.get("revision") !== revision ||

          source.get("owner") !== uid ||

          source.get("revision") !== revision ||

          source.get("state") !== "inspected" ||

          !/^[a-f0-9]{64}$/.test(digest) ||

          (
            old.exists &&
            old.get("digest") !== digest
          )
        ) {
          return send(
            {
              error:
                "Reload the current unpublished product and generated source."
            },
            409
          );
        }

        const state = old.exists
          ? old.get("state")
          : "ready";

        if (
          action === "status" ||

          ![
            "ready",
            "failed"
          ].includes(state)
        ) {
          return send({
            state,

            detail:
              old.get("detail") ?? "",

            attempt:
              old.get("attempt") ?? 0
          });
        }

        const now = Date.now();

        const attempt =
          (old.get("attempt") ?? 0) + 1;

        tx.set(
          job,
          {
            owner: uid,

            id,

            revision,

            digest,

            state: "queued",

            due: now,

            at: now,

            attempt
          }
        );

        return send({
          state: "queued",

          attempt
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
