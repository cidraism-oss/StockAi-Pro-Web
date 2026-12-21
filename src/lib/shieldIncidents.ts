import "server-only";

import { createHash } from "node:crypto";

import type {
  Firestore
} from "firebase-admin/firestore";

export const defaults = {
  uploads: 3,
  policy: 3,
  changes: 10,
  assistant: 20
};

const windowMs = 600000;

type Feed = keyof typeof defaults;

type Alert = {
  feed: Feed;
  actor: string;
  count: number;
  last: number;
  level: "High" | "Review";
};

export function validLimits(
  value: unknown
): value is typeof defaults {
  return (
    !!value &&

    typeof value === "object" &&

    !Array.isArray(value) &&

    Object.keys(value).length === 4 &&

    Object.keys(defaults).every(key => {
      const n = (
        value as Record<string, unknown>
      )[key];

      return (
        typeof n === "number" &&
        Number.isInteger(n) &&
        n >= 1 &&
        n <= 100
      );
    })
  );
}

export async function shieldReport(
  db: Firestore
) {
  const config = await db.doc(
    "settings/shieldMonitoring"
  ).get();

  const limits = config.exists
    ? config.get("limits")
    : defaults;

  if (!validLimits(limits)) {
    throw Error(
      "Invalid monitoring settings"
    );
  }

  const now = Date.now();

  const feeds = {
    uploads: db.collection(
      "shieldUploadEvents"
    ),

    policy: db.collection(
      "coreGuardEvents"
    ),

    changes: db.collection(
      "engineAudit"
    ),

    assistant: db.collectionGroup(
      "assistantRequests"
    )
  };

  const names =
    Object.keys(feeds) as Feed[];

  const results =
    await Promise.allSettled(
      names.map(key =>
        feeds[key]
          .where(
            "at",
            ">=",
            now - windowMs
          )
          .where(
            "at",
            "<=",
            now
          )
          .orderBy("at", "desc")
          .limit(201)
          .get()
      )
    );

  const warnings: string[] = [];

  const alerts: Alert[] = [];

  results.forEach((result, i) => {
    const feed = names[i];

    if (result.status === "rejected") {
      warnings.push(
        feed + " unavailable"
      );

      return;
    }

    if (result.value.size > 200) {
      warnings.push(
        feed +
        " limited to latest 200 records"
      );
    }

    const groups = new Map<
      string,
      {
        count: number;
        last: number;
      }
    >();

    for (
      const doc of
      result.value.docs.slice(0, 200)
    ) {
      if (
        feed === "uploads" &&
        doc.get("decision") !== "blocked"
      ) {
        continue;
      }

      if (
        feed === "policy" &&
        doc.get("action") !== "block"
      ) {
        continue;
      }

      let actor = doc.get("actor");

      if (feed === "policy") {
        actor =
          doc.get("stage") === "provider"
            ? "System worker"
            : doc.get("uid");
      }

      if (feed === "assistant") {
        const match =
          /^coreCreditAccounts\/([^/]+)\/wallets\/live\/assistantRequests\/chat-[a-f0-9]{64}$/
            .exec(doc.ref.path);

        if (!match) {
          continue;
        }

        actor = match[1];
      }

      const at = doc.get("at");

      if (
        typeof actor !== "string" ||
        !actor ||
        !Number.isSafeInteger(at)
      ) {
        continue;
      }

      const group =
        groups.get(actor) ?? {
          count: 0,
          last: at
        };

      group.count++;

      group.last = Math.max(
        group.last,
        at
      );

      groups.set(actor, group);
    }

    for (
      const [actor, value] of groups
    ) {
      if (
        value.count < limits[feed]
      ) {
        continue;
      }

      alerts.push({
        feed,

        actor,

        ...value,

        level:
          value.count >= limits[feed] * 2
            ? "High"
            : "Review"
      });
    }
  });

  alerts.sort(
    (a, b) =>
      Number(b.level === "High") -
      Number(a.level === "High") ||
      b.last - a.last
  );

  return {
    now,
    alerts,
    warnings
  };
}

async function record(
  db: Firestore,

  alert: Alert,

  now: number
) {
  const key = createHash("sha256")
    .update(
      JSON.stringify([
        alert.feed,
        alert.actor
      ])
    )
    .digest("hex");

  const head = db.collection(
    "shieldIncidentHeads"
  ).doc(key);

  const incidents = db.collection(
    "shieldIncidents"
  );

  const next = incidents.doc();

  return db.runTransaction(
    async tx => {
      const previous =
        await tx.get(head);

      const last =
        previous.get("last");

      const peak =
        previous.get("peak");

      if (
        previous.exists &&
        (
          !Number.isSafeInteger(last) ||
          !Number.isSafeInteger(peak)
        )
      ) {
        throw Error(
          "Invalid incident pointer"
        );
      }

      if (
        previous.exists &&
        alert.last < last
      ) {
        return "unchanged" as const;
      }

      if (
        !previous.exists ||
        alert.last - last > windowMs
      ) {
        tx.create(next, {
          ...alert,

          peak: alert.count,

          opened: now,

          updated: now,

          status: "open"
        });

        tx.set(head, {
          id: next.id,

          last: alert.last,

          peak: alert.count
        });

        return "opened" as const;
      }

      const current = incidents.doc(
        previous.get("id")
      );

      const existing =
        await tx.get(current);

      if (
        !existing.exists ||

        existing.get("actor") !==
          alert.actor ||

        existing.get("feed") !==
          alert.feed
      ) {
        throw Error(
          "Incident mismatch"
        );
      }

      const high =
        existing.get("level") === "High";

      if (
        alert.last === last &&

        alert.count <= peak &&

        (
          high ||
          alert.level !== "High"
        )
      ) {
        return "unchanged" as const;
      }

      const highest = Math.max(
        peak,

        alert.count
      );

      // Preserve previously recorded
      // high-priority incident severity.

      tx.update(current, {
        last: alert.last,

        count: alert.count,

        peak: highest,

        level:
          high
            ? "High"
            : alert.level,

        updated: now
      });

      tx.update(head, {
        last: alert.last,

        peak: highest
      });

      return "updated" as const;
    }
  );
}

export async function sweepShield(
  db: Firestore
) {
  const {
    now,

    alerts,

    warnings
  } = await shieldReport(db);

  const counts = {
    opened: 0,

    updated: 0,

    unchanged: 0,

    errors: 0,

    warnings
  };

  for (
    let i = 0;

    i < alerts.length;

    i += 8
  ) {
    const results =
      await Promise.allSettled(
        alerts
          .slice(i, i + 8)
          .map(
            alert =>
              record(
                db,
                alert,
                now
              )
          )
      );

    for (const result of results) {
      if (result.status === "fulfilled") {
        counts[result.value]++;
      } else {
        counts.errors++;
      }
    }
  }

  // Record the latest completed
  // background monitoring operation.

  const health = db.doc(
    "shieldHealth/monitor"
  );

  await db.runTransaction(
    async tx => {
      const old =
        await tx.get(health);

      if (
        (old.get("at") ?? 0) < now
      ) {
        tx.set(health, {
          at: now,

          ...counts
        });
      }
    }
  );

  return counts;
}
