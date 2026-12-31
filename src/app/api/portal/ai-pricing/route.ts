import {
  identity
} from "@/lib/identity";

import {
  ceiling,
  defaults,
  validate
} from "@/lib/chatPricing";

import {
  routes
} from "@/lib/aiProviders";

/* ==========================================
   STOCKAI-PRO AI PRICING MANAGEMENT
   ========================================== */

const send = (
  body: object,
  status = 200
) =>
  Response.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store"
    }
  });

async function handle(req: Request) {
  try {
    const u = await identity(req);

    const owner =
      u?.role === "admin" &&
      !!process.env.STOCKAI_OWNER_UID &&
      u.uid === process.env.STOCKAI_OWNER_UID;

    if (
      !u ||
      (
        !owner &&
        (
          u.role !== "customer" ||
          req.method !== "GET"
        )
      )
    ) {
      return send({
        error: "Access denied."
      }, 403);
    }

    const ref =
      u.db.doc("settings/chatPricing");

    const audit =
      ref.collection("history");

    /* ======================================
       RETRIEVE CURRENT PRICING
       ====================================== */

    if (req.method === "GET") {
      const p = validate(
        (await ref.get()).data() ?? defaults
      );

      let available = false;

      try {
        available =
          p.enabled &&
          process.env.CORE_ASSISTANT_LIVE === "true" &&
          u.uid !== process.env.CORE_TEST_CUSTOMER_UID &&

          routes("plan", true).some(
            r => r.provider === "openai"
          );
      } catch {
        available = false;
      }

      const quote = {
        available,
        version: p.version,
        markup: p.markup,

        maximum: ceiling(
          p.provider,
          p.markup
        )
      };

      if (!owner) {
        return send(quote);
      }

      const changes = await audit
        .orderBy("version", "desc")
        .limit(10)
        .get();

      return send({
        ...quote,
        settings: p,

        history: changes.docs.map(
          d => d.data()
        )
      });
    }

    /* ======================================
       SUPER ADMIN PRICING UPDATE
       ====================================== */

    const b = await req.json()
      .catch(() => null);

    const reason =
      typeof b?.reason === "string"
        ? b.reason.trim()
        : "";

    if (
      !reason ||
      reason.length > 500
    ) {
      return send({
        error: "Enter a reason."
      }, 400);
    }

    if (
      !Number.isSafeInteger(b.version) ||
      b.version < 0
    ) {
      return send({
        error: "Invalid pricing version."
      }, 400);
    }

    let next: ReturnType<typeof validate>;

    try {
      next = validate({
        ...b,
        version: b.version + 1
      });
    } catch {
      return send({
        error: "Check limits and markup coverage."
      }, 400);
    }

    /* ======================================
       SAVE VERSIONED PRICING AND AUDIT LOG
       ====================================== */

    const saved =
      await u.db.runTransaction(
        async tx => {
          const previous = validate(
            (await tx.get(ref)).data() ?? defaults
          );

          if (previous.version !== b.version) {
            return false;
          }

          tx.set(ref, next);

          tx.create(
            audit.doc(String(next.version)),
            {
              ...next,
              previous,
              reason,
              actor: u.uid,
              at: Date.now(),

              maximum: ceiling(
                next.provider,
                next.markup
              )
            }
          );

          return true;
        }
      );

    return saved
      ? send({
          saved,
          version: next.version
        })
      : send({
          error: "Settings changed. Reload before saving."
        }, 409);
  } catch {
    return send({
      error: "Pricing unavailable."
    }, 503);
  }
}

export {
  handle as GET,
  handle as POST
};
