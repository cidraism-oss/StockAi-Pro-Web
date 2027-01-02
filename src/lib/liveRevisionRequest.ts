import "server-only";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  productionAccess,
  verifiedRelease,
  AccessDenied
} from "./productionAccess";

import {
  digest
} from "./knowledgePrivacy";

import {
  Blocked
} from "./uploadShield";

import {
  liveQuote,
  transition
} from "./liveRevisionQuote";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   LIVE REVISION REQUEST MANAGEMENT
   ========================================== */

export function liveRequest(
  db: Firestore,

  uid: string,

  project: string,

  b: Record<string, unknown>
) {
  return db.runTransaction(
    async tx => {
      /* ====================================
         VERIFY WEBSITE OWNERSHIP
         ==================================== */

      const {
        root
      } = await productionAccess(
        db,

        tx,

        uid,

        uid,

        project,

        "settings",

        ""
      );

      const env = await tx.get(root);

      const plan =
        await verifiedRelease(
          db,

          tx,

          env,

          uid,

          project
        );

      if (!plan) {
        throw new AccessDenied();
      }

      const review =
        plan.get("reviewId");

      const job =
        plan.get("job");

      /* ====================================
         CREATE UNIQUE REQUEST LOCATION
         ==================================== */

      const ref = db.doc(
        "liveRevisionRequests/" +

        digest([
          uid,
          project,
          review
        ])
      );

      const [
        a,
        row
      ] = await tx.getAll(
        db.doc(
          "coreAgreements/" + job
        ),

        ref
      );

      const count =
        a.get("terms.pages");

      if (
        !Number.isSafeInteger(count) ||

        count < 1 ||

        count > 100
      ) {
        throw new AccessDenied();
      }

      const old =
        row.data();

      /* ====================================
         CONFIRM EXISTING REQUEST OWNERSHIP
         ==================================== */

      if (
        old &&

        (
          old.owner !== uid ||

          old.project !== project ||

          old.review !== review ||

          old.job !== job
        )
      ) {
        throw new AccessDenied();
      }

      const state =
        old?.state ?? "empty";

      /* ====================================
         RETRIEVE REQUEST STATUS
         ==================================== */

      if (b.action === "status") {
        return {
          state,

          count,

          quote:
            old?.quote ?? null,

          key:
            old?.key ?? null
        };
      }

      /* ====================================
         CANCEL UNPAID REQUEST
         ==================================== */

      if (b.action === "cancel") {
        if (
          b.confirmed !== true ||

          !old ||

          typeof b.key !== "string"
        ) {
          throw new Blocked(
            "Confirm cancellation."
          );
        }

        try {
          transition(
            state,

            "cancel",

            old.key === b.key
          );
        } catch {
          throw new Blocked(
            "Refresh the request.",

            409
          );
        }

        if (state === "requested") {
          tx.update(
            ref,

            {
              state: "cancelled",

              cancelledAt:
                Date.now()
            }
          );
        }

        return {
          state: "cancelled"
        };
      }

      /* ====================================
         PROTECT LOCKED REQUESTS
         ==================================== */

      if (
        ![
          "empty",
          "cancelled",
          "requested"
        ].includes(state)
      ) {
        throw new Blocked(
          "Request locked.",

          409
        );
      }

      /* ====================================
         GENERATE CUSTOMER QUOTATION
         ==================================== */

      let quote;

      try {
        quote = liveQuote(
          count,

          b.pages,

          b.note
        );
      } catch {
        throw new Blocked(
          "Check page numbers and change description."
        );
      }

      const version =
        state === "cancelled"

          ? (old?.version ?? 0) + 1

          : old?.version ?? 1;

      /* ====================================
         BIND QUOTE TO APPROVED SOURCE
         ==================================== */

      const key = digest([
        uid,

        project,

        review,

        job,

        plan.get("sourceDigest"),

        version,

        quote
      ]);

      if (
        state === "requested" &&

        key !== old?.key
      ) {
        throw new Blocked(
          "Cancel the current request first.",

          409
        );
      }

      /* ====================================
         RETURN ESTIMATE WITHOUT CHARGING
         ==================================== */

      if (b.action === "quote") {
        return {
          state: "quoted",

          quote,

          key
        };
      }

      /* ====================================
         REQUIRE EXPLICIT CUSTOMER APPROVAL
         ==================================== */

      if (
        b.action !== "submit" ||

        b.confirmed !== true
      ) {
        throw new Blocked(
          "Confirm your request."
        );
      }

      try {
        transition(
          state === "cancelled"
            ? "empty"
            : state,

          "submit",

          b.key === key
        );
      } catch {
        throw new Blocked(
          "Refresh the quote.",

          409
        );
      }

      /* ====================================
         SAVE REVISION REQUEST
         ==================================== */

      if (state !== "requested") {
        const record = {
          owner: uid,

          project,

          review,

          job,

          quote,

          key,

          version,

          state:
            "requested",

          createdAt:
            Date.now(),

          paymentStatus:
            "unpaid",

          executionAuthorised:
            false
        };

        /* PRESERVE PREVIOUS REQUEST HISTORY */

        if (old) {
          tx.create(
            ref
              .collection("history")
              .doc(old.key),

            old
          );
        }

        tx.set(
          ref,

          record
        );
      }

      return {
        state:
          "requested",

        quote,

        key
      };
    }
  );
}
