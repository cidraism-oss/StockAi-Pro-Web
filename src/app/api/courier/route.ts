import {
  database
} from "@/lib/store";

import {
  readJson
} from "@/lib/uploadShield";

import {
  createHash
} from "node:crypto";

import {
  FieldValue
} from "firebase-admin/firestore";

export async function POST(req: Request) {
  try {
    const {
      token
    } = await readJson(
      req,
      512
    );

    if (
      typeof token !== "string" ||

      !/^[a-f0-9]{64}$/.test(token)
    ) {
      throw Error();
    }

    const db = database();

    const ref = db
      .collection("shopAcknowledgements")
      .doc(
        createHash("sha256")
          .update(token)
          .digest("hex")
      );

    await db.runTransaction(
      async (tx) => {
        const job = (
          await tx.get(ref)
        ).data();

        if (
          !job ||
          job.expires < Date.now()
        ) {
          throw Error();
        }

        if (job.used) {
          return;
        }

        const info = db.doc(job.path);

        const d = (
          await tx.get(info)
        ).data();

        if (
          !d ||

          d.paymentStatus !== "paid" ||

          d.paymentReference !==
            job.reference ||

          d.status === "cancelled" ||

          d.fulfilment.method !== "Delivery"
        ) {
          throw Error();
        }

        const now =
          FieldValue.serverTimestamp();

        tx.update(
          info,
          {
            courierStatus:
              "Courier confirmed receipt",

            courierConfirmedAt:
              now
          }
        );

        tx.update(
          ref,
          {
            used:
              true
          }
        );
      }
    );

    return Response.json({
      ok: true
    });
  } catch {
    return Response.json(
      {
        ok: false
      },
      {
        status: 400
      }
    );
  }
}
