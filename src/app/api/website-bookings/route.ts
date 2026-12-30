import {
  FieldValue,
  Timestamp
} from "firebase-admin/firestore";

import { database } from "@/lib/store";

import { identity } from "@/lib/identity";

import { safeId } from "@/lib/projectFinance";

import {
  validateRecord
} from "@/lib/businessRecords";

import {
  AccessDenied,
  productionAccess
} from "@/lib/productionAccess";

import {
  Blocked,
  fingerprint,
  readJson
} from "@/lib/uploadShield";

/* ==========================================
   STOCKAI-PRO
   CUSTOMER WEBSITE BOOKING SERVICE
   ========================================== */

const hex = (
  value: unknown
): value is string =>
  typeof value === "string" &&
  /^[a-f0-9]{64}$/.test(value);

function reply(
  body: object,
  status = 200
) {
  return Response.json(body, {
    status,

    headers: {
      "Cache-Control": "private, no-store"
    }
  });
}

export async function POST(req: Request) {
  try {
    const b = await readJson(req, 4096);

    const action = b.action;

    const manage = [
      "list",
      "publish",
      "withdraw"
    ].includes(action);

    if (
      !manage &&
      !["available", "reserve"].includes(action)
    ) {
      throw new Blocked("Invalid request.");
    }

    const user = manage
      ? await identity(req)
      : null;

    if (
      manage &&
      (
        user?.role !== "customer" ||
        !safeId(b.project)
      )
    ) {
      throw new AccessDenied();
    }

    const db = database();

    const result = await db.runTransaction(
      async tx => {

        /* IDENTIFY AUTHORISED RELEASE */

        const id = manage
          ? (
              await tx.get(
                db.doc(
                  "appBuilderPurchases/" +
                  b.project
                )
              )
            ).get("reviewId")
          : b.release;

        if (!hex(id)) {
          throw new AccessDenied();
        }

        const plan = await tx.get(
          db.doc(
            "coreWebsiteConversionPlans/" + id
          )
        );

        const owner = plan.get("owner");

        const project = plan.get("project");

        if (
          !safeId(owner) ||

          !safeId(project) ||

          (
            manage &&
            (
              owner !== user?.uid ||
              project !== b.project
            )
          )
        ) {
          throw new AccessDenied();
        }

        /* VERIFY LIVE WEBSITE ACCESS */

        const {
          root
        } = await productionAccess(
          db,
          tx,
          owner,
          owner,
          project,

          ["list", "available"].includes(action)
            ? "read"
            : "write",

          "booking"
        );

        if (
          (await tx.get(root))
            .get("activeReviewId") !== id
        ) {
          throw new AccessDenied();
        }

        const slots = root
          .collection("_releases")
          .doc(id)
          .collection("bookingSlots");

        const records = root.collection(
          "reservations"
        );

        const now = Date.now();

        const stamp =
          FieldValue.serverTimestamp();

        /* ==================================
           CUSTOMER AND PUBLIC BOOKING LISTS
           ================================== */

        if (
          action === "list" ||
          action === "available"
        ) {
          const field = manage
            ? "startsAt"
            : "openAt";

          let query = slots
            .where(field, ">", now)
            .orderBy(field);

          if (b.after) {
            if (!hex(b.after)) {
              throw new Blocked(
                "Invalid page."
              );
            }

            const cursor = await tx.get(
              slots.doc(b.after)
            );

            if (
              !cursor.exists ||
              cursor.get(field) == null
            ) {
              throw new Blocked(
                "Refresh the schedule.",
                409
              );
            }

            query = query.startAfter(cursor);
          }

          const page = await tx.get(
            query.limit(31)
          );

          const items = page.docs
            .slice(0, 30)
            .map(row => {
              const {
                resource,
                startsAt,
                endsAt,
                name,
                contact,
                state
              } = row.data();

              return {
                id: row.id,

                resource,

                startsAt,

                endsAt,

                ...(
                  manage
                    ? {
                        state,

                        name: name || "",

                        contact: contact || ""
                      }
                    : {}
                )
              };
            });

          return {
            items,

            next: page.size > 30
              ? page.docs[29].id
              : ""
          };
        }

        /* ==================================
           IDENTIFY APPOINTMENT
           ================================== */

        const publishing =
          action === "publish";

        const slotId = publishing
          ? fingerprint(
              JSON.stringify([
                id,
                b.resource,
                b.startsAt,
                b.endsAt,
                b.ticket
              ])
            )
          : b.slot;

        if (!hex(slotId)) {
          throw new Blocked(
            "Choose a time."
          );
        }

        const ref = slots.doc(slotId);

        const row = await tx.get(ref);

        const audit = root
          .collection("auditEvents")
          .doc();

        /* WITHDRAW AN AVAILABLE APPOINTMENT */

        if (action === "withdraw") {
          if (row.get("state") !== "open") {
            throw new Blocked(
              "This time is no longer open.",
              409
            );
          }

          tx.delete(ref);

          tx.create(audit, {
            actor: owner,

            action: "slot_withdrawn",

            target: slotId,

            createdAt: stamp
          });

          return { ok: true };
        }

        /* DUPLICATE SUBMISSION PROTECTION */

        if (
          typeof b.ticket !== "string" ||
          !/^[a-f0-9-]{36}$/.test(b.ticket)
        ) {
          throw new Blocked(
            "Invalid submission."
          );
        }

        const ticket = fingerprint(
          JSON.stringify([
            id,
            slotId,
            b.ticket,
            b.name,
            b.contact
          ])
        );

        if (publishing && row.exists) {
          return { ok: true };
        }

        if (
          !publishing &&
          row.get("state") === "reserved" &&
          row.get("ticket") === ticket
        ) {
          return {
            reference: slotId.slice(0, 12)
          };
        }

        if (
          !publishing &&
          row.get("state") !== "open"
        ) {
          throw new Blocked(
            "Time unavailable.",
            409
          );
        }

        /* ==================================
           VERIFY APPOINTMENT REQUIREMENTS
           ================================== */

        const source = publishing
          ? b
          : row.data()!;

        const {
          resource,
          startsAt,
          endsAt
        } = validateRecord(
          "reservations",
          {
            resource: source.resource,

            startsAt: source.startsAt,

            endsAt: source.endsAt
          }
        );

        if (
          typeof resource !== "string" ||

          typeof startsAt !== "number" ||

          typeof endsAt !== "number" ||

          startsAt <= now
        ) {
          throw new Blocked(
            "Choose a future time."
          );
        }

        const start =
          Timestamp.fromMillis(startsAt);

        const end =
          Timestamp.fromMillis(endsAt);

        /* SHARED RESOURCE RESERVATION LOCK */

        const lock = root
          .collection("_bookingLocks")
          .doc(fingerprint(resource));

        await tx.get(lock);

        /* CHECK EXISTING STAFF AND PUBLIC BOOKINGS */

        const overlap = await tx.get(
          records
            .where("resource", "==", resource)
            .where("startsAt", "<", end)
            .where("endsAt", ">", start)
            .limit(1)
        );

        if (!overlap.empty) {
          throw new Blocked(
            "This resource is already booked.",
            409
          );
        }

        /* ==================================
           PUBLISH APPOINTMENT AVAILABILITY
           ================================== */

        if (publishing) {
          const clash = await tx.get(
            slots
              .where("resource", "==", resource)
              .where("openAt", "<", endsAt)
              .where("endsAt", ">", startsAt)
              .limit(1)
          );

          if (!clash.empty) {
            throw new Blocked(
              "An available slot overlaps this time.",
              409
            );
          }

          tx.create(ref, {
            resource,

            startsAt,

            endsAt,

            openAt: startsAt,

            state: "open"
          });

        } else {

          /* ================================
             VERIFY VISITOR INFORMATION
             ================================ */

          if (
            b.consent !== true ||

            typeof b.name !== "string" ||

            !b.name.trim() ||

            b.name.length > 100 ||

            typeof b.contact !== "string" ||

            b.contact.length > 160 ||

            /[\x00-\x1f\x7f]/.test(
              b.name + b.contact
            ) ||

            !(
              /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
                b.contact.trim()
              ) ||

              /^\+?\d{7,15}$/.test(
                b.contact.replace(/[ ()-]/g, "")
              )
            )
          ) {
            throw new Blocked(
              "Check your name, contact details and consent."
            );
          }

          /* CREATE CONFIRMED RESERVATION */

          tx.create(
            records.doc(slotId),

            {
              resource,

              startsAt: start,

              endsAt: end,

              version: 1,

              createdAt: stamp,

              updatedAt: stamp
            }
          );

          /* REMOVE FROM PUBLIC AVAILABILITY */

          tx.update(ref, {
            state: "reserved",

            openAt: FieldValue.delete(),

            ticket,

            name: b.name.trim(),

            contact: b.contact.trim(),

            consentAt: stamp
          });
        }

        /* UPDATE RESOURCE LOCK */

        tx.set(lock, {
          updatedAt: stamp
        });

        /* RECORD BOOKING ACTIVITY */

        tx.create(audit, {
          actor: publishing
            ? owner
            : "visitor",

          action: publishing
            ? "slot_published"
            : "public_reservation",

          target: slotId,

          createdAt: stamp
        });

        return {
          reference: slotId.slice(0, 12)
        };
      }
    );

    return reply(result);

  } catch (error) {
    if (error instanceof AccessDenied) {
      return reply(
        {
          error:
            "Bookings unavailable for this website."
        },

        403
      );
    }

    if (error instanceof Blocked) {
      return reply(
        {
          error: error.message
        },

        error.status
      );
    }

    return reply(
      {
        error:
          "Unable to confirm. Retry with the same details."
      },

      503
    );
  }
}
