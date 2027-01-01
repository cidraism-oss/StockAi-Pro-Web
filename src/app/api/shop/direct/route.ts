import { lookup } from "@/lib/merchantProvider";
import { verify, paystack } from "@/lib/merchantReconciliation";
import { checkout } from "@/lib/paymentStock";
import { randomUUID } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { database } from "@/lib/store";
import { identity } from "@/lib/identity";
import { safeId } from "@/lib/projectFinance";
import { orderAccess, AccessDenied } from "@/lib/productionAccess";
import { Blocked, fingerprint, readJson } from "@/lib/uploadShield";

const reply = (
  data: object,
  status = 200
) =>
  Response.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store"
    }
  });

export async function POST(req: Request) {
  try {
    const {
      action,
      project,
      release,
      ticket,
      version,
      reference
    } = await readJson(req, 2048);

    const db = database();

    if (
      ["enable", "disable", "status"].includes(action)
    ) {
      const user = await identity(req);

      if (
        user?.role !== "customer" ||
        !safeId(project)
      ) {
        throw new AccessDenied();
      }

      const owner = user.uid;

      const code = fingerprint(
        JSON.stringify([owner, project])
      );

      const ref = db.doc(
        "shopMerchantConnections/" + code
      );

      const enabled =
        await db.runTransaction(async tx => {
          const { root } = await orderAccess(
            db,
            tx,
            owner,
            owner,
            project
          );

          const row = await tx.get(ref);

          if (
            !row.exists ||
            row.get("owner") !== owner ||
            row.get("project") !== project ||
            !version ||
            row.get("version") !== version
          ) {
            throw new Blocked(
              "Refresh the Paystack connection first.",
              409
            );
          }

          if (action === "status") {
            return row.get("direct") === true;
          }

          const key = await lookup(code, tx);

          if (
            action === "enable" &&
            (
              !key?.startsWith("sk_live_") ||
              key === process.env.PAYSTACK_SECRET_KEY ||
              row.get("enabled") !== true ||
              row.get("keyId") !== fingerprint(key)
            )
          ) {
            throw new Blocked(
              "Activate your live merchant connection first.",
              409
            );
          }

          const now =
            FieldValue.serverTimestamp();

          tx.update(ref, {
            direct: action === "enable",
            version: randomUUID(),
            updatedAt: now
          });

          tx.create(
            root.collection("auditEvents").doc(),
            {
              actor: owner,

              action:
                "direct_checkout_" + action,

              target: ref.path,

              createdAt: now
            }
          );

          return action === "enable";
        });

      return reply({ enabled });
    }

    if (
      typeof release !== "string" ||
      !/^[a-f0-9]{64}$/.test(release)
    ) {
      throw new AccessDenied();
    }

    if (action === "return") {
      if (
        typeof reference !== "string" ||
        !/^shop-[a-f0-9]{32}$/.test(reference)
      ) {
        throw new AccessDenied();
      }

      const ref = db.doc(
        "shopPaymentReferences/" + reference
      );

      const record =
        await db.runTransaction(async tx => {
          const d = (
            await tx.get(ref)
          ).data();

          if (
            !d ||
            d.release !== release ||
            d.mode !== "live" ||
            !safeId(d.owner) ||
            !safeId(d.project) ||
            !safeId(d.id) ||
            d.code !== fingerprint(
              JSON.stringify([
                d.owner,
                d.project
              ])
            )
          ) {
            throw new AccessDenied();
          }

          if (!d.verified) {
            if (
              Date.now() -
                (d.checkedAt ?? 0) <
              10000
            ) {
              return null;
            }

            tx.update(ref, {
              checkedAt: Date.now()
            });
          }

          return d;
        });

      if (!record) {
        return reply({ paid: false });
      }

      if (!record.verified) {
        const key = await lookup(record.code);

        if (
          !key ||
          !(
            await verify(
              record.code,
              key,
              reference
            )
          ).ok
        ) {
          return reply({ paid: false });
        }
      }

      const info = await db.doc(
        "tenants/" +
        record.owner +
        "/projects/" +
        record.project +
        "/environments/live-production/orders/" +
        record.id +
        "/_private/checkout"
      ).get();

      return reply({
        paid:
          info.get("paymentStatus") === "paid" &&
          info.get("paymentReference") === reference &&
          info.get("status") !== "cancelled" &&
          !info.get("paymentReview") &&
          (
            !info.get("stockReserved") ||
            info.get("stockSettlement") === "sold"
          ),

        review:
          info.get("paymentReview") === true
      });
    }

    if (action === "available") {
      return reply(
        await checkout(
          db,
          { release },
          paystack
        )
      );
    }

    if (
      action !== "pay" ||
      typeof ticket !== "string" ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(ticket)
    ) {
      throw new AccessDenied();
    }

    return reply(
      await checkout(
        db,
        {
          release,
          ticket
        },
        paystack
      )
    );
  } catch (e) {
    if (e instanceof Blocked) {
      return reply(
        { message: e.message },
        e.status
      );
    }

    return reply(
      {
        message:
          "Checkout unavailable. Check the order with the seller."
      },

      e instanceof AccessDenied
        ? 403
        : 503
    );
  }
}
