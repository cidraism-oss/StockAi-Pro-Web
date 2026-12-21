import {
  randomBytes
} from "node:crypto";

import {
  identity
} from "@/lib/identity";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

import {
  access,
  hash,
  previewDomain
} from "@/lib/previewAccess.mjs";

const reply = (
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

export async function POST(
  req: Request
) {
  try {
    const user =
      await identity(req);

    if (
      user?.role !== "customer"
    ) {
      return reply({}, 403);
    }

    const {
      job,
      action
    } = await readJson(
      req,
      4096
    );

    if (
      typeof job !== "string" ||

      ![
        "status",
        "open"
      ].includes(action)
    ) {
      return reply({}, 400);
    }

    const {
      db,
      uid
    } = user;

    const ticket =
      randomBytes(32)
        .toString("hex");

    const id = hash(ticket)
      .slice(0, 40);

    const result =
      await db.runTransaction(
        async tx => {
          const p = await access(
            db,
            tx,
            job,
            uid
          );

          if (!p) {
            return null;
          }

          const now = Date.now();

          if (
            action === "open" &&

            p.status === "expired"
          ) {
            tx.update(
              p.row.ref,

              {
                status: "queued",

                attempts: 0,

                hostAttempts: 0,

                created: now,

                updated: now,

                lease: null,

                leaseUntil: null,

                expires: null,

                reason: null
              }
            );

            return {
              state: "queued"
            };
          }

          if (!p.ready) {
            return {
              state:
                p.status === "hosting"
                  ? "waiting"
                  : p.status
            };
          }

          if (action === "status") {
            return {
              state: "ready",

              expires: p.expires
            };
          }

          const url =
            "https://" +
            id +
            "." +
            previewDomain() +
            "/_open";

          if (
            p.row.get(
              "lastTicketAt"
            ) > now - 5000
          ) {
            return {
              state: "retry"
            };
          }

          tx.update(
            p.row.ref,

            {
              lastTicketAt: now
            }
          );

          tx.create(
            db.doc(
              "corePreviewSessions/" +
                id
            ),

            {
              job,

              owner: uid,

              mode: p.mode,

              receipt: p.receipt,

              lease: p.lease,

              ticketHash:
                hash(ticket),

              deadline: Math.min(
                now + 60000,

                p.expires
              ),

              expires: p.expires,

              deleteAt:
                new Date(p.expires)
            }
          );

          return {
            state: "ready",

            url,

            ticket,

            expires: p.expires
          };
        }
      );

    return result
      ? reply(result)
      : reply({}, 404);
  } catch (e) {
    return reply(
      {},

      e instanceof Blocked
        ? e.status
        : 503
    );
  }
}
