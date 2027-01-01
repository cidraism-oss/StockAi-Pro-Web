import {randomUUID} from "node:crypto";
import {FieldValue} from "firebase-admin/firestore";
import {identity} from "@/lib/identity";
import {safeId} from "@/lib/projectFinance";

import {
  productionAccess,
  AccessDenied
} from "@/lib/productionAccess";

import {
  Blocked,
  readJson,
  fingerprint
} from "@/lib/uploadShield";

import {
  validateRecord,
  inventoryView,
  editInventory,
  featureFor
} from "@/lib/businessRecords";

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
    const user = await identity(req);

    if (user?.role !== "customer") {
      throw new AccessDenied();
    }

    const {uid, db} = user;

    const b = await readJson(req, 8192);

    const {
      action,
      project,
      release
    } = b;

    const prepare = action === "prepare";

    const ticket = prepare
      ? randomUUID()
      : b.ticket;

    if (
      !safeId(project) ||
      typeof release !== "string" ||
      !/^[a-f0-9]{64}$/.test(release) ||
      typeof ticket !== "string" ||
      !/^[a-f0-9-]{36}$/.test(ticket) ||
      (
        !prepare &&
        (
          action !== "confirm" ||
          b.confirm !== true
        )
      )
    ) {
      throw new Blocked(
        "Check product confirmation."
      );
    }

    const id = randomUUID();

    const result = await db.runTransaction(
      async tx => {
        const feature =
          featureFor("catalogue");

        const {root} = await productionAccess(
          db,
          tx,
          uid,
          uid,
          project,
          "write",
          feature
        );

        await productionAccess(
          db,
          tx,
          uid,
          uid,
          project,
          "read",
          feature
        );

        if (
          (
            await tx.get(root)
          ).get("activeReviewId") !== release
        ) {
          throw new Blocked(
            "Website changed. Refresh.",
            409
          );
        }

        const ref = root
          .collection("_recordRequests")
          .doc("product-" + ticket);

        const draft = prepare
          ? null
          : (await tx.get(ref)).data();

        if (
          !prepare &&
          (
            !draft ||
            draft.uid !== uid ||
            draft.project !== project ||
            draft.release !== release ||
            !safeId(draft.id)
          )
        ) {
          throw new AccessDenied();
        }

        const target = prepare
          ? id
          : draft!.id;

        const products =
          root.collection("catalogue");

        const product =
          products.doc(target);

        if (draft?.state === "committed") {
          const saved = await tx.get(product);

          if (
            !saved.exists ||
            saved.get("version") !== 1
          ) {
            throw new Blocked(
              "Already saved. Refresh products.",
              409
            );
          }

          const {
            sku,
            name,
            currency,
            priceMinor
          } = saved.data()!;

          return {
            id: target,

            version: 1,

            values: {
              sku,
              name,
              currency,
              priceMinor
            },

            inventory: inventoryView(
              saved.get("limits"),
              saved.get("stock")
            )
          };
        }

        if (
          !prepare &&
          (
            draft!.state !== "pending" ||
            !Number.isSafeInteger(
              draft!.expires
            ) ||
            draft!.expires <= Date.now()
          )
        ) {
          throw new Blocked(
            "Confirmation expired. Start again.",
            409
          );
        }

        const input = prepare ? b : draft!;

        const values = validateRecord(
          "catalogue",
          input.values
        );

        const initial = inventoryView(
          undefined,
          undefined
        );

        const inventory = editInventory(
          initial,
          {
            revision: initial.revision,
            limits: input.limits,
            stock: input.stock
          }
        );

        const guard = root
          .collection("_uniqueRecords")
          .doc(
            fingerprint(
              "catalogue:" + values.sku
            )
          );

        await tx.get(guard);

        const duplicates = await tx.get(
          products
            .where("sku", "==", values.sku)
            .limit(1)
        );

        if (duplicates.size) {
          throw new Blocked(
            "SKU already exists.",
            409
          );
        }

        if (prepare) {
          const expires =
            Date.now() + 300000;

          tx.create(ref, {
            uid,
            project,
            release,
            id,
            values,

            limits: inventory.limits,

            stock: b.stock,

            state: "pending",

            expires,

            deleteAt:
              new Date(
                expires + 86400000
              )
          });

          return {
            ticket,
            values,
            inventory
          };
        }

        const now =
          FieldValue.serverTimestamp();

        tx.set(guard, {
          updatedAt: now
        });

        tx.create(product, {
          ...values,

          limits: inventory.limits,

          ...(
            inventory.stock
              ? {stock: inventory.stock}
              : {}
          ),

          lowStock: inventory.lowStock,

          version: 1,

          createdAt: now,

          updatedAt: now
        });

        tx.create(
          root
            .collection("auditEvents")
            .doc("product-" + ticket),

          {
            actor: uid,

            action: "record_created",

            target:
              "catalogue/" + target,

            inventory,

            createdAt: now
          }
        );

        tx.update(ref, {
          state: "committed",

          committedAt: now,

          values: FieldValue.delete(),

          stock: FieldValue.delete()
        });

        return {
          id: target,
          version: 1,
          values,
          inventory
        };
      }
    );

    return reply(result);
  } catch (e) {
    if (e instanceof Blocked) {
      return reply(
        {message: e.message},
        e.status
      );
    }

    if (e instanceof AccessDenied) {
      return reply(
        {message: "Access denied."},
        403
      );
    }

    return reply(
      {
        message:
          "Refresh your catalogue before retrying."
      },
      503
    );
  }
}
