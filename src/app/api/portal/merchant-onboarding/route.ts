import {
  randomUUID
} from "node:crypto";

import {
  identity
} from "@/lib/identity";

import {
  safeId
} from "@/lib/projectFinance";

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
  protect,
  usable
} from "@/lib/merchantProvider";

/* ==========================================
   STOCKAI-PRO
   MERCHANT PAYSTACK ONBOARDING
   ========================================== */

export async function POST(
  req: Request
) {
  try {
    const user = await identity(req);

    if (user?.role !== "customer") {
      throw new AccessDenied();
    }

    const {
      db,
      uid
    } = user;

    const {
      project,
      key,
      version,
      confirm
    } = await readJson(
      req,
      2048
    );

    /* ======================================
       VALIDATE MERCHANT CREDENTIALS
       ====================================== */

    if (
      !safeId(project) ||

      confirm !== true ||

      typeof key !== "string" ||

      !process.env.PAYSTACK_SECRET_KEY ||

      !usable(key) ||

      !key.startsWith("sk_live_")
    ) {
      throw new Blocked(
        "Use your own live Paystack secret key."
      );
    }

    /* ======================================
       IDENTIFY MERCHANT AND PROJECT
       ====================================== */

    const code = fingerprint(
      JSON.stringify([
        uid,
        project
      ])
    );

    const ref = db.doc(
      "shopMerchantConnections/" + code
    );

    const secret = db.doc(
      "shopMerchantSecrets/" + code
    );

    /* ======================================
       VERIFY MERCHANT AUTHORISATION
       ====================================== */

    const check = async (
      tx: FirebaseFirestore.Transaction
    ) => {
      const {
        root
      } = await productionAccess(
        db,

        tx,

        uid,

        uid,

        project,

        "write",

        "shop"
      );

      const [
        row,
        control
      ] = await tx.getAll(
        ref,

        db.doc(
          "settings/shopOnboarding"
        )
      );

      /* VERIFY ADMIN ACTIVATION SWITCH */

      if (
        control.get("enabled") !== true
      ) {
        throw new Blocked(
          "New merchant setup is paused.",
          409
        );
      }

      /* PREVENT UNAUTHORISED ACCOUNT CHANGES */

      if (
        (
          row.get("version") ?? ""
        ) !== version ||

        row.get("enabled") === true
      ) {
        throw new Blocked(
          "Pause payments and refresh before changing accounts.",
          409
        );
      }

      /* PRESERVE SERVER-MANAGED CONNECTIONS */

      if (
        process.env[
          "SHOP_PAYSTACK_" + code
        ]
      ) {
        throw new Blocked(
          "This shop uses a server-managed key. Contact support.",
          409
        );
      }

      return root;
    };

    await db.runTransaction(check);

    /* ======================================
       ENCRYPT MERCHANT CREDENTIALS
       ====================================== */

    const encrypted = protect(
      code,
      key
    );

    /* ======================================
       VERIFY PAYSTACK API ACCESS
       ====================================== */

    const response = await fetch(
      "https://api.paystack.co/transaction?perPage=1",

      {
        headers: {
          Authorization:
            "Bearer " + key
        },

        cache:
          "no-store",

        redirect:
          "error",

        signal:
          AbortSignal.timeout(8000)
      }
    );

    if (
      !response.ok ||

      (await response.json()).status !== true
    ) {
      throw new Blocked(
        "Paystack could not verify access.",
        409
      );
    }

    /* ======================================
       SAVE VERIFIED MERCHANT CONNECTION
       ====================================== */

    await db.runTransaction(
      async (tx) => {
        const root = await check(tx);

        /* VERIFY OUTSTANDING PAYMENTS */

        const outstanding = await tx.get(
          db
            .collection(
              "shopPaymentReferences"
            )
            .where(
              "code",
              "==",
              code
            )
            .where(
              "reconcileAt",
              ">",
              0
            )
            .limit(1)
        );

        if (!outstanding.empty) {
          throw new Blocked(
            "Resolve pending payments before changing the key.",
            409
          );
        }

        const updatedAt = Date.now();

        /* STORE ENCRYPTED PAYMENT KEY */

        tx.set(
          secret,

          {
            encrypted,

            updatedAt
          }
        );

        /* REQUIRE EXPLICIT MERCHANT ACTIVATION */

        tx.set(
          ref,

          {
            owner:
              uid,

            project,

            enabled:
              false,

            direct:
              false,

            mode:
              "live",

            version:
              randomUUID(),

            updatedAt
          }
        );

        /* RECORD MERCHANT CONNECTION EVENT */

        tx.create(
          root
            .collection("auditEvents")
            .doc(),

          {
            actor:
              uid,

            action:
              "merchant_key_connected",

            createdAt:
              new Date(),

            target:
              ref.path
          }
        );
      }
    );

    return Response.json({
      ok: true
    });
  } catch (e) {
    return Response.json(
      {
        message:
          e instanceof Blocked
            ? e.message
            : "Unable to save merchant connection."
      },

      {
        status:
          e instanceof Blocked
            ? e.status
            : e instanceof AccessDenied
              ? 403
              : 503
      }
    );
  }
}
