import {
  randomUUID
} from "node:crypto";

import {
  FieldPath,

  FieldValue,

  Timestamp
} from "firebase-admin/firestore";

import {
  identity
} from "@/lib/identity";

import {
  safeId
} from "@/lib/projectFinance";

import {
  AccessDenied,

  productionAccess
} from "@/lib/productionAccess";

import {
  Blocked,

  readJson,

  fingerprint
} from "@/lib/uploadShield";

import {
  collectionName,

  featureFor,

  validateRecord,

  type Collection
} from "@/lib/businessRecords";

/* ==========================================
   STOCKAI CORE
   LIVE BUSINESS DATA OPERATIONS
   ========================================== */

function reply(
  data: object,

  status = 200
) {
  return Response.json(
    data,

    {
      status,

      headers: {
        "Cache-Control":
          "private, no-store"
      }
    }
  );
}

/* ==========================================
   PREPARE CUSTOMER-FACING BUSINESS RECORD
   ========================================== */

function display(
  name: Collection,

  doc: FirebaseFirestore.DocumentSnapshot
) {
  const data:
    Record<string, unknown> = {};

  for (
    const [
      key,

      value
    ] of Object.entries(
      doc.data() ?? {}
    )
  ) {
    /* EXCLUDE INTERNAL CONTROL FIELDS */

    if (
      [
        "createdAt",

        "updatedAt",

        "version"
      ].includes(key)
    ) {
      continue;
    }

    data[key] =
      value instanceof Timestamp

        ? value.toMillis()

        : value;
  }

  return {
    id:
      doc.id,

    version:
      doc.get("version"),

    values:
      validateRecord(
        name,

        data
      )
  };
}

/* ==========================================
   AUTHENTICATED BUSINESS OPERATIONS
   ========================================== */

export async function POST(
  req: Request
) {
  try {
    const user =
      await identity(req);

    /* VERIFY CUSTOMER IDENTITY */

    if (
      user?.role !== "customer"
    ) {
      throw new AccessDenied();
    }

    const {
      db,

      uid
    } = user;

    const body =
      await readJson(
        req,

        16384
      );

    const {
      owner,

      project,

      action,

      id,

      version,

      after,

      ticket
    } = body;

    /* IDENTIFY APPROVED COLLECTION */

    const name = collectionName(
      body.collection
    );

    const feature = featureFor(
      name
    );

    /* ======================================
       VALIDATE REQUESTED OPERATION
       ====================================== */

    if (
      !safeId(owner) ||

      !safeId(project) ||

      ![
        "list",

        "get",

        "prepare",

        "confirm"
      ].includes(action)
    ) {
      throw new Blocked(
        "Invalid request."
      );
    }

    const reading =
      action === "get" ||

      action === "list";

    /* CREATE OR VERIFY CONFIRMATION TICKET */

    const key =
      action === "confirm"

        ? ticket

        : randomUUID();

    if (
      typeof key !== "string" ||

      !/^[a-f0-9-]{36}$/.test(
        key
      )
    ) {
      throw new Blocked(
        "Invalid confirmation."
      );
    }

    const newId =
      randomUUID();

    /* ======================================
       TRANSACTIONAL BUSINESS OPERATION
       ====================================== */

    const result =
      await db.runTransaction(
        async tx => {
          /* VERIFY CUSTOMER AND STAFF ACCESS */

          const {
            root
          } = await productionAccess(
            db,

            tx,

            uid,

            owner,

            project,

            reading
              ? "read"
              : "write",

            feature
          );

          const records =
            root.collection(name);

          /* ==================================
             RETRIEVE BUSINESS RECORD LIST
             ================================== */

          if (
            action === "list"
          ) {
            if (
              after != null &&

              !safeId(after)
            ) {
              throw new Blocked(
                "Invalid cursor."
              );
            }

            let query =
              records.orderBy(
                FieldPath.documentId()
              );

            if (after) {
              query = query.startAfter(
                after
              );
            }

            const page =
              await tx.get(
                query.limit(26)
              );

            return {
              rows:
                page.docs

                  .slice(0, 25)

                  .map(
                    doc =>
                      display(
                        name,

                        doc
                      )
                  ),

              next:
                page.size > 25

                  ? page.docs[24].id

                  : null
            };
          }

          /* ==================================
             RETRIEVE INDIVIDUAL RECORD
             ================================== */

          if (
            action === "get"
          ) {
            if (
              !safeId(id)
            ) {
              throw new Blocked(
                "Invalid record ID."
              );
            }

            const row =
              await tx.get(
                records.doc(id)
              );

            if (!row.exists) {
              throw new Blocked(
                "Record unavailable.",

                404
              );
            }

            return display(
              name,

              row
            );
          }

          /* ==================================
             VERIFY BOTH READ AND WRITE ACCESS
             ================================== */

          await productionAccess(
            db,

            tx,

            uid,

            owner,

            project,

            "read",

            feature
          );

          const release = (
            await tx.get(root)
          ).get(
            "activeReviewId"
          );

          const ref = root

            .collection(
              "_recordRequests"
            )

            .doc(key);

          /* ==================================
             PREPARE BUSINESS DATA CHANGE
             ================================== */

          if (
            action === "prepare"
          ) {
            const creating =
              id === undefined;

            /* VERIFY EXISTING RECORD VERSION */

            if (
              !creating &&

              (
                !safeId(id) ||

                !Number.isSafeInteger(
                  version
                ) ||

                version < 1 ||

                version >=
                  Number.MAX_SAFE_INTEGER
              )
            ) {
              throw new Blocked(
                "Record ID and version required."
              );
            }

            /* VALIDATE PROPOSED BUSINESS DATA */

            const values =
              validateRecord(
                name,

                body.values
              );

            const target =
              creating

                ? newId

                : id;

            const row =
              await tx.get(
                records.doc(target)
              );

            /* PREVENT STALE MODIFICATIONS */

            if (
              creating

                ? row.exists

                : (
                    !row.exists ||

                    row.get("version") !==
                      version
                  )
            ) {
              throw new Blocked(
                "Record changed. Refresh and retry.",

                409
              );
            }

            /* FIVE-MINUTE CONFIRMATION WINDOW */

            const expires =
              Date.now() + 300000;

            const draft = {
              uid,

              owner,

              project,

              release,

              name,

              target,

              values,

              version:
                creating
                  ? 0
                  : version,

              expires
            };

            /* STORE PROPOSED CHANGE ONLY */

            tx.create(
              ref,

              {
                ...draft,

                state:
                  "pending",

                deleteAt:
                  new Date(
                    expires + 86400000
                  )
              }
            );

            /* RETURN CHANGE FOR REVIEW */

            return {
              state:
                "confirmation_required",

              ticket:
                key,

              expires,

              id:
                target,

              operation:
                creating
                  ? "create"
                  : "update",

              before:
                creating

                  ? null

                  : display(
                      name,

                      row
                    ).values,

              values
            };
          }

          /* ==================================
             REQUIRE EXPLICIT CONFIRMATION
             ================================== */

          if (
            body.confirm !== true
          ) {
            throw new Blocked(
              "Explicit confirmation required."
            );
          }

          const request = (
            await tx.get(ref)
          ).data();

          /* ==================================
             VERIFY CONFIRMATION OWNERSHIP
             ================================== */

          if (
            !request ||

            request.uid !== uid ||

            request.owner !== owner ||

            request.project !== project ||

            request.release !== release ||

            request.name !== name ||

            !safeId(request.target)
          ) {
            throw new AccessDenied();
          }

          /* PREVENT DUPLICATE PROCESSING */

          if (
            request.state === "committed"
          ) {
            return {
              state:
                "committed",

              id:
                request.target,

              version:
                request.version + 1
            };
          }

          /* VERIFY CONFIRMATION EXPIRY */

          if (
            request.state !== "pending" ||

            !Number.isSafeInteger(
              request.expires
            ) ||

            request.expires <= Date.now()
          ) {
            throw new Blocked(
              "Confirmation expired.",

              409
            );
          }

          /* ==================================
             REVALIDATE PROPOSED RECORD
             ================================== */

          const values =
            validateRecord(
              name,

              request.values
            );

          const target =
            records.doc(
              request.target
            );

          const row =
            await tx.get(target);

          const creating =
            request.version === 0;

          /* RECHECK RECORD VERSION */

          if (
            creating

              ? row.exists

              : (
                  !row.exists ||

                  row.get("version") !==
                    request.version
                )
          ) {
            throw new Blocked(
              "Record changed. Prepare again.",

              409
            );
          }

          const stored:
            Record<string, unknown> = {
              ...values
            };

          /* ==================================
             PREVENT DOUBLE BOOKINGS
             ================================== */

          if (
            name === "reservations"
          ) {
            const {
              resource,

              startsAt,

              endsAt
            } = values;

            if (
              !resource ||

              startsAt == null ||

              endsAt == null
            ) {
              throw new AccessDenied();
            }

            const start =
              Timestamp.fromMillis(
                startsAt
              );

            const end =
              Timestamp.fromMillis(
                endsAt
              );

            /* RESERVE RESOURCE CHECK */

            const guard = root

              .collection(
                "_bookingLocks"
              )

              .doc(
                fingerprint(resource)
              );

            await tx.get(guard);

            /* CHECK EXISTING RESERVATIONS */

            const overlap =
              await tx.get(
                records

                  .where(
                    "resource",

                    "==",

                    resource
                  )

                  .where(
                    "startsAt",

                    "<",

                    end
                  )

                  .where(
                    "endsAt",

                    ">",

                    start
                  )

                  .limit(2)
              );

            if (
              overlap.docs.some(
                doc =>
                  doc.id !== target.id
              )
            ) {
              throw new Blocked(
                "Resource already booked.",

                409
              );
            }

            stored.startsAt = start;

            stored.endsAt = end;

            tx.set(
              guard,

              {
                updatedAt:
                  FieldValue.serverTimestamp()
              }
            );

          } else {
            /* ================================
               PREVENT DUPLICATE BUSINESS IDS
               ================================ */

            const field =
              name === "catalogue"

                ? "sku"

                : "registration";

            const unique =
              values[field];

            const guard = root

              .collection(
                "_uniqueRecords"
              )

              .doc(
                fingerprint(
                  name + ":" + unique
                )
              );

            await tx.get(guard);

            const duplicates =
              await tx.get(
                records

                  .where(
                    field,

                    "==",

                    unique
                  )

                  .limit(2)
              );

            if (
              duplicates.docs.some(
                doc =>
                  doc.id !== target.id
              )
            ) {
              throw new Blocked(
                "SKU or registration already exists.",

                409
              );
            }

            tx.set(
              guard,

              {
                updatedAt:
                  FieldValue.serverTimestamp()
              }
            );
          }

          /* ==================================
             COMMIT APPROVED BUSINESS RECORD
             ================================== */

          const now =
            FieldValue.serverTimestamp();

          const next =
            request.version + 1;

          const saved = {
            ...stored,

            version:
              next,

            createdAt:
              creating

                ? now

                : row.get(
                    "createdAt"
                  ),

            updatedAt:
              now
          };

          if (creating) {
            tx.create(
              target,

              saved
            );

          } else {
            tx.set(
              target,

              saved
            );
          }

          /* ==================================
             CREATE BUSINESS AUDIT HISTORY
             ================================== */

          tx.create(
            root

              .collection(
                "auditEvents"
              )

              .doc(key),

            {
              actor:
                uid,

              action:
                creating

                  ? "record_created"

                  : "record_updated",

              target:
                name + "/" + target.id,

              createdAt:
                now
            }
          );

          /* COMPLETE CONFIRMATION REQUEST */

          tx.update(
            ref,

            {
              state:
                "committed",

              values:
                FieldValue.delete(),

              committedAt:
                now
            }
          );

          return {
            state:
              "committed",

            id:
              target.id,

            version:
              next
          };
        }
      );

    return reply(result);

  } catch (error) {
    if (error instanceof Blocked) {
      return reply(
        {
          message:
            error.message
        },

        error.status
      );
    }

    if (error instanceof AccessDenied) {
      return reply(
        {
          message:
            "Access denied."
        },

        403
      );
    }

    return reply(
      {
        message:
          "Record service unavailable."
      },

      503
    );
  }
}
