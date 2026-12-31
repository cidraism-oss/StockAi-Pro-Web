import {
  current,
  description
} from "@/lib/domainQuote";

import {
  websiteRevisionAccess
} from "@/lib/websiteRevisionAccess.mjs";

import {
  checkPreviewWorker
} from "@/lib/previewWorkerAccess";

import {
  AccessDenied
} from "@/lib/productionAccess";

import {
  createHash
} from "node:crypto";

import {
  identity
} from "@/lib/identity";

import {
  cents,
  total,
  type Quote
} from "@/lib/quotes";

import {
  prepareDemo,
  type RequestScope
} from "@/lib/coreDispatch";

import {
  featurePlan,
  quotedFinance
} from "@/lib/featurePlan";

import {
  enabled
} from "@/lib/engineQueue";

/* ==========================================
   STOCKAI CORE
   CUSTOMER QUOTATION ACCEPTANCE
   ========================================== */

const hash = (v: unknown) =>
  createHash("sha256")
    .update(JSON.stringify(v))
    .digest("hex");

const send = (
  data: object,
  status = 200
) =>
  Response.json(data, {
    status,
    headers: {
      "Cache-Control":
        "private, no-store"
    }
  });

const fail = (
  error: string,
  status = 409
) => send({ error }, status);

/* ==========================================
   QUOTATION AND AGREEMENT HANDLER
   ========================================== */

async function handle(req: Request) {
  try {
    const u = await identity(req);

    if (u?.role !== "customer") {
      return fail(
        "Customer sign-in required.",
        403
      );
    }

    const { db, uid } = u;

    const post = req.method === "POST";

    const body = post
      ? await req.json().catch(() => null)
      : null;

    const id = post
      ? body?.id
      : new URL(req.url)
          .searchParams.get("id");

    if (
      typeof id !== "string" ||
      !/^brief-[a-f0-9]{64}$/.test(id)
    ) {
      return fail(
        "Invalid quote.",
        400
      );
    }

    /* ======================================
       FIREBASE DOCUMENT REFERENCES
       ====================================== */

    const customer = db
      .collection("customers")
      .doc(uid);

    const head = customer
      .collection("interviews")
      .doc("scope");

    const agreement = db
      .collection("coreAgreements")
      .doc(id);

    const rights = db
      .collection("coreRights")
      .doc(id);

    return await db.runTransaction(
      async (tx) => {
        const [
          profile,
          account,
          latest,
          saved,
          prior,
          ticket,
          flags,
          platform,
          declaration
        ] = await tx.getAll(
          customer,

          db.collection("users")
            .doc(uid),

          head,

          db.collection("coreQuotes")
            .doc(id),

          agreement,

          db.collection("corePricingRequests")
            .doc(id),

          db.doc("settings/coreEngines"),

          db.doc("settings/platform"),

          rights
        );

        /* ====================================
           VERIFY CUSTOMER OWNERSHIP
           ==================================== */

        if (
          !profile.exists ||
          account.get("role") !== "customer" ||
          saved.get("customer") !== uid
        ) {
          return fail(
            "Quote unavailable.",
            403
          );
        }

        /* ====================================
           EXISTING AGREEMENT PROTECTION
           ==================================== */

        if (prior.exists) {
          if (
            prior.get("owner") !== uid ||
            (
              post &&
              prior.get("digest") !== body.digest
            )
          ) {
            return fail(
              "Reload the accepted quote."
            );
          }

          return send({
            receipt: prior.get("receipt")
          });
        }

        /* ====================================
           VERIFY CURRENT CONFIRMED BRIEF
           ==================================== */

        const version = latest.get("latest");

        const fingerprint =
          latest.get("fingerprint");

        if (
          !Number.isSafeInteger(version) ||
          !fingerprint ||

          id !==
            "brief-" +
              hash([
                uid,
                version,
                fingerprint
              ]) ||

          saved.get("briefVersion") !== version ||

          saved.get("briefFingerprint") !==
            fingerprint ||

          ticket.get("status") !== "priced" ||

          ticket.get("quoteId") !== id ||

          ticket.get("customer") !== uid ||

          ticket.get("fingerprint") !==
            fingerprint
        ) {
          return fail(
            "Use the latest confirmed brief and quote."
          );
        }

        const brief = await tx.get(
          head.collection("versions")
            .doc(String(version))
        );

        const q = saved.data() as Omit<
          Quote,
          "id"
        >;

        const scope = brief.get("scope");

        const assessment =
          ticket.get("assessment");

        /* ====================================
           VERIFY SCOPE AND DOMAIN
           ==================================== */

        if (
          brief.get("owner") !== uid ||

          brief.get("fingerprint") !==
            fingerprint ||

          brief.get("status") !==
            "Customer confirmed" ||

          brief.get("pending")?.length !== 0 ||

          brief.get("answers.engine") !==
            q.engine ||

          typeof scope !== "string" ||

          !scope.trim() ||

          scope.length > 12000 ||

          saved.get("currency") !== "ZAR" ||

          assessment?.verified !== true ||

          assessment.fingerprint !==
            fingerprint ||

          assessment.domain === "new" ||

          ticket.get("features")?.includes(
            "domain"
          ) ||

          (
            q.engine === "website" &&
            (
              ![
                "existing",
                "subdomain"
              ].includes(assessment.domain) ||

              !Number.isSafeInteger(
                assessment.pages
              ) ||

              assessment.pages < 1
            )
          )
        ) {
          return fail(
            "Scope or domain needs review."
          );
        }

        /* ====================================
           VERIFY QUOTATION BREAKDOWN
           ==================================== */

        const rows = saved.get("breakdown");

        if (
          !Array.isArray(rows) ||

          rows.length !== q.lines.length ||

          rows.some(
            (row, i) =>
              !row ||

              typeof row.id !== "string" ||

              row.label !== q.lines[i].label ||

              row.price !== q.lines[i].price ||

              row.cost !== q.lines[i].cost ||

              row.id === "domain"
          )
        ) {
          return fail(
            "Review quote lines."
          );
        }

        /* ====================================
           FINANCIAL MODULE REQUIREMENTS
           ==================================== */

        let selected:
          ReturnType<typeof quotedFinance>;

        try {
          const ids = rows.map(
            (row) => row.id
          );

          selected = quotedFinance(ids);

          const features = featurePlan(
            brief.data() as Parameters<
              typeof featurePlan
            >[0]
          );

          if (
            features.registrationRequested &&
            !saved.get("registration")
          ) {
            return fail(
              "Domain registration requires a revised quote."
            );
          }

          const expected = features.items.map(
            (item) => item.id
          );

          if (
            expected.some(
              (key) => !ids.includes(key)
            ) ||

            JSON.stringify(
              quotedFinance(expected)
            ) !== JSON.stringify(selected)
          ) {
            return fail(
              "Financial requirements changed. Request a revised quote."
            );
          }
        } catch {
          return fail(
            "Check the confirmed brief and financial dependencies."
          );
        }

        /* ====================================
           VERIFY QUOTATION APPROVAL
           ==================================== */

        const d = q.decision;

        if (
          !(
            q.status === "automatic" &&
            !d
          ) &&

          !(
            q.status === "approved" &&
            d &&
            process.env.STOCKAI_OWNER_UID &&
            d.actor ===
              process.env.STOCKAI_OWNER_UID
          )
        ) {
          return fail(
            "This quote is not approved."
          );
        }

        /* ====================================
           VERIFY COMMERCIAL AMOUNTS
           ==================================== */

        const prices = d
          ? d.prices
          : q.lines.map((l) => l.price);

        const registration =
          saved.get("registration");

        const index = rows.findIndex(
          row => row.id === "domainRegistration"
        );

        if (
          registration ||
          index >= 0 ||
          assessment.registration
        ) {
          try {
            const config = (
              await tx.get(
                db.doc("settings/domainRegistrar")
              )
            ).get("config");

            const rate = current(
              config,
              registration
            );

            if (
              q.engine !== "website" ||

              assessment.domain !== "existing" ||

              uid ===
                process.env.CORE_TEST_CUSTOMER_UID ||

              rows.filter(
                r => r.id === "domainRegistration"
              ).length !== 1 ||

              prices[index] !== registration.price ||

              rows[index].label !==
                description(registration) ||

              rows[index].cost !== rate.cost ||

              assessment.registration?.host !==
                registration.host
            ) {
              throw Error();
            }
          } catch {
            return fail(
              "Registration settings or rates changed. Request a revised quote."
            );
          }
        }

        const subtotal = total(prices);

        const price = d
          ? d.total
          : subtotal;

        const monthly = d
          ? d.monthly
          : q.monthly;

        if (
          !cents(price) ||

          !cents(monthly) ||

          prices.length !== q.lines.length ||

          !prices.length
        ) {
          return fail(
            "Check quotation amounts."
          );
        }

        /* ====================================
           INTELLECTUAL PROPERTY AND
           LEARNING DECLARATION
           ==================================== */

        if (!declaration.exists) {
          if (!post) {
            return send({
              declare: true,
              version
            });
          }

          const kind = body.kind;

          const detail =
            typeof body.detail === "string"
              ? body.detail.trim()
              : "";

          if (
            body.action !== "declare" ||

            body.version !== version ||

            body.confirm !== true ||

            ![
              "standard",
              "restricted",
              "exclusive"
            ].includes(kind) ||

            typeof body.share !== "boolean" ||

            detail.length > 800 ||

            (
              kind !== "standard" &&
              (!detail || body.share)
            )
          ) {
            return fail(
              "Complete the declaration.",
              400
            );
          }

          const state =
            kind === "standard"
              ? "cleared"
              : "pending";

          const record = {
            owner: uid,

            version,

            fingerprint,

            kind,

            state,

            detail,

            share:
              kind === "standard" &&
              body.share,

            base: price,

            monthly,

            fee: 0,

            at: Date.now(),

            quoteTime: saved.updateTime!
          };

          tx.create(
            rights,
            record
          );

          tx.create(
            rights.collection("events")
              .doc("declaration"),
            record
          );

          return send({
            state
          });
        }

        /* ====================================
           VERIFY EXISTING DECLARATION
           ==================================== */

        const r = declaration.data()!;

        if (
          r.owner !== uid ||

          r.version !== version ||

          r.fingerprint !== fingerprint ||

          r.monthly !== monthly ||

          !cents(r.base) ||

          !cents(r.fee)
        ) {
          return fail(
            "Review the declaration."
          );
        }

        if (
          r.state === "pending" ||
          r.state === "rejected"
        ) {
          return send(
            {
              state: r.state,
              reason: r.reason ?? ""
            },
            post ? 409 : 200
          );
        }

        const standard =
          r.kind === "standard";

        if (
          standard
            ? (
                r.state !== "cleared" ||
                r.fee !== 0
              )
            : (
                ![
                  "exclusive",
                  "restricted"
                ].includes(r.kind) ||

                r.state !== "approved" ||

                !process.env.STOCKAI_OWNER_UID ||

                r.actor !==
                  process.env.STOCKAI_OWNER_UID ||

                r.share !== false ||

                !d ||

                d.at !== r.decidedAt
              )
        ) {
          return fail(
            "Owner review required."
          );
        }

        if (
          price !== total([
            r.base,
            r.fee
          ])
        ) {
          return fail(
            "Price changed. Contact support."
          );
        }

        /* ====================================
           CUSTOMER OWNERSHIP TERMS
           ==================================== */

        const rightsTerms = {
          kind: r.kind,

          detail: r.detail,

          fee: r.fee,

          reason: r.reason ?? "",

          share:
            standard &&
            r.share === true,

          declaredAt: r.at,

          decidedAt:
            r.decidedAt ?? null
        };

        /* ====================================
           IDENTIFY TEST OR LIVE CUSTOMER
           ==================================== */

        const test =
          process.env.CORE_TEST_CUSTOMER_UID ===
          uid;

        const mode =
          test ? "test" : "live";

        const project =
          "project-" +
          hash([
            uid,
            id,
            mode
          ]);

        /* ====================================
           GENERATE CUSTOMER AGREEMENT TERMS
           ==================================== */

        const terms = {
          id,

          version,

          mode,

          engine: q.engine,

          currency: "ZAR",

          scope,

          finance: selected,

          lines: q.lines.map(
            (l, i) => ({
              label: l.label,
              price: prices[i]
            })
          ),

          price,

          monthly,

          adjustment:
            price - subtotal - r.fee,

          rights: rightsTerms,

          pages:
            assessment.pages ?? null,

          domain:
            assessment.domain ?? null,

          ...(
            registration
              ? { registration }
              : {}
          ),

          websiteTerms:
            q.engine === "website"
              ? "4 initial revisions included. R25 per page after launch."
              : ""
        };

        const digest = hash([
          terms,
          fingerprint,
          q.status,
          d?.at ?? null
        ]);

        /* ====================================
           RETURN QUOTATION FOR CUSTOMER REVIEW
           ==================================== */

        if (!post) {
          return send({
            ...terms,
            digest
          });
        }

        /* ====================================
           VERIFY CUSTOMER ACCEPTANCE
           ==================================== */

        if (
          body.action !== "accept" ||
          body.confirm !== true ||
          body.digest !== digest
        ) {
          return fail(
            "Quote changed. Review again."
          );
        }

        if (
          platform.get("maintenance") === true
        ) {
          return fail(
            "Maintenance in progress.",
            503
          );
        }

        /* ====================================
           FINAL WEBSITE APPROVAL VERIFICATION

           Applicable to live website agreements.

           The customer must have approved the
           exact current website preview before
           an agreement can be created.
           ==================================== */

        let approval;

        if (
          !test &&
          q.engine === "website"
        ) {
          const p =
            await websiteRevisionAccess(
              db,
              tx,
              id,
              uid
            );

          /* Verify current preview authority
             and quotation identity. */

          if (
            !p?.unpaid ||

            p.mode !== "live" ||

            p.project !== project ||

            p.account.get("digest") !== digest ||

            p.account.get("version") !== version ||

            body.round !== p.used ||

            selected.length
          ) {
            return fail(
              "Review and approve the current website before accepting."
            );
          }

          /* Retrieve the exact website build
             and corresponding approval record. */

          const [
            build,
            review
          ] = await tx.getAll(
            db.doc(
              "coreBuildJobs/" + id
            ),

            db.doc(
              "coreWebsiteReviews/" +
              p.reviewId
            )
          );

          /* Revalidate the original preview
             permissions, quote and ownership. */

          const access =
            await checkPreviewWorker(
              db,
              tx,
              build
            );

          const source =
            build.get("previewReceipt") ??
            build.get(
              "workflow.receipts.packageDemo"
            );

          const a = review.data();

          /* Prevent outdated, substituted or
             unapproved website versions from
             entering the agreement process. */

          if (
            access.owner !== uid ||

            access.project !== project ||

            build.get("previewDigest") !==
              digest ||

            build.get("status") !==
              "completed" ||

            source !== p.receipt ||

            !a ||

            a.state !== "approved" ||

            a.owner !== uid ||

            a.job !== id ||

            a.mode !== mode ||

            a.project !== project ||

            a.receipt !== source ||

            a.previewDigest !== digest ||

            a.previewVersion !== version ||

            a.approvedRound !== p.used ||

            !Number.isSafeInteger(
              a.createdAt
            ) ||

            a.createdAt <= 0 ||

            a.createdAt > Date.now()
          ) {
            return fail(
              "Final approval for this website is required."
            );
          }

          /* Preserve the approved website
             reference in the agreement. */

          approval = {
            reviewId: p.reviewId,

            receipt: source,

            round: p.used,

            approvedAt: a.createdAt,

            digest,

            version
          };
        }

        /* ====================================
           CUSTOMER AGREEMENT RECEIPT
           ==================================== */

        const receipt = {
          id,

          project,

          mode,

          version,

          price,

          monthly,

          finance: selected,

          rights: rightsTerms,

          acceptedAt: Date.now(),

          status: test
            ? "Test demo queued"
            : "Awaiting verified payment"
        };

        /* ====================================
           EXISTING TEST CUSTOMER DEMO FLOW
           ==================================== */

        if (test) {
          if (
            platform.get("demosPaused") ===
              true ||

            !enabled(
              flags.data() ?? {},
              q.engine
            )
          ) {
            return fail(
              "Test demos are paused for this engine."
            );
          }

          const buildBrief =
            q.engine === "website"
              ? scope +
                "\nConfirmed website: " +
                terms.pages +
                " pages, domain: " +
                terms.domain
              : scope;

          if (buildBrief.length > 12000) {
            return fail(
              "Shorten the build brief."
            );
          }

          const link: RequestScope = {
            owner: uid,

            project,

            mode: "test",

            brief: buildBrief,

            ...(
              selected.length
                ? {
                    finance: {
                      version: 1,
                      selected
                    }
                  }
                : {}
            )
          };

          const dispatch =
            await prepareDemo(
              db,
              tx,
              id,
              q,
              link,
              true
            );

          tx.create(
            db.collection(
              "coreDemoRequests"
            ).doc(id),
            link
          );

          dispatch();
        }

        /* ====================================
           SAVE VERIFIED CUSTOMER AGREEMENT

           Live payments remain unverified
           until independently confirmed.
           ==================================== */

        tx.create(
          agreement,

          {
            owner: uid,

            terms,

            receipt,

            digest,

            fingerprint,

            ...(
              approval
                ? { approval }
                : {}
            ),

            paymentStatus: test
              ? "test_only"
              : "unverified"
          }
        );

        return send({
          receipt
        });
      }
    );
  } catch (error) {
    if (error instanceof AccessDenied) {
      return fail(
        "Refresh your quote and preview."
      );
    }

    return fail(
      "Unable to confirm. Reload to check your agreement.",
      503
    );
  }
}

export {
  handle as GET,
  handle as POST
};
