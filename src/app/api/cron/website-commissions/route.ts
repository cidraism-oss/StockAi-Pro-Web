import {
  Timestamp
} from "firebase-admin/firestore";

import {
  database
} from "@/lib/store";

import {
  representative,
  creditReferral
} from "@/lib/referrals";

import {
  safeId
} from "@/lib/projectFinance";

export const dynamic = "force-dynamic";

export const maxDuration = 60;

export async function GET(
  req: Request
) {
  const secret =
    process.env.CRON_SECRET;

  const start = Number(
    process.env.WEBSITE_COMMISSION_START_MS
  );

  if (
    !secret ||
    req.headers.get("authorization") !==
      "Bearer " + secret
  ) {
    return Response.json(
      {
        error: "Denied"
      },
      {
        status: 403
      }
    );
  }

  if (
    !Number.isSafeInteger(start) ||
    start < 1 ||
    start > Date.now()
  ) {
    return Response.json({
      enabled: false
    });
  }

  const db = database();

  const cursor = db.doc(
    "serviceCursors/websiteCommissions"
  );

  let credited = 0;
  let held = 0;
  let scanned = 0;

  const stop =
    Date.now() + 42000;

  const saved = await cursor.get();

  let q = db
    .collection("payments")
    .where(
      "createdAt",
      ">=",
      Timestamp.fromMillis(start)
    )
    .orderBy("createdAt");

  if (
    saved.get("start") === start &&
    safeId(saved.get("last"))
  ) {
    const last = await db.doc(
      "payments/" +
      saved.get("last")
    ).get();

    if (last.exists) {
      q = q.startAfter(last);
    }
  }

  const batch = await q
    .limit(25)
    .get();

  for (const row of batch.docs) {
    if (Date.now() > stop) {
      break;
    }

    scanned++;

    if (
      ![
        "website",
        "website-renewal"
      ].includes(
        row.get("productType")
      ) ||
      row.get("mode") !== "live"
    ) {
      continue;
    }

    try {
      const reference = row.id;

      const id =
        "wc-" + reference;

      if (!safeId(id)) {
        throw Error();
      }

      const result = await db.runTransaction(
        async tx => {
          const p = (
            await tx.get(row.ref)
          ).data();

          if (
            !p ||
            p.reference !== reference ||
            p.provider !== "paystack" ||
            p.mode !== "live" ||
            p.status !== "success" ||
            p.currency !== "ZAR" ||
            !safeId(p.customerId) ||
            !safeId(p.project) ||
            !/^brief-[a-f0-9]{64}$/.test(
              p.agreementId
            ) ||
            !Number.isSafeInteger(
              p.amountCents
            ) ||
            p.amountCents <= 0 ||
            !(p.paidAt instanceof Timestamp)
          ) {
            throw Error();
          }

          const at =
            p.paidAt.toMillis();

          if (at < start) {
            return false;
          }

          const done = db.doc(
            "websiteCommissionResults/" +
            id
          );

          const [
            prior,
            link
          ] = await tx.getAll(
            done,
            db.doc(
              "customerReferrals/" +
              p.customerId
            )
          );

          if (
            prior.exists ||
            !link.exists
          ) {
            return false;
          }

          const code =
            link.get("code");

          const repId =
            link.get("repId");

          if (
            !safeId(repId) ||
            repId === p.customerId ||
            !(
              link.get("createdAt") instanceof
              Timestamp
            ) ||
            link.get("createdAt").toMillis() > at
          ) {
            throw Error();
          }

          const activeRep =
            await representative(
              db,
              code
            );

          if (activeRep !== repId) {
            tx.create(done, {
              reference,
              state: "inactive",
              at: Date.now()
            });

            return false;
          }

          const a = await tx.get(
            db.doc(
              "coreAgreements/" +
              p.agreementId
            )
          );

          const review =
            a.get("approval.reviewId");

          if (
            !/^[a-f0-9]{64}$/.test(review) ||
            a.get("owner") !== p.customerId ||
            a.get("receipt.project") !== p.project ||
            a.get("paymentStatus") !== "verified"
          ) {
            throw Error();
          }

          let cycle = 1;

          if (p.productType === "website") {
            const bill = await tx.get(
              db.doc(
                "coreWebsiteInvoices/" +
                review
              )
            );

            if (
              a.get("paymentReference") !==
                reference ||
              bill.get("paymentReference") !==
                reference ||
              bill.get("owner") !==
                p.customerId ||
              bill.get("project") !==
                p.project ||
              bill.get("currency") !==
                "ZAR" ||
              bill.get("total") !==
                p.amountCents ||
              p.onceOffCents !==
                p.amountCents ||
              !bill.get("financeEventId")
            ) {
              throw Error();
            }
          } else {
            const invoice = reference.slice(
              "stockai-renew-".length
            );

            if (
              p.productType !==
                "website-renewal" ||
              reference !==
                "stockai-renew-" + invoice ||
              !invoice.startsWith(
                review + "-"
              ) ||
              !/^\d{4}-(0[1-9]|1[0-2])$/.test(
                invoice.slice(65)
              )
            ) {
              throw Error();
            }

            const bill = await tx.get(
              db.doc(
                "coreWebsiteRenewalInvoices/" +
                invoice
              )
            );

            if (
              bill.get("reference") !==
                reference ||
              bill.get("status") !==
                "paid" ||
              bill.get("mode") !==
                "live" ||
              bill.get("job") !==
                p.agreementId ||
              bill.get("owner") !==
                p.customerId ||
              bill.get("project") !==
                p.project ||
              bill.get("currency") !==
                "ZAR" ||
              bill.get("amountCents") !==
                p.amountCents
            ) {
              throw Error();
            }

            cycle = Number(
              invoice
                .slice(65)
                .replace("-", "")
            );
          }

          const ref = db.doc(
            "verifiedCommissionEvents/" +
            id
          );

          const old = await tx.get(ref);

          const event = {
            website: true,
            kind: "charge",
            currency: "ZAR",
            verified: true,
            status: "success",
            mode: "live",

            customerId:
              p.customerId,

            repId,
            code,

            subscriptionId:
              p.project,

            cycle,

            cents:
              p.amountCents,

            reference
          };

          if (!old.exists) {
            tx.create(ref, event);
          } else if (
            Object.entries(event).some(
              ([k, v]) =>
                old.get(k) !== v
            )
          ) {
            throw Error();
          }

          return true;
        }
      );

      if (result) {
        if (
          await creditReferral(
            db,
            id
          )
        ) {
          credited++;
        }

        await db.doc(
          "websiteCommissionResults/" +
          id
        ).set({
          reference,
          state: "posted",
          at: Date.now()
        });
      }
    } catch {
      held++;
    }
  }

  const last =
    scanned === batch.size &&
    batch.size < 25
      ? null
      : batch.docs[scanned - 1]?.id ??
        null;

  await cursor.set({
    start,
    last,
    scanned,
    held,
    credited,
    at: Date.now()
  });

  return Response.json(
    {
      scanned,
      held,
      credited
    },
    {
      status: held
        ? 503
        : 200
    }
  );
}
