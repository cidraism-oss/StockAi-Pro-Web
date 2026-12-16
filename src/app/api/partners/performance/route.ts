import type {
  Query
} from "firebase-admin/firestore";

import {
  getApp
} from "firebase-admin/app";

import {
  getAuth
} from "firebase-admin/auth";

import {
  identity
} from "../../../../lib/identity";

import {
  flags
} from "../../../../lib/platform";

function reply(
  data: unknown,
  status = 200
) {
  return Response.json(data, {
    status,

    headers: {
      "Cache-Control":
        "private, no-store"
    }
  });
}

async function* records(
  query: Query
) {
  let page = await query
    .limit(250)
    .get();

  while (page.size) {
    yield* page.docs;

    if (page.size < 250) {
      return;
    }

    page = await query
      .startAfter(
        page.docs[page.size - 1]
      )
      .limit(250)
      .get();
  }
}

function counters() {
  return {
    issued: 0,

    activated: 0,

    unused: 0,

    active: 0,

    expired: 0,

    suspended: 0,

    converted: 0,

    revenue: 0,

    commission: 0,

    missing: false
  };
}

const month = (ms: number) =>
  new Date(ms + 7200000)
    .toISOString()
    .slice(0, 7);

export async function POST(
  req: Request
) {
  try {
    const user = await identity(req);

    if (
      !user ||
      ![
        "admin",
        "partner",
        "customer"
      ].includes(user.role)
    ) {
      return reply({}, 403);
    }

    const {
      db,
      uid
    } = user;

    const admin =
      user.role === "admin";

    const body = await req
      .json()
      .catch(() => null);

    let id = uid;

    if (admin) {
      const email =
        typeof body?.email === "string"
          ? body.email.trim()
          : "";

      if (!email) {
        return reply({
          admin
        });
      }

      id = (
        await getAuth(
          getApp("stockai-web")
        ).getUserByEmail(email)
      ).uid;
    }

    const ref = db
      .collection("partners")
      .doc(id);

    const [partner, settings] =
      await db.getAll(
        ref,

        db.doc(
          "settings/platform"
        )
      );

    if (
      partner.get("ownerUid") !== id ||
      partner.get("programme") !==
        "web-v1"
    ) {
      return reply(
        {},

        admin ? 404 : 403
      );
    }

    if (
      !admin &&
      (
        partner.get("status") !==
          "active" ||
        flags(
          settings.data()
        ).maintenance
      )
    ) {
      return reply({}, 403);
    }

    const now = Date.now();

    const total = counters();

    const outlets = new Map<
      string,

      {
        name: string;

        enabled: boolean;

        stats: ReturnType<
          typeof counters
        >;
      }
    >();

    for (
      const doc of (
        await ref
          .collection("outlets")
          .get()
      ).docs
    ) {
      outlets.set(doc.id, {
        name:
          doc.get("name"),

        enabled:
          doc.get("active") === true,

        stats:
          counters()
      });
    }

    const months = new Map<
      string,

      ReturnType<
        typeof counters
      >
    >();

    const local = new Date(
      now + 7200000
    );

    for (let i = 5; i >= 0; i--) {
      months.set(
        month(
          Date.UTC(
            local.getUTCFullYear(),

            local.getUTCMonth() - i,

            1
          )
        ),

        counters()
      );
    }

    const redeemed = new Map<
      string,

      {
        store: string;

        at: number;
      }
    >();

    const licences = db
      .collection("retail_licenses")
      .where(
        "partnerId",
        "==",
        id
      )
      .select(
        "version",
        "storeId",
        "storeName",
        "issuedAt",
        "used",
        "usedAt",
        "expiresAt",
        "redeemBy",
        "suspended"
      );

    for await (
      const d of records(licences)
    ) {
      const v = d.data();

      if (v.version !== 1) {
        continue;
      }

      if (
        !outlets.has(v.storeId)
      ) {
        outlets.set(
          v.storeId,

          {
            name: v.storeName,

            enabled: false,

            stats: counters()
          }
        );
      }

      const time =
        v.usedAt?.toMillis?.();

      const end = v.used
        ? v.expiresAt
        : v.redeemBy;

      if (
        !Number.isSafeInteger(
          v.issuedAt
        ) ||
        !Number.isSafeInteger(end) ||
        (
          v.used &&
          !Number.isSafeInteger(time)
        )
      ) {
        throw Error(
          "Invalid licence"
        );
      }

      const issued = months.get(
        month(v.issuedAt)
      );

      if (issued) {
        issued.issued++;
      }

      if (v.used) {
        redeemed.set(
          d.id,

          {
            store: v.storeId,

            at: time
          }
        );

        const used = months.get(
          month(time)
        );

        if (used) {
          used.activated++;
        }
      }

      for (
        const row of [
          total,

          outlets.get(
            v.storeId
          )!.stats
        ]
      ) {
        row.issued++;

        if (v.used) {
          row.activated++;
        }

        if (v.suspended) {
          row.suspended++;
        } else if (end <= now) {
          row.expired++;
        } else if (v.used) {
          row.active++;
        } else {
          row.unused++;
        }
      }
    }

    // Billing writes one immutable record
    // per verified charge or refund.

    const first = new Map<
      string,
      number
    >();

    const ledger = db
      .collection("partnerLedger")
      .where(
        "partnerId",
        "==",
        id
      )
      .select(
        "mode",
        "verified",
        "currency",
        "kind",
        "licenceId",
        "at",
        "amountCents",
        "commissionCents"
      );

    for await (
      const doc of records(ledger)
    ) {
      const e = doc.data();

      if (
        e.mode !== "live" ||
        e.verified !== true ||
        e.currency !== "ZAR"
      ) {
        continue;
      }

      const sale = redeemed.get(
        e.licenceId
      );

      if (
        !sale ||
        ![
          "charge",
          "refund"
        ].includes(e.kind) ||
        !Number.isSafeInteger(e.at) ||
        e.at < sale.at ||
        e.at > now ||
        !Number.isSafeInteger(
          e.amountCents
        ) ||
        e.amountCents <= 0
      ) {
        throw Error(
          "Invalid partner entry"
        );
      }

      const sign =
        e.kind === "charge"
          ? 1
          : -1;

      if (sign === 1) {
        first.set(
          e.licenceId,

          Math.min(
            e.at,

            first.get(
              e.licenceId
            ) ?? Infinity
          )
        );
      }

      for (
        const row of [
          total,

          outlets.get(
            sale.store
          )!.stats,

          months.get(
            month(e.at)
          )
        ]
      ) {
        if (!row) {
          continue;
        }

        row.revenue +=
          sign * e.amountCents;

        if (
          Number.isSafeInteger(
            e.commissionCents
          ) &&
          e.commissionCents >= 0
        ) {
          row.commission +=
            sign * e.commissionCents;
        } else {
          row.missing = true;
        }

        if (
          !Number.isSafeInteger(
            row.revenue
          ) ||
          !Number.isSafeInteger(
            row.commission
          )
        ) {
          throw Error(
            "Invalid financial total"
          );
        }
      }
    }

    for (
      const [licence, at] of first
    ) {
      total.converted++;

      outlets.get(
        redeemed.get(licence)!.store
      )!.stats.converted++;

      const period = months.get(
        month(at)
      );

      if (period) {
        period.converted++;
      }
    }

    return reply({
      admin,

      company:
        partner.get("company"),

      now,

      total,

      finance:
        first.size > 0,

      outlets:
        Array.from(
          outlets.values()
        ),

      months:
        Array.from(
          months,

          ([label, stats]) => ({
            label,
            stats
          })
        )
    });
  } catch (e) {
    const code = (
      e as {
        code?: string;
      }
    )?.code;

    return reply(
      {},

      code === "auth/user-not-found" ||
      code === "auth/invalid-email"
        ? 404
        : 503
    );
  }
}
