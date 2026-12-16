import {
  createHash,
  randomBytes
} from "node:crypto";

import {
  getApp
} from "firebase-admin/app";

import {
  getAuth
} from "firebase-admin/auth";

import {
  Timestamp
} from "firebase-admin/firestore";

import {
  identity
} from "../../../lib/identity";

import {
  flags
} from "../../../lib/platform";

const day = 86400000;

const hash = (value: string) =>
  createHash("sha256")
    .update(value)
    .digest("hex");

const text = (v: unknown) =>
  typeof v === "string"
    ? v.trim()
    : "";

const product = (s: string) =>
  /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(s);

const trialId = (
  uid: string,
  app: string
) =>
  "trial_" +
  hash(
    JSON.stringify([
      uid,
      app
    ])
  );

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

export async function POST(
  req: Request
) {
  try {
    const user = await identity(req);

    if (!user) {
      return reply({}, 401);
    }

    const {
      uid,
      role,
      db
    } = user;

    const admin =
      role === "admin";

    const b = await req
      .json()
      .catch(() => null);

    const action =
      text(b?.action);

    const app =
      text(b?.app);

    const licences = db.collection(
      "retail_licenses"
    );

    const subscriptions =
      db.collection(
        "subscriptions"
      );

    const partners = db.collection(
      "partners"
    );

    const config = db.doc(
      "settings/platform"
    );

    const pricing = db.doc(
      "settings/app_pricing"
    );

    const controls = flags(
      (
        await config.get()
      ).data()
    );

    if (
      !admin &&
      controls.maintenance
    ) {
      return reply({}, 503);
    }

    if (action === "check") {
      if (
        role !== "customer" ||
        !product(app)
      ) {
        return reply({}, 403);
      }

      const trial =
        await subscriptions
          .doc(
            trialId(uid, app)
          )
          .get();

      const end =
        trial.get("expiresAt");

      return reply({
        active:
          trial.get("customerId") === uid &&
          trial.get("appId") === app &&
          trial.get("status") ===
            "trial issued" &&
          Number.isSafeInteger(end) &&
          end > Date.now()
      });
    }

    if (action === "view") {
      const email =
        text(b.email);

      let partnerId = uid;

      if (admin && email) {
        const rep = await getAuth(
          getApp("stockai-web")
        ).getUserByEmail(email);

        partnerId = rep.uid;
      }

      const partner =
        await partners
          .doc(partnerId)
          .get();

      const linked =
        partner.get("programme") ===
          "web-v1" &&
        partner.get("ownerUid") ===
          partnerId;

      const approved =
        linked &&
        partner.get("status") ===
          "active";

      if (
        admin &&
        email &&
        !linked
      ) {
        return reply({}, 404);
      }

      const inventory = admin
        ? !!email
        : approved;

      const stores =
        admin &&
        inventory &&
        approved
          ? (
              await partner.ref
                .collection("outlets")
                .where(
                  "active",
                  "==",
                  true
                )
                .get()
            ).docs.map(d => ({
              id: d.id,

              name: d.get("name")
            }))
          : [];

      let query = licences
        .where(
          "partnerId",
          "==",
          partnerId
        )
        .orderBy(
          "issuedAt",
          "desc"
        );

      if (
        inventory &&
        b.after
      ) {
        if (
          !/^[a-f0-9]{64}$/.test(
            text(b.after)
          )
        ) {
          return reply({}, 400);
        }

        const cursor =
          await licences
            .doc(b.after)
            .get();

        if (
          cursor.get("partnerId") !==
          partnerId
        ) {
          return reply({}, 403);
        }

        query = query.startAfter(
          cursor
        );
      }

      const result = inventory
        ? await query.limit(51).get()
        : null;

      const mine =
        role === "customer"
          ? await licences
              .where(
                "usedBy",
                "==",
                uid
              )
              .orderBy(
                "usedAt",
                "desc"
              )
              .limit(50)
              .get()
          : null;

      const rows = (
        snap: typeof result
      ) =>
        snap?.docs
          .slice(0, 50)
          .filter(
            d => d.get("version") === 1
          )
          .map(d => {
            const v = d.data();

            const end = v.used
              ? v.expiresAt
              : v.redeemBy;

            return {
              id: d.id,

              app: v.appId,

              store: v.storeName,

              end,

              usedAt:
                v.usedAt?.toMillis?.() ??
                null,

              status: v.suspended
                ? "Suspended"
                : end <= Date.now()
                  ? "Expired"
                  : v.used
                    ? "Trial active"
                    : "Unused"
            };
          }) ?? [];

      return reply({
        admin,

        stores,

        next:
          result &&
          result.size > 50
            ? result.docs[49].id
            : "",

        customer:
          role === "customer",

        company: inventory
          ? partner.get("company")
          : "",

        partnerId: inventory
          ? partnerId
          : "",

        stock:
          rows(result),

        mine:
          rows(mine)
      });
    }

    if (action === "issue") {
      if (!admin) {
        return reply({}, 403);
      }

      const id =
        text(b.partnerId);

      const store =
        text(b.store);

      const count =
        Number(b.count);

      const days =
        Number(b.days);

      if (
        !id ||
        id.includes("/") ||
        !/^[A-Za-z0-9]{20}$/.test(
          store
        ) ||
        !product(app) ||
        !Number.isInteger(count) ||
        count < 1 ||
        count > 50 ||
        !Number.isInteger(days) ||
        days < 1 ||
        days > 365
      ) {
        return reply({}, 400);
      }

      const ref = partners.doc(id);

      const codes = Array.from(
        {
          length: count
        },

        () =>
          randomBytes(16)
            .toString("hex")
            .toUpperCase()
      );

      const ok =
        await db.runTransaction(
          async tx => {
            const [
              p,
              s,
              prices
            ] = await tx.getAll(
              ref,

              ref
                .collection("outlets")
                .doc(store),

              pricing
            );

            const item =
              prices.data()?.[app];

            if (
              p.get("programme") !==
                "web-v1" ||
              p.get("ownerUid") !== id ||
              p.get("status") !==
                "active" ||
              s.get("active") !== true ||
              !item?.name ||
              item.active === false ||
              item.hidden === true ||
              item.visible === false ||
              item.published === false ||
              item.comingSoon === true
            ) {
              return false;
            }

            const now = Date.now();

            for (const code of codes) {
              tx.create(
                licences.doc(
                  hash(code)
                ),

                {
                  version: 1,

                  appId: app,

                  softwareId: app,

                  partnerId: id,

                  partnerName:
                    p.get("company"),

                  storeId: store,

                  storeName:
                    s.get("name"),

                  issuedAt: now,

                  issuedBy: uid,

                  redeemBy:
                    now + days * day,

                  used: false,

                  suspended: false
                }
              );
            }

            return true;
          }
        );

      return ok
        ? reply({
            codes: codes.map(
              code =>
                hash(code).slice(0, 12) +
                "   " +
                code
            )
          })
        : reply({}, 409);
    }

    if (
      action === "suspend" ||
      action === "restore"
    ) {
      if (!admin) {
        return reply({}, 403);
      }

      const reason =
        text(b.reason);

      if (
        !/^[a-f0-9]{64}$/.test(
          text(b.id)
        ) ||
        !reason ||
        reason.length > 500
      ) {
        return reply({}, 400);
      }

      const ref = licences.doc(
        b.id
      );

      const suspended =
        action === "suspend";

      const ok =
        await db.runTransaction(
          async tx => {
            const d = await tx.get(
              ref
            );

            if (
              d.get("version") !== 1 ||
              d.get("suspended") ===
                suspended
            ) {
              return false;
            }

            if (d.get("used")) {
              const sub =
                subscriptions.doc(
                  trialId(
                    d.get("usedBy"),
                    d.get("appId")
                  )
                );

              if (
                (
                  await tx.get(sub)
                ).get("licenceId") !==
                ref.id
              ) {
                return false;
              }

              tx.update(sub, {
                status: suspended
                  ? "suspended"
                  : "trial issued"
              });
            }

            tx.update(ref, {
              suspended
            });

            tx.create(
              ref
                .collection("history")
                .doc(),

              {
                actor: uid,

                action,

                reason,

                at: Date.now()
              }
            );

            return true;
          }
        );

      return reply(
        {
          ok
        },

        ok ? 200 : 409
      );
    }

    if (
      action !== "redeem" ||
      role !== "customer"
    ) {
      return reply({}, 403);
    }

    const code = text(b.code)
      .replace(/[\s-]/g, "")
      .toUpperCase();

    if (
      !/^[A-F0-9]{32}$/.test(code)
    ) {
      return reply({}, 400);
    }

    const ref = licences.doc(
      hash(code)
    );

    const result =
      await db.runTransaction(
        async tx => {
          const d = (
            await tx.get(ref)
          ).data();

          if (
            !d ||
            d.version !== 1 ||
            d.used !== false ||
            d.suspended !== false ||
            !Number.isSafeInteger(
              d.redeemBy
            ) ||
            !product(d.appId) ||
            d.partnerId === uid
          ) {
            return null;
          }

          const p = partners.doc(
            d.partnerId
          );

          const sub =
            subscriptions.doc(
              trialId(
                uid,
                d.appId
              )
            );

          const [
            partner,
            outlet,
            prior,
            profile,
            settings
          ] = await tx.getAll(
            p,

            p
              .collection("outlets")
              .doc(d.storeId),

            sub,

            db
              .collection("customers")
              .doc(uid),

            config
          );

          const now = Date.now();

          if (
            !profile.exists ||
            prior.exists ||
            d.redeemBy <= now ||
            flags(
              settings.data()
            ).maintenance ||
            partner.get("programme") !==
              "web-v1" ||
            partner.get("ownerUid") !==
              d.partnerId ||
            partner.get("status") !==
              "active" ||
            outlet.get("active") !== true
          ) {
            return null;
          }

          const expiresAt =
            now + 7 * day;

          const createdAt =
            Timestamp.fromMillis(now);

          tx.update(ref, {
            used: true,

            usedBy: uid,

            usedAt: createdAt,

            expiresAt
          });

          tx.create(sub, {
            customerId: uid,

            appId: d.appId,

            softwareId: d.appId,

            source: "retail",

            partnerId: d.partnerId,

            storeId: d.storeId,

            storeName: d.storeName,

            licenceId: ref.id,

            plan: "7-day retail trial",

            status: "trial issued",

            seats: 1,

            amount: 0,

            currency: "ZAR",

            createdAt,

            expiresAt
          });

          return {
            app: d.appId,

            expiresAt
          };
        }
      );

    return result
      ? reply(result)
      : reply({}, 409);
  } catch (e) {
    return reply(
      {},

      [
        "auth/user-not-found",
        "auth/invalid-email"
      ].includes(
        (
          e as {
            code?: string;
          }
        )?.code ?? ""
      )
        ? 404
        : 503
    );
  }
}
