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

/* ==========================================
   STOCKAI CORE
   CUSTOMER WEBSITE PREVIEW ACCESS
   ========================================== */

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

/* ==========================================
   CUSTOMER PREVIEW REQUEST
   ========================================== */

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

    /* CREATE SINGLE-USE PREVIEW TICKET */

    const ticket =
      randomBytes(32)
        .toString("hex");

    const id = hash(ticket)
      .slice(0, 40);

    /* ======================================
       VERIFY CUSTOMER AND WEBSITE VERSION
       ====================================== */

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

          /* ==================================
             REOPEN EXPIRED WEBSITE PREVIEW
             ================================== */

          if (
            action === "open" &&

            p.status === "expired"
          ) {
            const revisionId =
              p.row.get("revisionId");

            const revised =
              typeof revisionId ===
                "string" &&

              /^[a-f0-9]{64}$/.test(
                revisionId
              );

            const state = revised
              ? "verified"
              : "queued";

            tx.update(
              p.row.ref,

              {
                status: state,

                attempts: 0,

                hostAttempts: 0,

                created: now,

                updated: now,

                ...(revised
                  ? {
                      verifiedAt: now
                    }
                  : {}),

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

          /* ==================================
             RETURN CURRENT HOSTING STATUS
             ================================== */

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

          /* ==================================
             CREATE SECURE PREVIEW ADDRESS
             ================================== */

          const url =
            "https://" +

            id +

            "." +

            previewDomain() +

            "/_open";

          /* PREVENT RAPID TICKET GENERATION */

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

          /* ==================================
             REGISTER CUSTOMER SESSION
             ================================== */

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
