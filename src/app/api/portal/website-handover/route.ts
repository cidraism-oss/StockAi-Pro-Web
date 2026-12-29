import {
  isDeepStrictEqual as equal
} from "node:util";

import {
  identity
} from "@/lib/identity";

import {
  AccessDenied,
  checkAccount
} from "@/lib/productionAccess";

import {
  hash
} from "@/lib/previewAccess.mjs";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

/* ==========================================
   STOCKAI-PRO
   CUSTOMER WEBSITE HANDOVER SERVICE
   ========================================== */

function reply(
  data: object,
  status = 200
) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store"
    }
  });
}

/* ==========================================
   REGISTER CUSTOMER WEBSITE HANDOVER
   ========================================== */

export async function POST(req: Request) {
  try {
    const user = await identity(req);

    if (
      user?.role !== "customer" ||
      user.uid === process.env.CORE_TEST_CUSTOMER_UID
    ) {
      throw new AccessDenied();
    }

    const {
      id: job,
      confirm
    } = await readJson(req, 2048);

    if (
      typeof job !== "string" ||
      !/^brief-[a-f0-9]{64}$/.test(job) ||
      confirm !== true
    ) {
      return reply({
        error: "Invalid handover request."
      }, 400);
    }

    const {
      db,
      uid
    } = user;

    const project =
      "project-" +
      hash(JSON.stringify([
        uid,
        job,
        "live"
      ]));

    const result = await db.runTransaction(
      async (tx) => {
        await checkAccount(db, tx, uid);

        /* ==================================
           LOAD PAYMENT AND PURCHASE RECORDS
           ================================== */

        const [
          agreement,
          payment,
          purchase,
          platform,
          engines
        ] = await tx.getAll(
          db.doc("coreAgreements/" + job),

          db.doc("coreWebsitePayments/" + job),

          db.doc("appBuilderPurchases/" + project),

          db.doc("settings/platform"),

          db.doc("settings/coreEngines")
        );

        const a = agreement.data();
        const p = payment.data();

        const receipt =
          a?.approval?.receipt;

        const id = hash(
          JSON.stringify([
            "live",
            uid,
            project,
            job,
            receipt
          ])
        );

        /* ==================================
           VERIFY PURCHASE AUTHORISATION
           ================================== */

        if (
          !a ||
          !p ||
          !receipt ||

          a.approval.reviewId !== id ||

          a.owner !== uid ||

          a.terms?.id !== job ||

          a.terms.mode !== "live" ||

          a.terms.engine !== "website" ||

          a.terms.currency !== "ZAR" ||

          a.receipt?.project !== project ||

          a.paymentStatus !== "verified" ||

          p.state !== "verified" ||

          !p.verifiedAt ||

          p.uid !== uid ||

          p.id !== job ||

          p.project !== project ||

          p.mode !== "live" ||

          !p.reference ||

          p.reference !== a.paymentReference ||

          !p.digest ||

          p.digest !== a.digest ||

          !Number.isSafeInteger(p.amount) ||

          p.amount <= 0 ||

          p.amount !== a.terms.price ||

          p.amount !== a.receipt.price ||

          purchase.get("ownerUid") !== uid ||

          purchase.get("quoteId") !== job ||

          purchase.get("status") !== "paid" ||

          purchase.get("mode") !== "live" ||

          purchase.get("approvedReceipt") !== receipt ||

          purchase.get("reviewId") !== id ||

          purchase.get("amount") !== p.amount ||

          purchase.get("digest") !== p.digest ||

          purchase.get("paymentReference") !== p.reference
        ) {
          throw new AccessDenied();
        }

        /* ==================================
           VERIFY CUSTOMER EMAIL ADDRESS
           ================================== */

        if (
          p.email !== user.email.trim().toLowerCase()
        ) {
          throw new Blocked(
            "Sign in with the verified email used for payment.",
            403
          );
        }

        /* ==================================
           CHECK PLATFORM AVAILABILITY
           ================================== */

        if (
          !platform.exists ||

          platform.get("maintenance") === true ||

          engines.get("core") !== true ||

          engines.get("website") !== true
        ) {
          throw new Blocked(
            "Website handover is paused. Please try again later.",
            503
          );
        }

        const ref = db.doc(
          "coreWebsiteHandovers/" + id
        );

        /* ==================================
           LOAD WEBSITE PUBLICATION RECORDS
           ================================== */

        const [
          prior,
          review,
          domain,
          runtime,
          live,
          route,
          https,
          deployment
        ] = await tx.getAll(
          ref,

          db.doc("coreWebsiteReviews/" + id),

          db.doc("coreWebsiteDomains/" + id),

          db.doc("coreWebsiteRuntimes/" + id),

          db.doc("coreWebsiteLive/" + id),

          db.doc("coreWebsiteRouteChecks/" + id),

          db.doc("coreWebsiteHttps/" + id),

          db.doc("coreWebsiteDeployments/" + id)
        );

        const host = domain.get("host");

        /* ==================================
           VERIFY APPROVED CUSTOMER WEBSITE
           ================================== */

        if (
          review.get("state") !== "approved" ||

          review.get("mode") !== "live" ||

          review.get("owner") !== uid ||

          review.get("project") !== project ||

          review.get("job") !== job ||

          review.get("receipt") !== receipt ||

          typeof host !== "string" ||

          host.length > 240 ||

          !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host)
        ) {
          throw new AccessDenied();
        }

        const [
          claim,
          mapping,
          link
        ] = await tx.getAll(
          db.doc(
            "coreWebsiteHostnames/" + host
          ),

          db.doc(
            "coreWebsiteRoutes/" + host
          ),

          db.doc(
            "coreProductLinks/" +
            hash("website-demo-v1:" + job)
          )
        );

        const now = Date.now();

        const url =
          "https://" + host + "/";

        const b = live.get("binding");
        const t = b?.target;

        const token =
          runtime.get("token");

        const heartbeat =
          runtime.get("heartbeat");

        const current = (n: unknown) =>
          typeof n === "number" &&
          Number.isSafeInteger(n) &&
          n > now;

        /* ==================================
           FINAL LIVE WEBSITE VERIFICATION
           ================================== */

        if (
          !t ||

          t.reviewId !== id ||

          t.owner !== uid ||

          t.project !== project ||

          t.job !== job ||

          t.host !== host ||

          t.kind !== a.terms.domain ||

          !t.digest ||

          t.digest !== deployment.get("spec.digest") ||

          deployment.get("hostname") !== host ||

          b.receipt !== receipt ||

          b.paymentDigest !== p.digest ||

          !Number.isSafeInteger(b.keyVersion) ||

          b.keyVersion < 1 ||

          b.keyVersion !==
            deployment.get("expectedKeyVersion") ||

          link.get("version") !== b.keyVersion ||

          link.get("paused") !== false ||

          live.get("reviewId") !== id ||

          live.get("state") !== "live" ||

          live.get("url") !== url ||

          !current(live.get("validUntil")) ||

          runtime.get("state") !== "private_running" ||

          !current(runtime.get("leaseUntil")) ||

          !Number.isSafeInteger(heartbeat) ||

          heartbeat > now ||

          now - heartbeat >= 60000 ||

          !token ||

          b.session !== hash(token) ||

          !equal(runtime.get("plan.target"), t) ||

          route.get("state") !== "route_verified" ||

          !current(route.get("validUntil")) ||

          !equal(route.get("binding"), b) ||

          https.get("state") !== "transport_ready" ||

          !current(https.get("validUntil")) ||

          https.get("started") !== b.httpsStarted ||

          https.get("session") !== b.session ||

          !equal(https.get("target"), t) ||

          !equal(mapping.get("target"), t) ||

          mapping.get("runtimePath") !==
            runtime.ref.path ||

          [domain, claim].some(
            (row) =>
              row.get("state") !== "verified" ||

              [
                "owner",
                "project",
                "job",
                "reviewId",
                "host",
                "kind",
                "method",
                "verifiedAt"
              ].some(
                (key) =>
                  t[key] == null ||
                  row.get(key) !== t[key]
              )
          )
        ) {
          throw new Blocked(
            "We’re rechecking your website. Please try again shortly.",
            409
          );
        }

        /* ==================================
           PREPARE VERIFIED PURCHASE DETAILS
           ================================== */

        const order = {
          owner: uid,

          job,

          project,

          reviewId: id,

          receipt,

          email: p.email,

          paymentReference: p.reference,

          paymentDigest: p.digest,

          amount: p.amount,

          currency: "ZAR",

          url
        };

        /* ==================================
           PREVENT DUPLICATE HANDOVERS
           ================================== */

        if (prior.exists) {
          if (
            !equal(
              prior.get("order"),
              order
            )
          ) {
            throw new Blocked(
              "The handover details need review. Please contact support.",
              409
            );
          }
        } else {
          /* ================================
             CREATE AUTOMATED HANDOVER QUEUE
             ================================ */

          tx.create(
            ref,

            {
              order,

              paidAt: p.verifiedAt,

              createdAt: now,

              updated: now,

              state: "queued",

              attempts: 0,

              nextAttemptAt: now,

              invoice: {
                state: "pending"
              },

              invitation: {
                state: "pending"
              },

              email: {
                state: "pending",

                idempotencyKey:
                  "website-handover-" + id
              }
            }
          );
        }

        /* ==================================
           RETURN VERIFIED WEBSITE ADDRESS
           ================================== */

        return {
          accepted: true,
          url
        };
      }
    );

    return reply(result);
  } catch (error) {
    if (error instanceof AccessDenied) {
      return reply({
        error:
          "Handover unavailable for this account."
      }, 403);
    }

    if (error instanceof Blocked) {
      return reply({
        error: error.message
      }, error.status);
    }

    return reply({
      error:
        "We couldn’t confirm the handover. Please try again."
    }, 503);
  }
}
