import {
  FieldPath
} from "firebase-admin/firestore";

import {
  identity
} from "@/lib/identity";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

const key =
  /^(bank|catalogue)-[a-f0-9]{64}$/;

const reply = (
  data: object,
  status = 200
) =>
  Response.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store"
    }
  });

const version = (
  t?: {
    seconds: number;
    nanoseconds: number;
  }
) =>
  t
    ? t.seconds + ":" + t.nanoseconds
    : "";

async function handle(req: Request) {
  try {
    const u = await identity(req);

    if (
      u?.role !== "admin" ||
      !process.env.STOCKAI_OWNER_UID ||
      u.uid !== process.env.STOCKAI_OWNER_UID ||
      (
        req.headers.has("sec-fetch-site") &&
        req.headers.get("sec-fetch-site") !==
          "same-origin"
      )
    ) {
      return reply({}, 403);
    }

    const blocks = u.db.collection(
      "shieldQuarantine"
    );

    const audit = u.db.collection(
      "shieldQuarantineAudit"
    );

    if (req.method === "GET") {
      const after = new URL(
        req.url
      ).searchParams.get("after");

      if (after && !key.test(after)) {
        return reply({}, 400);
      }

      const q = blocks.orderBy(
        FieldPath.documentId()
      );

      const [page, history] =
        await Promise.all([
          (
            after
              ? q.startAfter(after)
              : q
          ).limit(21).get(),

          audit
            .orderBy("at", "desc")
            .limit(10)
            .get()
        ]);

      return reply({
        rows: page.docs
          .slice(0, 20)
          .map(d => ({
            id: d.id,
            version: version(d.updateTime),
            at: d.get("at"),
            actor: d.get("actor"),
            reason: d.get("reason"),
            lastReview:
              d.get("lastReview") ?? null
          })),

        next:
          page.size > 20
            ? page.docs[19].id
            : "",

        history: history.docs.map(
          d => d.data()
        )
      });
    }

    const {
      id,
      action,
      note,
      confirmed,
      version: seen
    } = await readJson(req, 8000);

    if (
      typeof id !== "string" ||
      !key.test(id) ||
      typeof seen !== "string" ||
      !seen ||
      typeof note !== "string" ||
      !note.trim() ||
      note.length > 500 ||
      (
        action !== "keep" &&
        action !== "release"
      ) ||
      (
        action === "release" &&
        confirmed !== true
      )
    ) {
      return reply({}, 400);
    }

    const ref = blocks.doc(id);

    const event = audit.doc();

    const saved =
      await u.db.runTransaction(
        async tx => {
          const d = await tx.get(ref);

          if (
            !d.exists ||
            version(d.updateTime) !== seen ||
            d.get("decision") !== "blocked" ||
            id !==
              d.get("area") +
                "-" +
                d.get("digest")
          ) {
            return false;
          }

          tx.create(event, {
            id,
            action,
            note: note.trim(),
            by: u.uid,
            at: Date.now(),
            actor: d.get("actor"),
            reason: d.get("reason"),
            blockedAt: d.get("at"),
            version: seen,
            previousReview:
              d.get("lastReview") ?? null
          });

          if (action === "release") {
            tx.delete(ref);
          } else {
            tx.update(ref, {
              lastReview: event.id
            });
          }

          return true;
        }
      );

    return reply(
      { saved },
      saved ? 200 : 409
    );
  } catch (e) {
    return reply(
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
