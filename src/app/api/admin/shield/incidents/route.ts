import { identity } from "@/lib/identity";

import { safeId } from "@/lib/projectFinance";

import {
  readJson,
  Blocked
} from "@/lib/uploadShield";

import type {
  DocumentSnapshot
} from "firebase-admin/firestore";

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

function summary(d: DocumentSnapshot) {
  const last = d.get("last");

  const closed = [
    "resolved",
    "false-positive"
  ].includes(d.get("status"));

  const status =
    closed && last > d.get("reviewedThrough")
      ? "open"
      : d.get("status");

  return {
    id: d.id,
    actor: d.get("actor"),
    feed: d.get("feed"),
    last,
    status,
    peak: d.get("peak"),
    level: d.get("level")
  };
}

async function handle(req: Request) {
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

    const cases = db.collection(
      "shieldIncidents"
    );

    const q = new URL(req.url).searchParams;

    const post = req.method === "POST";

    const body = post
      ? await readJson(req, 8000)
      : null;

    const id = post
      ? body.id
      : q.get("id");

    // Return a paginated incident list.

    if (!post && id === null) {
      const after = q.get("after");

      const query = cases.orderBy(
        "last",
        "desc"
      );

      if (after && !safeId(after)) {
        return send({}, 400);
      }

      const cursor = after
        ? await cases.doc(after).get()
        : null;

      if (cursor && !cursor.exists) {
        return send({}, 409);
      }

      const page = await (
        cursor
          ? query.startAfter(cursor)
          : query
      )
        .limit(31)
        .get();

      return send({
        rows: page.docs
          .slice(0, 30)
          .map(summary),

        next:
          page.size > 30
            ? page.docs[29].id
            : null
      });
    }

    if (!safeId(id)) {
      return send({}, 400);
    }

    const ref = cases.doc(id);

    const history = ref.collection(
      "decisions"
    );

    const event = history.doc();

    const note =
      typeof body?.note === "string"
        ? body.note.trim()
        : "";

    if (
      post &&
      (!note || note.length > 500)
    ) {
      return send({}, 400);
    }

    const result = await db.runTransaction(
      async tx => {
        const d = await tx.get(ref);

        if (!d.exists) {
          return null;
        }

        const row = summary(d);

        const actor = row.actor;

        // Only eligible customer activity
        // can create an account restriction.

        const eligible =
          ["assistant", "policy"].includes(
            row.feed
          ) &&
          safeId(actor) &&
          actor !== uid;

        const hold = eligible
          ? db.collection(
              "shieldRestrictions"
            ).doc(actor)
          : null;

        const saved = hold
          ? await tx.get(hold)
          : null;

        const now = Date.now();

        const until =
          saved?.get("until") ?? 0;

        const active = until > now;

        const own =
          active &&
          saved?.get("incident") === id;

        const stamp = (
          snapshot: DocumentSnapshot | null
        ) =>
          snapshot?.updateTime
            ? snapshot.updateTime.seconds +
              "." +
              snapshot.updateTime.nanoseconds
            : "-";

        const version =
          stamp(d) + "/" + stamp(saved);

        const closed = [
          "resolved",
          "false-positive"
        ].includes(row.status);

        const actions = ["note"];

        if (row.status === "open") {
          actions.push("acknowledge");
        }

        if (own) {
          actions.push("release");
        }

        if (!closed && !own) {
          actions.push(
            "resolve",
            "false-positive"
          );
        }

        if (closed) {
          actions.push("reopen");
        }

        if (
          eligible &&
          !active &&
          !closed
        ) {
          const [
            account,
            profile
          ] = await tx.getAll(
            db.collection("users").doc(actor),

            db.collection("customers").doc(actor)
          );

          if (
            account.get("role") ===
              "customer" &&
            profile.exists
          ) {
            actions.push("restrict");
          }
        }

        // Return incident details,
        // permitted actions and history.

        if (!post) {
          const events = await tx.get(
            history
              .orderBy("at", "desc")
              .limit(30)
          );

          return {
            ...row,

            version,

            actions,

            until: active ? until : 0,

            related:
              active && !own
                ? saved?.get("incident")
                : null,

            events: events.docs.map(
              e => ({
                id: e.id,
                ...e.data()
              })
            )
          };
        }

        const action = body.action;

        // Reject stale or unauthorised
        // administrative decisions.

        if (
          body.version !== version ||
          !actions.includes(action)
        ) {
          return null;
        }

        let status = row.status;

        if (
          action === "acknowledge" ||
          action === "restrict"
        ) {
          status = "acknowledged";
        }

        if (action === "resolve") {
          status = "resolved";
        }

        if (action === "false-positive") {
          status = "false-positive";
        }

        if (action === "reopen") {
          status = "open";
        }

        let expires = 0;

        if (
          action === "restrict" &&
          hold
        ) {
          if (
            ![15, 60, 1440].includes(
              body.minutes
            )
          ) {
            return null;
          }

          expires =
            now + body.minutes * 60000;

          tx.set(hold, {
            actor,

            incident: id,

            by: uid,

            at: now,

            until: expires
          });
        }

        if (
          action === "release" &&
          hold
        ) {
          tx.delete(hold);
        }

        // Update the incident and create
        // its decision history atomically.

        tx.update(ref, {
          status,

          reviewedThrough: row.last,

          updated: now,

          decision: event.id
        });

        tx.create(event, {
          action,

          actor,

          by: uid,

          note,

          at: now,

          expires,

          before: row.status,

          after: status,

          last: row.last
        });

        return {
          ok: true
        };
      }
    );

    return result
      ? send(result)
      : send({}, 409);
  } catch (error) {
    return send(
      {},

      error instanceof Blocked
        ? error.status
        : 503
    );
  }
}

export {
  handle as GET,
  handle as POST
};
