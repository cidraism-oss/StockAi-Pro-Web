import "server-only";

import {
  createHash
} from "node:crypto";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  policy,

  type Area
} from "./securityPolicy";

import {
  recordLimit
} from "./securityEvents";

/* ==========================================
   STOCKAI-PRO REQUEST PROTECTION ENGINE
   ========================================== */

export async function rateLimit(
  db: Firestore,

  uid: string,

  area: Area
) {
  if (!uid) {
    throw Error(
      "Missing account"
    );
  }

  /* ========================================
     CREATE CUSTOMER-SPECIFIC COUNTER ID
     ======================================== */

  const id = createHash("sha256")
    .update(
      JSON.stringify([
        "rate-v1",

        uid,

        area
      ])
    )
    .digest("hex");

  const ref = db.doc(
    "shieldRequestWindows/" + id
  );

  /* ========================================
     ATOMIC REQUEST COUNTER
     ======================================== */

  return db.runTransaction(
    async tx => {
      const [
        config,
        row
      ] = await tx.getAll(
        db.doc(
          "settings/websiteSecurity"
        ),

        ref
      );

      const p = policy(
        config.data()
      );

      const limit =
        p.limits[area];

      const now = Date.now();

      const old = row.data();

      /* ====================================
         VALIDATE EXISTING COUNTER
         ==================================== */

      if (
        old &&

        (
          !Number.isSafeInteger(
            old.until
          ) ||

          old.until > now + 60000 ||

          !Number.isSafeInteger(
            old.count
          ) ||

          old.count < 1 ||

          old.count > 600
        )
      ) {
        throw Error(
          "Invalid request counter"
        );
      }

      /* ====================================
         DETERMINE ACTIVE REQUEST WINDOW
         ==================================== */

      const active =
        old &&
        old.until > now;

      const until =
        active

          ? old.until

          : now + 60000;

      const count =
        active

          ? old.count

          : 0;

      const exceeded =
        count >= limit;

      /* ====================================
         RECORD ACCEPTED REQUEST
         ==================================== */

      if (!exceeded) {
        tx.set(
          ref,

          {
            until,

            count:
              count + 1,

            reported:
              active

                ? (
                    old.reported ?? null
                  )

                : null,

            /*
               Eligible for automatic cleanup
               after the request window expires.
            */

            deleteAt:
              new Date(
                until + 86400000
              )
          }
        );
      }

      /* ====================================
         RECORD EXCESSIVE ACTIVITY
         ==================================== */

      else if (
        old?.reported !== p.mode
      ) {
        /*
           Record the threshold crossing once
           per operating mode and window.
        */

        recordLimit(
          db,

          tx,

          uid,

          area,

          p,

          now
        );

        tx.update(
          ref,

          {
            reported:
              p.mode
          }
        );
      }

      /* ====================================
         RETURN REQUEST ACCESS DECISION
         ==================================== */

      return {
        allowed:
          !exceeded ||

          p.mode === "monitor",

        exceeded,

        retryAfter:
          exceeded

            ? Math.ceil(
                (until - now) / 1000
              )

            : 0
      };
    }
  );
}
