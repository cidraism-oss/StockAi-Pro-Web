import {
  registrarControls
} from "@/lib/domainsRegistrar";

import {
  postFinance
} from "@/lib/financePosting";

import {
  hash
} from "@/lib/previewAccess.mjs";

import {
  FieldPath,
  type DocumentSnapshot
} from "firebase-admin/firestore";

import {
  identity
} from "@/lib/identity";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

/* ==========================================
   STOCKAI-PRO SUPER ADMIN
   WEBSITE INTEGRATION MANAGEMENT
   ========================================== */

const states = [
  "pending",
  "customer",
  "provider",
  "development",
  "testing"
];

const valid = (
  id: unknown
): id is string =>
  typeof id === "string" &&
  /^brief-[a-f0-9]{64}$/.test(id);

/* ==========================================
   PRIVATE ADMIN RESPONSE
   ========================================== */

function reply(
  body: object,
  status = 200
) {
  return Response.json(body, {
    status,

    headers: {
      "Cache-Control":
        "private, no-store"
    }
  });
}

/* ==========================================
   PROVIDER VERIFICATION RESULT
   ========================================== */

type Check = {
  domain: string;
  checkedAt: number;
  passed: boolean;
};

/* ==========================================
   RESEND SENDER DOMAIN VERIFICATION
   ========================================== */

async function checkSender(): Promise<Check> {
  const key =
    process.env.RESEND_API_KEY?.trim();

  const from =
    process.env.RESEND_FROM?.trim() || "";

  const address =
    from.match(
      /^[^<>\r\n]*<([^<>]+)>$/
    )?.[1] || from;

  const domain = address
    .match(
      /^[^\s@,;<>]+@([a-z0-9.-]+\.[a-z]{2,})$/i
    )?.[1]
    ?.toLowerCase();

  /* VERIFY PLATFORM CONFIGURATION */

  if (
    !key ||
    !domain ||
    /[\r\n]/.test(from)
  ) {
    throw new Blocked(
      "Check the Resend key and sender address.",
      503
    );
  }

  const signal =
    AbortSignal.timeout(8000);

  const url = new URL(
    "https://api.resend.com/domains?limit=100"
  );

  /* ========================================
     RETRIEVE VERIFIED RESEND DOMAINS
     ======================================== */

  for (
    let page = 0;
    page < 5;
    page++
  ) {
    const res = await fetch(
      url,

      {
        headers: {
          Authorization:
            "Bearer " + key
        },

        signal,

        cache: "no-store",

        redirect: "error"
      }
    );

    /* VERIFY PROVIDER PERMISSIONS */

    if (
      res.status === 401 ||
      res.status === 403
    ) {
      throw new Blocked(
        "Resend did not allow domain lookup. Check the key permissions.",
        503
      );
    }

    if (!res.ok) {
      throw new Blocked(
        "Resend is unavailable. Please retry later.",
        503
      );
    }

    const data = await res.json();

    if (!Array.isArray(data.data)) {
      throw Error(
        "Invalid domain list"
      );
    }

    /* MATCH THE CONFIGURED SENDER DOMAIN */

    const match = data.data.find(
      (d: {
        name?: string;
      }) =>
        d?.name?.toLowerCase() === domain
    );

    if (match) {
      return {
        domain,

        checkedAt:
          Date.now(),

        passed:
          match.status === "verified" &&
          match.capabilities?.sending ===
            "enabled"
      };
    }

    /* NO MATCHING DOMAIN FOUND */

    if (data.has_more === false) {
      return {
        domain,

        checkedAt:
          Date.now(),

        passed: false
      };
    }

    /* RETRIEVE NEXT PROVIDER RESULT PAGE */

    const cursor =
      data.data.at(-1)?.id;

    if (
      data.has_more !== true ||
      typeof cursor !== "string" ||
      !cursor
    ) {
      break;
    }

    url.searchParams.set(
      "after",
      cursor
    );
  }

  throw new Blocked(
    "Domain lookup incomplete. Review the sender in Resend.",
    503
  );
}

/* ==========================================
   IDENTIFY PROJECT INTEGRATIONS
   ========================================== */

function describe(
  job: DocumentSnapshot,
  design: DocumentSnapshot,
  review: DocumentSnapshot
) {
  const b = job.data();

  const a = design.data();

  const scope = b?.scope;

  /* VERIFY WEBSITE PROJECT OWNERSHIP */

  if (
    !valid(job.id) ||

    b?.engine !== "website" ||

    !scope ||

    scope.mode !== "live" ||

    scope.delivery !== "demo" ||

    scope.quoteId !== job.id ||

    !scope.owner ||

    !scope.project ||

    !a ||

    a.owner !== scope.owner ||

    a.project !== scope.project ||

    a.mode !== "live" ||

    a.quoteId !== job.id ||

    a.operation !== job.id + ":design" ||

    !/^[a-f0-9]{64}$/.test(a.digest) ||

    a.design?.engine !== "website" ||

    !Array.isArray(a.design.modules)
  ) {
    return null;
  }

  /* VERIFY EXISTING REVIEW VERSION */

  const saved = review.data();

  const current =
    saved?.digest === a.digest &&

    saved?.owner === scope.owner &&

    saved?.project === scope.project;

  const services: {
    id: string;
    title: string;
    setup: string;
    state: string;
  }[] = [];

  /* ========================================
     IDENTIFY EXTERNAL WEBSITE SERVICES
     ======================================== */

  for (
    const item of a.design.modules
  ) {
    if (
      item?.kind !== "External service" ||

      typeof item.id !== "string" ||

      !/^[a-z][a-z0-9_]{0,63}$/.test(
        item.id
      ) ||

      services.some(
        s => s.id === item.id
      )
    ) {
      continue;
    }

    const integration =
      Array.isArray(
        a.design.integrations
      )
        ? a.design.integrations.find(
            (i: {
              id: string;
            }) => i?.id === item.id
          )
        : undefined;

    const state = current
      ? saved?.states?.[item.id]
      : undefined;

    services.push({
      id: item.id,

      title: String(
        item.title || item.id
      ).slice(0, 100),

      setup: String(
        integration?.setup ||
        "Confirm provider and project requirements."
      ).slice(0, 300),

      state: states.includes(state)
        ? state
        : "pending"
    });
  }

  if (!services.length) {
    return null;
  }

  /* ========================================
     RETRIEVE PREVIOUS SENDER VERIFICATION
     ======================================== */

  const last = current
    ? saved?.senderCheck
    : null;

  const senderCheck: Check | null =
    last &&

    typeof last.domain === "string" &&

    typeof last.passed === "boolean" &&

    Number.isSafeInteger(last.checkedAt)

      ? {
          domain: last.domain,

          checkedAt: last.checkedAt,

          passed: last.passed
        }

      : null;

  return {
    job: job.id,

    project: scope.project,

    digest: a.digest,

    status: b.status || "unknown",

    senderCheck,

    version: current
      ? saved?.version ?? 0
      : 0,

    services
  };
}

/* ==========================================
   SUPER ADMIN REQUEST HANDLER
   ========================================== */

async function handle(req: Request) {
  try {
    const user = await identity(req);

    /* OWNER-ONLY ACCESS */

    if (
      user?.role !== "admin" ||

      !process.env.STOCKAI_OWNER_UID ||

      user.uid !==
        process.env.STOCKAI_OWNER_UID
    ) {
      return reply(
        {
          error:
            "Owner access required."
        },
        403
      );
    }

    /* ======================================
       MERCHANT PAYSTACK ONBOARDING
       ====================================== */

    if (
      new URL(req.url)
        .searchParams.get("section") ===
        "merchants"
    ) {
      const ref = user.db.doc(
        "settings/shopOnboarding"
      );

      const ready =
        /^[a-f0-9]{64}$/i.test(
          process.env.SHOP_KEY_ENCRYPTION_SECRET ??
          ""
        ) &&

        !!process.env.PAYSTACK_SECRET_KEY &&

        !!process.env.RESEND_API_KEY &&

        !!process.env.RESEND_FROM &&

        /^https:\/\/[a-z0-9.-]+\/?$/i.test(
          process.env.STOCKAI_PAYMENT_ORIGIN ??
          ""
        );

      if (req.method === "GET") {
        return reply({
          enabled:
            (await ref.get())
              .get("enabled") === true,

          ready
        });
      }

      const {
        enabled
      } = await readJson(
        req,
        512
      );

      if (
        typeof enabled !== "boolean" ||

        (enabled && !ready)
      ) {
        throw new Blocked(
          "Configure merchant key storage, platform payment key, mail and HTTPS origin first.",
          409
        );
      }

      await ref.set({
        enabled,

        updatedAt:
          Date.now(),

        updatedBy:
          user.uid
      });

      return reply({
        enabled,
        ready
      });
    }

    /* ======================================
       DOMAIN REGISTRAR MANAGEMENT
       ====================================== */

    if (
      new URL(req.url)
        .searchParams.get("section") ===
        "registrar"
    ) {
      return reply(
        await registrarControls(
          user.db,

          user.uid,

          req
        )
      );
    }

    /* ======================================
       WEBSITE FINANCIAL RECEIPTS
       ====================================== */

    if (
      new URL(req.url)
        .searchParams.get("section") ===
        "receipts"
    ) {
      const {
        db,
        uid
      } = user;

      const events = db.collection(
        "financeBooks/stockai/verifiedEvents"
      );

      /* RETRIEVE PENDING WEBSITE PAYMENTS */

      if (req.method === "GET") {
        const rows = await events
          .where(
            "reviewStatus",
            "==",
            "pending"
          )
          .where(
            "product",
            "==",
            "website"
          )
          .limit(50)
          .get();

        return reply({
          rows: rows.docs.map(doc => {
            const {
              invoiceNumber,
              reference,
              cents,
              vatCents,
              taxMode,
              at,
              deferred
            } = doc.data();

            return {
              id: doc.id,

              invoiceNumber,

              reference,

              cents,

              vatCents,

              taxMode,

              at,

              deferred
            };
          })
        });
      }

      /* VERIFY OWNER POSTING INSTRUCTION */

      const body = await readJson(
        req,
        4096
      );

      if (
        !/^website-[a-f0-9]{64}$/.test(
          body.id
        ) ||

        typeof body.deferred !==
          "boolean" ||

        body.confirm !== true
      ) {
        throw new Blocked(
          "Review the invoice and choose a posting option."
        );
      }

      const ref = events.doc(
        body.id
      );

      /* RECONCILE THE VERIFIED PAYMENT */

      await db.runTransaction(
        async tx => {
          const e = (
            await tx.get(ref)
          ).data();

          if (
            !e ||

            e.reviewStatus !== "pending" ||

            e.product !== "website" ||

            e.provider !== "paystack" ||

            e.kind !== "charge" ||

            e.mode !== "live" ||

            e.currency !== "ZAR" ||

            e.status !== "success" ||

            !e.verified ||

            !valid(e.agreementId) ||

            !/^coreWebsiteInvoices\/[a-f0-9]{64}$/.test(
              e.invoicePath
            ) ||

            body.id !==
              "website-" +
              hash(e.reference) ||

            [
              "invoiceNumber",
              "reference",
              "cents",
              "vatCents",
              "taxMode",
              "at"
            ].some(
              k => body[k] !== e[k]
            ) ||

            (
              e.taxReviewed &&
              e.deferred !== body.deferred
            )
          ) {
            throw new Blocked(
              "Reload and check the payment details.",
              409
            );
          }

          /* VERIFY ORIGINAL INVOICE AND PAYMENT */

          const [
            invoice,
            payment
          ] = await tx.getAll(
            db.doc(e.invoicePath),

            db.doc(
              "coreWebsitePayments/" +
              e.agreementId
            )
          );

          if (
            invoice.get("financeEventId") !==
              ref.id ||

            invoice.get("number") !==
              e.invoiceNumber ||

            invoice.get("paymentReference") !==
              e.reference ||

            invoice.get("total") !==
              e.cents ||

            invoice.get("taxMode") !==
              e.taxMode ||

            (invoice.get("vat") ?? 0) !==
              e.vatCents ||

            invoice.get("paidAt") !==
              e.at ||

            payment
              .get("verifiedAt")
              ?.toMillis() !== e.at ||

            payment.get("state") !==
              "verified" ||

            payment.get("mode") !==
              "live" ||

            payment.get("reference") !==
              e.reference ||

            payment.get("amount") !==
              e.cents ||

            payment.get("uid") !==
              invoice.get("owner")
          ) {
            throw new Blocked(
              "Invoice and payment require reconciliation.",
              409
            );
          }

          /* SAVE OWNER ACCOUNTING APPROVAL */

          if (!e.taxReviewed) {
            tx.update(ref, {
              taxReviewed: true,

              reviewedBy: uid,

              reviewedAt:
                Date.now(),

              deferred:
                body.deferred
            });
          }
        }
      );

      /* POST VERIFIED FINANCIAL EVENT */

      const result = await postFinance(
        db,
        ref.id
      );

      await ref.update({
        reviewStatus: "posted",

        postedAt:
          Date.now()
      });

      return reply({
        status: result.status
      });
    }

    /* ======================================
       EXISTING WEBSITE INTEGRATION REVIEWS
       ====================================== */

    const jobs = user.db.collection(
      "coreBuildJobs"
    );

    const reviews = user.db.collection(
      "coreWebsiteIntegrationReviews"
    );

    /* ======================================
       RETRIEVE WEBSITE INTEGRATION QUEUE
       ====================================== */

    if (req.method === "GET") {
      const after = new URL(
        req.url
      ).searchParams.get("after");

      if (
        after &&

        (
          after.includes("/") ||

          after.length > 1500 ||

          /^\.{1,2}$/.test(after)
        )
      ) {
        return reply(
          {
            error: "Invalid page."
          },
          400
        );
      }

      let query = jobs
        .where(
          "engine",
          "==",
          "website"
        )
        .orderBy(
          FieldPath.documentId()
        );

      if (after) {
        query = query.startAfter(after);
      }

      /* LIMIT DATABASE READS PER REQUEST */

      const page = await query
        .select(
          "engine",
          "scope",
          "status"
        )
        .limit(13)
        .get();

      const rows = page.docs
        .slice(0, 12)
        .filter(
          row =>
            valid(row.id) &&

            row.get("scope.mode") ===
              "live" &&

            row.get("scope.delivery") ===
              "demo"
        );

      /* RETRIEVE CUSTOMER ARCHITECTURES */

      const records = rows.length
        ? await user.db.getAll(
            ...rows.flatMap(
              row => [
                row.ref
                  .collection("artifacts")
                  .doc("architecture-v1"),

                reviews.doc(row.id)
              ]
            )
          )
        : [];

      const items = rows
        .map(
          (row, i) =>
            describe(
              row,

              records[i * 2],

              records[i * 2 + 1]
            )
        )
        .filter(Boolean);

      return reply({
        items,

        next:
          page.size > 12
            ? page.docs[11].id
            : ""
      });
    }

    /* ======================================
       UPDATE OR VERIFY INTEGRATION
       ====================================== */

    const {
      job,
      digest,
      service,
      state,
      version,
      action
    } = await readJson(
      req,
      2048
    );

    const checking =
      action === "checkSender";

    if (
      !valid(job) ||

      typeof service !== "string" ||

      (
        checking
          ? service !== "email"

          : action !== undefined ||
            !states.includes(state)
      ) ||

      !Number.isSafeInteger(version) ||

      version < 0
    ) {
      throw new Blocked(
        "Invalid review."
      );
    }

    const ref = jobs.doc(job);

    const target = reviews.doc(job);

    let check: Check | null = null;

    /* ======================================
       VERIFY EMAIL PROVIDER CONNECTION
       ====================================== */

    if (checking) {
      const [
        build,
        design,
        prior
      ] = await user.db.getAll(
        ref,

        ref
          .collection("artifacts")
          .doc("architecture-v1"),

        target
      );

      const item = describe(
        build,

        design,

        prior
      );

      if (
        !item ||

        item.digest !== digest ||

        item.version !== version ||

        !item.services.some(
          s => s.id === "email"
        )
      ) {
        throw new Blocked(
          "Refresh the project before checking email.",
          409
        );
      }

      /* CALL PROVIDER OUTSIDE TRANSACTION */

      check = await checkSender();
    }

    /* ======================================
       SAVE INTEGRATION REVIEW
       ====================================== */

    const result =
      await user.db.runTransaction(
        async tx => {
          const [
            build,
            design,
            prior
          ] = await tx.getAll(
            ref,

            ref
              .collection("artifacts")
              .doc("architecture-v1"),

            target
          );

          const item = describe(
            build,

            design,

            prior
          );

          /* PREVENT STALE REVIEW UPDATES */

          if (
            !item ||

            item.digest !== digest ||

            item.version !== version
          ) {
            throw new Blocked(
              "The design or review changed. Refresh before saving.",
              409
            );
          }

          /* VERIFY SERVICE BELONGS TO PROJECT */

          const selected =
            item.services.find(
              s => s.id === service
            );

          if (!selected) {
            throw new Blocked(
              "Service is outside this design.",
              400
            );
          }

          /* ==================================
             APPLY PROVIDER VERIFICATION
             ================================== */

          if (check) {
            item.senderCheck = check;

            if (
              [
                "pending",
                "provider",
                "testing"
              ].includes(
                selected.state
              )
            ) {
              selected.state =
                check.passed
                  ? "testing"
                  : "provider";
            }

          } else {
            selected.state = state;
          }

          item.version++;

          /* ==================================
             SAVE PROJECT REVIEW INFORMATION
             ================================== */

          tx.set(
            target,

            {
              job,

              project:
                item.project,

              owner:
                build.get("scope.owner"),

              digest,

              version:
                item.version,

              updatedAt:
                Date.now(),

              updatedBy:
                user.uid,

              senderCheck:
                item.senderCheck,

              states: Object.fromEntries(
                item.services.map(
                  s => [
                    s.id,
                    s.state
                  ]
                )
              )
            }
          );

          return item;
        }
      );

    return reply({
      item: result
    });

  } catch (error) {
    if (error instanceof Blocked) {
      return reply(
        {
          error:
            error.message
        },

        error.status
      );
    }

    return reply(
      {
        error:
          "Integration reviews unavailable. Please retry."
      },

      503
    );
  }
}

/* ==========================================
   AVAILABLE ADMIN OPERATIONS
   ========================================== */

export const GET = handle;

export const POST = handle;
