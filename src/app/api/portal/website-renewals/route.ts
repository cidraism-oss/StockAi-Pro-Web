import {
  FieldPath
} from "firebase-admin/firestore";

import {
  identity
} from "@/lib/identity";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

import {
  AccessDenied
} from "@/lib/productionAccess";

import {
  renewalCheckout
} from "@/lib/renewalCheckout";

import {
  settleRenewal
} from "@/lib/renewalSettlement";

export const runtime = "nodejs";

export const dynamic = "force-dynamic";

/* ==========================================
   STOCKAI-PRO CUSTOMER RENEWAL API
   ========================================== */

const reply = (
  v: object,
  status = 200
) =>
  Response.json(
    v,

    {
      status,

      headers: {
        "Cache-Control":
          "private, no-store"
      }
    }
  );

/* ==========================================
   AUTHENTICATED SUBSCRIPTION ACCESS
   ========================================== */

async function handle(
  req: Request,

  post: boolean
) {
  try {
    const site = req.headers.get(
      "sec-fetch-site"
    );

    if (
      site &&
      site !== "same-origin"
    ) {
      return reply({}, 403);
    }

    const u = await identity(req);

    if (
      u?.role !== "customer" ||
      !u.email
    ) {
      return reply({}, 403);
    }

    const {
      uid,
      email,
      db
    } = u;

    /* ======================================
       DISPLAY CUSTOMER SUBSCRIPTIONS
       ====================================== */

    if (!post) {
      const cursor = new URL(
        req.url
      ).searchParams.get("after");

      let q = db
        .collection(
          "coreWebsiteRenewals"
        )
        .where(
          "owner",
          "==",
          uid
        )
        .orderBy(
          FieldPath.documentId()
        );

      if (cursor !== null) {
        if (
          !/^[a-f0-9]{64}$/.test(cursor)
        ) {
          return reply({}, 400);
        }

        q = q.startAfter(cursor);
      }

      const [
        page,
        cfg
      ] = await Promise.all([
        q.limit(21).get(),

        db.doc(
          "settings/coreEngines"
        ).get()
      ]);

      const rows =
        page.docs.slice(0, 20);

      return reply({
        more:
          page.size > 20,

        plans:
          rows.map(
            d => {
              const a = d.data();

              return {
                id:
                  d.id,

                host:
                  a.host ?? null,

                project:
                  a.project,

                monthly:
                  a.monthly,

                start:
                  a.start,

                state:
                  a.state,

                suspended:
                  a.suspended,

                invoice:
                  a.invoice ?? null,

                domain:
                  a.domain,

                enabled:
                  cfg.get(
                    "websiteRenewals"
                  ) === true &&

                  a.paused !== true
              };
            }
          )
      });
    }

    /* ======================================
       VALIDATE RENEWAL REQUEST
       ====================================== */

    const {
      invoice,
      action,
      amount,
      code,
      confirm
    } = await readJson(
      req,
      2048
    );

    if (
      typeof invoice !== "string" ||

      !/^(?:[a-f0-9]{64})-\d{4}-(0[1-9]|1[0-2])$/
        .test(invoice)
    ) {
      return reply(
        {
          message:
            "Invalid invoice."
        },

        400
      );
    }

    /* ======================================
       VERIFY EXISTING RENEWAL PAYMENT
       ====================================== */

    if (action === "verify") {
      const b = await db.doc(
        "coreWebsiteRenewalInvoices/" +
        invoice
      ).get();

      if (
        b.get("owner") !== uid
      ) {
        return reply({}, 403);
      }

      if (
        b.get("status") === "paid"
      ) {
        return reply({
          paid: true
        });
      }

      if (
        b.get("reference") !==
          "stockai-renew-" + invoice
      ) {
        return reply(
          {
            message:
              "Checkout has not started."
          },

          409
        );
      }

      await settleRenewal(
        db,

        b.get("reference")
      );

      return reply({
        paid: true
      });
    }

    /* ======================================
       REQUIRE EXPLICIT CUSTOMER CONFIRMATION
       ====================================== */

    if (
      confirm !== true ||

      (
        action !== "send" &&
        action !== "start"
      ) ||

      (
        action === "start" &&

        (
          typeof code !== "string" ||

          !/^\d{6}$/.test(code)
        )
      )
    ) {
      return reply(
        {
          message:
            "Confirm the invoice and enter a six-digit code for checkout."
        },

        400
      );
    }

    /* ======================================
       SECURE PAYMENT INITIALISATION
       ====================================== */

    return reply(
      await renewalCheckout(
        db,
        req,
        uid,
        email,
        invoice,
        amount,
        action,
        code
      )
    );
  } catch (e) {
    if (e instanceof AccessDenied) {
      return reply({}, 403);
    }

    if (e instanceof Blocked) {
      return reply(
        {
          message:
            e.message
        },

        e.status
      );
    }

    return reply(
      {
        message:
          "Result unconfirmed. Check payment status before retrying."
      },

      503
    );
  }
}

/* ==========================================
   READ CUSTOMER SUBSCRIPTIONS
   ========================================== */

export function GET(
  req: Request
) {
  return handle(
    req,
    false
  );
}

/* ==========================================
   PROCESS CUSTOMER PAYMENT REQUESTS
   ========================================== */

export function POST(
  req: Request
) {
  return handle(
    req,
    true
  );
}
