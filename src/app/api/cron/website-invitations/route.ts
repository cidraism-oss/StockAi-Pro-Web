import { randomBytes } from "node:crypto";
import { getApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import {
  FieldPath,
  type Firestore
} from "firebase-admin/firestore";

import { database } from "@/lib/store";
import { checkAccount } from "@/lib/productionAccess";
import { hash } from "@/lib/previewAccess.mjs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

async function issue(
  db: Firestore,
  id: string
) {
  if (!/^[a-f0-9]{64}$/.test(id)) {
    return "held" as const;
  }

  const ref = db.doc(
    "coreWebsiteHandovers/" + id
  );

  const first = await ref.get();

  if (
    first.get("invoice.state") !== "ready" ||
    first.get("invitation.state") !== "pending"
  ) {
    return "waiting" as const;
  }

  const uid = first.get("order.owner");

  if (
    typeof uid !== "string" ||
    !uid ||
    uid === process.env.CORE_TEST_CUSTOMER_UID
  ) {
    return "held" as const;
  }

  const user = await getAuth(
    getApp("stockai-web")
  ).getUser(uid);

  const email = user.email
    ?.trim()
    .toLowerCase();

  if (
    !email ||
    user.disabled ||
    !user.emailVerified
  ) {
    return "held" as const;
  }

  const key = randomBytes(32).toString("hex");

  return db.runTransaction(async tx => {
    const row = await tx.get(ref);

    const o = row.get("order");

    if (
      row.get("state") !== "queued" ||
      row.get("email.state") !== "pending" ||
      row.get("invoice.state") !== "ready" ||
      row.get("invitation.state") !== "pending"
    ) {
      return "waiting" as const;
    }

    if (
      row.get("invitation.id") ||
      row.get("email.firstAttemptAt") != null ||
      o?.owner !== uid ||
      o.email !== email ||
      o.reviewId !== id ||
      !/^brief-[a-f0-9]{64}$/.test(o.job) ||
      !o.receipt ||

      o.project !==
        "project-" +
          hash(
            JSON.stringify([
              uid,
              o.job,
              "live"
            ])
          ) ||

      id !==
        hash(
          JSON.stringify([
            "live",
            uid,
            o.project,
            o.job,
            o.receipt
          ])
        ) ||

      !o.paymentReference ||
      !o.paymentDigest ||
      o.currency !== "ZAR" ||
      !Number.isSafeInteger(o.amount) ||
      o.amount <= 0
    ) {
      return "held" as const;
    }

    await checkAccount(db, tx, uid);

    const [
      payment,
      purchase,
      invoice,
      platform,
      flags
    ] = await tx.getAll(
      db.doc(
        "coreWebsitePayments/" + o.job
      ),

      db.doc(
        "appBuilderPurchases/" + o.project
      ),

      db.doc(
        "coreWebsiteInvoices/" + id
      ),

      db.doc("settings/platform"),

      db.doc("settings/coreEngines")
    );

    if (
      !platform.exists ||
      platform.get("maintenance") === true ||
      flags.get("core") !== true ||
      flags.get("website") !== true
    ) {
      return "waiting" as const;
    }

    const p = payment.data();
    const b = purchase.data();
    const i = invoice.data();

    if (
      !p ||
      !b ||
      !i ||

      p.state !== "verified" ||
      p.mode !== "live" ||
      p.id !== o.job ||
      p.uid !== uid ||
      p.email !== email ||
      p.project !== o.project ||
      p.digest !== o.paymentDigest ||
      p.reference !== o.paymentReference ||
      p.amount !== o.amount ||

      b.ownerUid !== uid ||
      b.mode !== "live" ||
      b.status !== "paid" ||
      b.reviewId !== id ||
      b.approvedReceipt !== o.receipt ||
      b.paymentReference !== p.reference ||
      b.amount !== o.amount ||

      i.owner !== uid ||
      i.reviewId !== id ||
      i.project !== o.project ||
      i.paymentReference !== p.reference ||
      i.total !== o.amount ||
      i.currency !== "ZAR" ||
      i.number !== row.get("invoice.number") ||

      invoice.ref.path !==
        row.get("invoice.path")
    ) {
      return "held" as const;
    }

    const now = Date.now();

    const expiresAt =
      now + 7 * 24 * 60 * 60 * 1000;

    tx.create(
      db.doc(
        "coreWebsiteInvitations/" + key
      ),
      {
        owner: uid,
        email,
        reviewId: id,
        project: o.project,
        job: o.job,
        paymentDigest: p.digest,
        state: "active",
        createdAt: now,
        expiresAt
      }
    );

    tx.update(ref, {
      invitation: {
        state: "ready",
        id: key,
        issuedAt: now,
        expiresAt
      },

      updated: now
    });

    return "issued" as const;
  });
}

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;

  if (
    !secret ||
    req.headers.get("authorization") !==
      "Bearer " + secret
  ) {
    return new Response(null, {
      status: 401
    });
  }

  if (
    process.env.WEBSITE_PURCHASE_MAIL_ENABLED !==
    "true"
  ) {
    return Response.json({
      disabled: true
    });
  }

  try {
    const db = database();

    const cursor = db.doc(
      "coreServiceState/websiteInvitationCursor"
    );

    const after = (
      await cursor.get()
    ).get("after");

    let query = db
      .collection("coreWebsiteHandovers")
      .where(
        "invitation.state",
        "==",
        "pending"
      )
      .orderBy(FieldPath.documentId());

    if (after) {
      query = query.startAfter(after);
    }

    const page = await query
      .limit(5)
      .get();

    const counts = {
      issued: 0,
      waiting: 0,
      held: 0,
      errors: 0
    };

    for (const row of page.docs) {
      try {
        counts[
          await issue(db, row.id)
        ]++;
      } catch {
        counts.errors++;

        console.warn(
          "Website invitation needs review",
          row.id
        );
      }
    }

    await cursor.set({
      after:
        page.size === 5
          ? page.docs[4].id
          : "",

      updated: Date.now()
    });

    return Response.json(counts, {
      status: counts.errors ? 503 : 200
    });
  } catch {
    return Response.json(
      {
        error: "Invitation queue unavailable."
      },
      {
        status: 503
      }
    );
  }
}
