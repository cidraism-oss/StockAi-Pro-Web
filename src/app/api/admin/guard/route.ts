import {
  identity
} from "@/lib/identity";

import {
  defaults,
  inspect,
  normal,
  type Rule
} from "@/lib/buildGuard";

const send = (
  data: unknown,
  status = 200
) =>
  Response.json(data, {
    status,

    headers: {
      "Cache-Control":
        "private, no-store"
    }
  });

async function handle(
  req: Request
) {
  try {
    const u =
      await identity(req);

    if (
      u?.role !== "admin" ||
      !process.env.STOCKAI_OWNER_UID ||
      u.uid !==
        process.env.STOCKAI_OWNER_UID
    ) {
      return send(
        {
          error: "Owner only."
        },
        403
      );
    }

    const ref = u.db.doc(
      "settings/buildGuard"
    );

    const audit = u.db.collection(
      "coreGuardAudit"
    );

    if (req.method === "GET") {
      const [
        doc,
        changes,
        events
      ] = await Promise.all([
        ref.get(),

        audit
          .orderBy("at", "desc")
          .limit(20)
          .get(),

        u.db.collection(
          "coreGuardEvents"
        )
          .orderBy("at", "desc")
          .limit(30)
          .get()
      ]);

      return send({
        defaults,

        version:
          doc.get("version") ?? 0,

        rules:
          doc.get("rules") ?? [],

        changes:
          changes.docs.map(
            d => d.data()
          ),

        events:
          events.docs.map(
            d => d.data()
          )
      });
    }

    const b = await req
      .json()
      .catch(() => null);

    if (
      !Number.isSafeInteger(
        b?.version
      )
    ) {
      return send(
        {
          error: "Invalid version."
        },
        400
      );
    }

    return await u.db.runTransaction(
      async tx => {
        const doc =
          await tx.get(ref);

        if (
          (
            doc.get("version") ?? 0
          ) !== b.version
        ) {
          return send(
            {
              error:
                "Reload the latest rules."
            },
            409
          );
        }

        const rules: Rule[] =
          doc.get("rules") ?? [];

        const phrase =
          typeof b.phrase === "string"
            ? normal(b.phrase)
            : "";

        const note =
          typeof b.note === "string"
            ? b.note.trim()
            : "";

        if (b.action === "test") {
          if (
            typeof b.text !== "string" ||
            !b.text.trim() ||
            b.text.length > 3000
          ) {
            return send(
              {
                error:
                  "Enter a sample brief."
              },
              400
            );
          }

          return send(
            inspect(
              b.text,
              rules
            )
          );
        }

        if (
          ![
            "block",
            "review",
            "remove"
          ].includes(b.action) ||
          phrase.length < 3 ||
          phrase.length > 100 ||
          !note ||
          note.length > 400
        ) {
          return send(
            {
              error:
                "Use 3–100 characters and give a reason."
            },
            400
          );
        }

        const old = rules.find(
          r => r.phrase === phrase
        );

        const next = rules.filter(
          r => r.phrase !== phrase
        );

        if (
          b.action === "remove" &&
          !old
        ) {
          return send(
            {
              error: "Rule missing."
            },
            409
          );
        }

        if (b.action !== "remove") {
          next.push({
            phrase,

            action: b.action
          });
        }

        if (next.length > 250) {
          return send(
            {
              error:
                "250 custom rules maximum."
            },
            400
          );
        }

        const version =
          b.version + 1;

        tx.set(
          ref,
          {
            version,

            rules: next
          }
        );

        tx.create(
          audit.doc(),
          {
            version,

            at: Date.now(),

            actor: u.uid,

            phrase,

            previous:
              old?.action ?? "none",

            action: b.action,

            note
          }
        );

        return send({
          ok: true
        });
      }
    );
  } catch {
    return send(
      {
        error:
          "Guard unavailable. Reload before retrying."
      },
      503
    );
  }
}

export {
  handle as GET,
  handle as POST
};
