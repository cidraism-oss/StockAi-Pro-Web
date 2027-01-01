import "server-only";

import type {
  Firestore,
  Transaction
} from "firebase-admin/firestore";

import {
  isService,
  services,
  type Service,
  type State
} from "./infrastructure";

const reasons = [
  "commissioning",
  "maintenance",
  "capacity",
  "cost",
  "incident",
  "rollback"
] as const;

export type Reason =
  typeof reasons[number];

export function isReason(
  v: unknown
): v is Reason {
  return reasons.some(
    r => r === v
  );
}

const collection =
  "websiteInfrastructureAudit";

export function audit(
  db: Firestore,

  tx: Transaction,

  by: string,

  service: Service,

  reason: Reason,

  before: State,

  after: State
) {
  const changed = services.filter(
    s =>
      before.enabled[s] !==
      after.enabled[s]
  );

  tx.create(
    db.collection(
      collection
    ).doc(
      String(after.version)
    ),

    {
      at: Date.now(),

      by,

      service,

      reason,

      before,

      after,

      changed,

      version:
        after.version
    }
  );
}

export async function history(
  db: Firestore
) {
  const page = await db
    .collection(collection)
    .orderBy(
      "version",
      "desc"
    )
    .limit(20)
    .get();

  return page.docs.map(
    d => {
      const {
        at,
        by,
        service,
        reason,
        version,
        changed,
        after
      } = d.data();

      if (
        !isService(service) ||

        !isReason(reason) ||

        !Number.isSafeInteger(at) ||

        !Number.isSafeInteger(version) ||

        typeof by !== "string" ||

        !Array.isArray(changed) ||

        !changed.every(isService)
      ) {
        throw Error(
          "Invalid audit record"
        );
      }

      return {
        at,

        by,

        service,

        reason,

        version,

        changed,

        enabled:
          after.enabled[service] === true
      };
    }
  );
}
