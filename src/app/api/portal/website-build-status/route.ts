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

/* ==========================================
   STOCKAI-PRO
   CUSTOMER WEBSITE BUILD PROGRESS SERVICE
   ========================================== */

export const dynamic = "force-dynamic";

/* ==========================================
   PRIVATE CUSTOMER RESPONSE
   ========================================== */

function reply(
  data: object,
  status = 200
) {
  return Response.json(
    data,
    {
      status,

      headers: {
        "Cache-Control":
          "private, no-store"
      }
    }
  );
}

/* ==========================================
   NORMALISE FIREBASE AND NUMERIC TIMESTAMPS
   ========================================== */

function millis(
  value: unknown
): number {
  const n =
    value &&
    typeof value === "object" &&
    "toMillis" in value &&
    typeof value.toMillis === "function"
      ? value.toMillis()
      : value;

  return (
    typeof n === "number" &&
    Number.isFinite(n) &&
    n > 0
  )
    ? Math.floor(n)
    : 0;
}

/* ==========================================
   RETRIEVE CUSTOMER WEBSITE BUILD STATUS
   ========================================== */

export async function GET(req: Request) {
  try {
    /* ======================================
       VERIFY AUTHENTICATED CUSTOMER
       ====================================== */

    const user = await identity(req);

    if (user?.role !== "customer") {
      throw new AccessDenied();
    }

    const job = new URL(
      req.url
    ).searchParams.get("id");

    if (
      !job ||
      !/^brief-[a-f0-9]{64}$/.test(job)
    ) {
      return reply(
        {
          error:
            "Invalid brief reference."
        },
        400
      );
    }

    const {
      db,
      uid
    } = user;

    /* ======================================
       IDENTIFY CUSTOMER PRODUCTION PROJECT
       ====================================== */

    const project =
      "project-" +
      hash(
        JSON.stringify([
          uid,
          job,
          "live"
        ])
      );

    const result = await db.runTransaction(
      async (tx) => {
        await checkAccount(
          db,
          tx,
          uid
        );

        /* =================================
           LOAD PAYMENT AND AGREEMENT
           ================================= */

        const [
          agreement,
          payment,
          platform,
          engines
        ] = await tx.getAll(
          db.doc(
            "coreAgreements/" + job
          ),

          db.doc(
            "coreWebsitePayments/" + job
          ),

          db.doc(
            "settings/platform"
          ),

          db.doc(
            "settings/coreEngines"
          )
        );

        const a = agreement.data();

        const p = payment.data();

        const id =
          a?.approval?.reviewId;

        /* =================================
           VERIFY CUSTOMER PAYMENT
           ================================= */

        if (
          !a ||

          !p ||

          uid ===
            process.env.CORE_TEST_CUSTOMER_UID ||

          a.owner !== uid ||

          a.terms?.id !== job ||

          a.terms.mode !== "live" ||

          a.terms.engine !== "website" ||

          a.receipt?.project !== project ||

          !a.approval?.receipt ||

          typeof id !== "string" ||

          id !== hash(
            JSON.stringify([
              "live",
              uid,
              project,
              job,
              a.approval.receipt
            ])
          ) ||

          p.uid !== uid ||

          p.id !== job ||

          p.project !== project ||

          p.mode !== "live" ||

          a.paymentStatus !== "verified" ||

          p.state !== "verified" ||

          !p.reference ||

          p.reference !== a.paymentReference ||

          !p.digest ||

          p.digest !== a.digest ||

          !Number.isSafeInteger(p.amount) ||

          p.amount <= 0 ||

          p.amount !== a.terms.price ||

          p.amount !== a.receipt.price
        ) {
          throw new AccessDenied();
        }

        /* =================================
           LOAD WEBSITE ENGINE PROGRESS
           ================================= */

        const [
          review,
          purchase,
          queue,
          plan,
          candidate,
          source,
          deployment,
          domain,
          runtime,
          https,
          route,
          live,
          registration
        ] = await tx.getAll(
          db.doc(
            "coreWebsiteReviews/" + id
          ),

          db.doc(
            "appBuilderPurchases/" + project
          ),

          db.doc(
            "coreWebsitePublishQueue/" + id
          ),

          db.doc(
            "coreWebsiteConversionPlans/" + id
          ),

          db.doc(
            "coreWebsiteConversionCandidates/" + id
          ),

          db.doc(
            "coreWebsiteProductionSources/" + id
          ),

          db.doc(
            "coreWebsiteDeployments/" + id
          ),

          db.doc(
            "coreWebsiteDomains/" + id
          ),

          db.doc(
            "coreWebsiteRuntimes/" + id
          ),

          db.doc(
            "coreWebsiteHttps/" + id
          ),

          db.doc(
            "coreWebsiteRouteChecks/" + id
          ),

          db.doc(
            "coreWebsiteLive/" + id
          ),

          db.doc(
            "coreDomainRegistrations/" + job
          )
        );

        /* =================================
           VERIFY APPROVED WEBSITE VERSION
           ================================= */

        if (
          review.get("owner") !== uid ||

          review.get("project") !== project ||

          review.get("job") !== job ||

          review.get("mode") !== "live" ||

          review.get("receipt") !==
            a.approval.receipt ||

          review.get("state") !== "approved"
        ) {
          throw new AccessDenied();
        }

        const now = Date.now();

        const startedAt =
          millis(p.verifiedAt);

        const d = deployment.data();

        const r = runtime.data();

        const l = live.data();

        /* =================================
           WEBSITE PAGE TESTING STATISTICS
           ================================= */

        const total = d?.pagesExpected;

        const done = d?.pagesChecked;

        const pagesTotal =
          Number.isSafeInteger(total) &&
          total > 0
            ? total
            : null;

        const pagesChecked =
          pagesTotal &&
          Number.isSafeInteger(done) &&
          done >= 0 &&
          done <= total
            ? done
            : null;

        /* =================================
           VERIFY ENGINE AVAILABILITY
           ================================= */

        const paused =
          !platform.exists ||

          platform.get("maintenance") === true ||

          engines.get("core") !== true ||

          engines.get("website") !== true;

        const kind = a.terms.domain;

        const host = domain.get("host");

        /* =================================
           BUILD CUSTOMER PROGRESS RESPONSE
           ================================= */

        const registeredName =
          a.terms.registration?.host;

        function status(
          stage: string,
          progress: number,
          message: string,
          state = "building",
          milestone = 0,
          url: string | null = null
        ) {
          let etaSeconds:
            number | null = null;

          /* ===============================
             ESTIMATE REMAINING BUILD TIME

             Only calculate when sufficient
             processing evidence exists.
             =============================== */

          if (
            state === "building" &&

            progress >= 35 &&

            progress <= 75 &&

            startedAt > 0 &&

            milestone >= startedAt + 10000 &&

            milestone <= now
          ) {
            const duration =
              (
                (milestone - startedAt) *
                100
              ) / progress;

            const remaining =
              startedAt + duration - now;

            if (
              remaining > 0 &&
              duration <= 3600000
            ) {
              etaSeconds =
                Math.ceil(
                  remaining / 1000
                );
            }
          }

          /* ===============================
             RETURN CUSTOMER-SAFE INFORMATION
             =============================== */

          return {
            state,

            stage,

            progress,

            message,

            etaSeconds,

            registration:
              registeredName &&
              registration.get("owner") === uid
                ? {
                    host:
                      registeredName,

                    status:
                      registration.get("status"),

                    managed:
                      registration.get("managed") === true,

                    dns:
                      registration.get("dnsStatus") ?? null
                  }
                : null,

            pagesTotal,

            pagesChecked,

            startedAt:
              startedAt || null,

            checkedAt:
              now,

            url,

            firstLiveAt:
              millis(l?.firstLiveAt) || null,

            validUntil:
              state === "live"
                ? Math.min(
                    l?.validUntil,

                    r?.leaseUntil,

                    r?.heartbeat + 60000,

                    https.get("validUntil"),

                    route.get("validUntil")
                  )
                : null,

            pollAfterMs:
              state === "building"
                ? 10000
                : state === "live"
                  ? 15000
                  : 30000
          };
        }

        /* =================================
           PLATFORM MAINTENANCE
           ================================= */

        if (paused) {
          return status(
            "paused",
            0,
            "Website processing is paused.",
            "paused"
          );
        }

        /* =================================
           STAGE 1 — PAYMENT VERIFIED
           ================================= */

        if (!purchase.exists) {
          return status(
            "payment",
            5,
            "Payment confirmed. Preparing your build."
          );
        }

        /* =================================
           VERIFY PURCHASE ACTIVATION
           ================================= */

        if (
          purchase.get("ownerUid") !== uid ||

          purchase.get("reviewId") !== id ||

          purchase.get("approvedReceipt") !==
            a.approval.receipt ||

          purchase.get("status") !== "paid" ||

          purchase.get("mode") !== "live" ||

          purchase.get("amount") !== p.amount ||

          purchase.get("digest") !== p.digest ||

          purchase.get("paymentReference") !==
            p.reference
        ) {
          throw new AccessDenied();
        }

        /* =================================
           STAGE 2 — PREPARE WEBSITE RELEASE
           ================================= */

        if (!queue.exists) {
          return status(
            "release",
            10,
            "Preparing your approved website."
          );
        }

        /* =================================
           STAGE 3 — SOURCE VALIDATION
           ================================= */

        if (queue.get("status") === "held") {
          return status(
            "source_review",
            20,
            "The approved website needs review.",
            "held"
          );
        }

        if (
          queue.get("status") !==
            "production_checks_passed"
        ) {
          return queue.get("status") ===
            "production_checking"
            ? status(
                "checking",
                25,
                "Checking your approved website."
              )
            : status(
                "queued",
                15,
                "Your website is queued for checks."
              );
        }

        const checked =
          millis(queue.get("updated"));

        /* =================================
           STAGE 4 — PRODUCTION PLANNING
           ================================= */

        if (!plan.exists) {
          return status(
            "planning",
            35,
            "Preparing the production build.",
            "building",
            checked
          );
        }

        /* =================================
           IDENTIFY OUTSTANDING REQUIREMENTS
           ================================= */

        if (
          candidate.get("status") ===
            "conversion_failed" ||

          [
            "changes",
            "finance",
            "integrations",
            "missingSettings"
          ].some(
            (key) => plan.get(key)?.length
          )
        ) {
          return status(
            "requirements",
            40,
            "Your website needs additional setup.",
            "held"
          );
        }

        /* =================================
           STAGE 5 — WEBSITE CONVERSION
           ================================= */

        if (!source.exists) {
          return status(
            "converting",
            40,
            "Creating the production version.",
            "building",
            millis(plan.get("createdAt"))
          );
        }

        /* =================================
           STAGE 6 — PRODUCTION TESTING
           ================================= */

        if (source.get("status") === "held") {
          return status(
            "production_review",
            50,
            "The production build needs review.",
            "held"
          );
        }

        if (
          source.get("status") !==
            "converted_checks_passed"
        ) {
          return status(
            "testing",
            50,
            "Testing the production version.",
            "building",
            millis(source.get("createdAt"))
          );
        }

        /* =================================
           STAGE 7 — HOSTING PREPARATION
           ================================= */

        if (!d) {
          return status(
            "deployment",
            65,
            "Preparing hosting.",
            "building",
            millis(source.get("updated"))
          );
        }

        /* =================================
           VERIFY PRODUCTION DEPLOYMENT
           ================================= */

        if (
          d.spec?.owner !== uid ||

          d.spec.project !== project ||

          d.spec.job !== job ||

          d.spec.reviewId !== id ||

          d.spec.digest !== source.get("digest")
        ) {
          throw new AccessDenied();
        }

        if (d.status === "held") {
          return status(
            "hosting_review",
            70,
            "Hosting needs review.",
            "held"
          );
        }

        /* =================================
           STAGE 8 — HOSTING VALIDATION
           ================================= */

        if (
          [
            "awaiting_hosting",
            "hosting_checking"
          ].includes(d.status)
        ) {
          return status(
            "hosting",
            70,
            "Checking your website on the hosting server.",
            "building",
            millis(d.createdAt)
          );
        }

        /* =================================
           STAGE 9 — CUSTOMER DOMAIN
           ================================= */

        if (a.terms.registration) {
          const phase =
            registration.get("status");

          if (
            registration.get("owner") !== uid ||

            registration.get("reference") !==
              p.reference ||

            registration.get("registration.host") !==
              a.terms.registration.host ||

            (
              host &&
              host !== a.terms.registration.host
            )
          ) {
            return status(
              "registration",
              80,
              "Contact support to verify the registered address.",
              "action_required"
            );
          }

          if (
            phase === "awaiting_details"
          ) {
            return status(
              "registration",
              80,
              "Complete your registrant details to continue.",
              "action_required"
            );
          }

          if (
            phase === "review" ||
            registration.get("dnsStatus") === "review"
          ) {
            return status(
              "registration",
              80,
              "Domain setup needs support review. Please do not pay again.",
              "action_required"
            );
          }

          if (
            phase !== "registered" ||
            !host
          ) {
            return status(
              "registration",
              80,
              "Waiting for domain registration and hosting setup.",
              "waiting"
            );
          }

          if (
            registration.get("managed") &&
            domain.get("state") !== "verified"
          ) {
            return status(
              "dns",
              80,
              "Waiting for automatic DNS verification.",
              "waiting"
            );
          }
        }

        if (
          kind === "existing" &&
          !host
        ) {
          return status(
            "hostname",
            80,
            "Enter your website address to continue.",
            "action_required"
          );
        }

        if (
          domain.get("state") !== "verified"
        ) {
          return kind === "existing"
            ? status(
                "dns",
                80,
                "Waiting for your DNS verification record.",
                "waiting"
              )
            : status(
                "address",
                80,
                "Preparing your website address.",
                "waiting"
              );
        }

        /* =================================
           VERIFY CUSTOMER DOMAIN OWNERSHIP
           ================================= */

        if (
          domain.get("owner") !== uid ||

          domain.get("project") !== project ||

          domain.get("job") !== job ||

          domain.get("reviewId") !== id ||

          typeof host !== "string" ||

          !/^[a-z0-9.-]{1,240}$/.test(host) ||

          d.hostname !== host
        ) {
          throw new AccessDenied();
        }

        /* =================================
           STAGE 10 — WEBSITE SERVER
           ================================= */

        if (r?.state === "held") {
          return status(
            "runtime_review",
            85,
            "Hosting needs review.",
            "held"
          );
        }

        const target =
          r?.plan?.target;

        if (
          !r ||

          r.state !== "private_running" ||

          !r.token ||

          !(r.leaseUntil > now) ||

          !millis(r.heartbeat) ||

          r.heartbeat > now ||

          now - r.heartbeat > 60000
        ) {
          return status(
            "runtime",
            85,
            "Waiting for your website server.",
            "waiting"
          );
        }

        /* =================================
           VERIFY CURRENT HOSTING SESSION
           ================================= */

        if (
          target?.reviewId !== id ||

          target.owner !== uid ||

          target.project !== project ||

          target.job !== job ||

          target.host !== host ||

          target.digest !== d.spec.digest
        ) {
          throw new AccessDenied();
        }

        const session = hash(r.token);

        /* =================================
           STAGE 11 — SSL AND HTTPS
           ================================= */

        if (
          https.get("state") !==
            "transport_ready" ||

          https.get("session") !== session ||

          !(https.get("validUntil") > now)
        ) {
          return status(
            "https",
            90,
            "Waiting for a secure HTTPS connection.",
            "waiting"
          );
        }

        /* =================================
           STAGE 12 — EXTERNAL ROUTING
           ================================= */

        if (
          route.get("state") !==
            "route_verified" ||

          route.get("binding.session") !==
            session ||

          !(route.get("validUntil") > now)
        ) {
          return status(
            "routing",
            95,
            "Verifying your website address.",
            "waiting"
          );
        }

        /* =================================
           STAGE 13 — FINAL LIVE CONFIRMATION
           ================================= */

        const b = l?.binding;

        if (
          l?.state === "live" &&

          l.reviewId === id &&

          millis(l.validUntil) > now &&

          l.url === "https://" + host + "/" &&

          b?.session === session &&

          b.receipt === a.approval.receipt &&

          b.paymentDigest === p.digest &&

          b.keyVersion === d.expectedKeyVersion &&

          b.target?.reviewId === id &&

          b.target.host === host &&

          b.target.digest === target.digest &&

          b.httpsStarted === https.get("started") &&

          equal(
            b,
            route.get("binding")
          ) &&

          equal(
            target,
            b.target
          ) &&

          equal(
            target,
            https.get("target")
          )
        ) {
          return status(
            "live",
            100,
            "Your website is live.",
            "live",
            0,
            l.url
          );
        }

        /* =================================
           AWAIT PUBLIC VISITOR CONFIRMATION
           ================================= */

        return status(
          "availability",
          98,
          "Confirming visitor access to your website.",
          "waiting"
        );
      }
    );

    return reply(result);
  } catch (error) {
    if (error instanceof AccessDenied) {
      return reply(
        {
          error:
            "Build unavailable."
        },
        403
      );
    }

    return reply(
      {
        error:
          "Build status temporarily unavailable."
      },
      503
    );
  }
}
