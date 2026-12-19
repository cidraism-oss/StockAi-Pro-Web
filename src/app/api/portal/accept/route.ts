import { createHash } from "node:crypto";

import { identity } from "@/lib/identity";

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

import { enabled } from "@/lib/engineQueue";

const hash = (v: unknown) =>
  createHash("sha256")
    .update(JSON.stringify(v))
    .digest("hex");

const send = (
  data: object,
  status = 200
) => Response.json(data, {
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

async function handle(
  req: Request
) {
  try {
    const u = await identity(req);

    if (u?.role !== "customer") {
      return fail(
        "Customer sign-in required.",
        403
      );
    }

    const { db, uid } = u;

    const post =
      req.method === "POST";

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
      async tx => {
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

          db.collection("users").doc(uid),

          head,

          db.collection("coreQuotes").doc(id),

          agreement,

          db.collection(
            "corePricingRequests"
          ).doc(id),

          db.doc("settings/coreEngines"),

          db.doc("settings/platform"),

          rights
        );

        if (
          !profile.exists ||

          account.get("role") !==
            "customer" ||

          saved.get("customer") !== uid
        ) {
          return fail(
            "Quote unavailable.",
            403
          );
        }

        if (prior.exists) {
          if (
            prior.get("owner") !== uid ||

            (
              post &&
              prior.get("digest") !==
                body.digest
            )
          ) {
            return fail(
              "Reload the accepted quote."
            );
          }

          return send({
            receipt:
              prior.get("receipt")
          });
        }

        const version =
          latest.get("latest");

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

          saved.get("briefVersion") !==
            version ||

          saved.get(
            "briefFingerprint"
          ) !== fingerprint ||

          ticket.get("status") !==
            "priced" ||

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

        const q =
          saved.data() as Omit<
            Quote,
            "id"
          >;

        const scope =
          brief.get("scope");

        const assessment =
          ticket.get("assessment");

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

        // Verify the quotation breakdown
        // before accepting financial scope.

        const rows =
          saved.get("breakdown");

        if (
          !Array.isArray(rows) ||

          rows.length !== q.lines.length ||

          rows.some(
            (row, i) =>
              !row ||

              typeof row.id !== "string" ||

              row.label !==
                q.lines[i].label ||

              row.price !==
                q.lines[i].price ||

              row.cost !==
                q.lines[i].cost ||

              row.id === "domain"
          )
        ) {
          return fail(
            "Review quote lines."
          );
        }

        let selected:
          ReturnType<typeof quotedFinance>;

        try {
          const ids = rows.map(
            row => row.id
          );

          selected = quotedFinance(ids);

          const expected = featurePlan(
            brief.data() as Parameters<
              typeof featurePlan
            >[0]
          ).items.map(
            item => item.id
          );

          if (
            expected.some(
              key => !ids.includes(key)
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

        const prices = d
          ? d.prices
          : q.lines.map(l => l.price);

        const subtotal =
          total(prices);

        const price = d
          ? d.total
          : subtotal;

        const monthly = d
          ? d.monthly
          : q.monthly;

        if (
          !cents(price) ||

          !cents(monthly) ||

          prices.length !==
            q.lines.length ||

          !prices.length
        ) {
          return fail(
            "Check quotation amounts."
          );
        }

        // Customer intellectual property
        // and learning declaration.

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

            typeof body.share !==
              "boolean" ||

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

            quoteTime:
              saved.updateTime!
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

          return send({ state });
        }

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

        // Financial requirements are included
        // in the customer agreement digest.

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

        if (!post) {
          return send({
            ...terms,
            digest
          });
        }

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
          platform.get("maintenance") ===
          true
        ) {
          return fail(
            "Maintenance in progress.",
            503
          );
        }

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

        tx.create(
          agreement,

          {
            owner: uid,

            terms,

            receipt,

            digest,

            fingerprint,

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
  } catch {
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
