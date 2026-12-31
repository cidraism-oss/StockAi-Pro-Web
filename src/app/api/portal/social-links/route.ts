import {
  randomUUID
} from "node:crypto";

import {
  FieldValue
} from "firebase-admin/firestore";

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
  readJson,
  Blocked
} from "@/lib/uploadShield";

import {
  cleanLinks,
  keys
} from "@/lib/socialLinks";

const reply = (
  data: object,
  status = 200
) =>
  Response.json(
    data,
    {
      status,

      headers: {
        "Cache-Control":
          "private, no-store"
      }
    }
  );

export async function POST(req: Request) {
  try {
    const user = await identity(req);

    if (user?.role !== "customer") {
      throw new AccessDenied();
    }

    const {
      uid,
      db
    } = user;

    const {
      project,
      action,
      version,
      links
    } = await readJson(
      req,
      8192
    );

    if (
      !safeId(project) ||

      ![
        "read",
        "save"
      ].includes(action)
    ) {
      throw new Blocked(
        "Invalid website."
      );
    }

    const result = await db.runTransaction(
      async (tx) => {
        const {
          root
        } = await productionAccess(
          db,

          tx,

          uid,

          uid,

          project,

          "settings",

          "ai"
        );

        const ref = root
          .collection("_system")
          .doc("social-v1");

        const row =
          await tx.get(ref);

        const current =
          row.get("version") ?? "";

        if (action === "read") {
          return {
            version:
              current,

            links:
              row.get("links") ??
              Object.fromEntries(
                keys.map(
                  (k) => [
                    k,
                    {
                      url: "",
                      enabled: false
                    }
                  ]
                )
              )
          };
        }

        if (version !== current) {
          throw new Blocked(
            "Settings changed. Reload your website.",
            409
          );
        }

        let clean;

        try {
          clean = cleanLinks(links);
        } catch {
          throw new Blocked(
            "Use direct HTTPS profile URLs without tracking parameters. WhatsApp uses https://wa.me/ followed by the international number."
          );
        }

        const next =
          randomUUID();

        const now =
          FieldValue.serverTimestamp();

        tx.set(
          ref,
          {
            version:
              next,

            links:
              clean,

            updatedAt:
              now
          }
        );

        tx.create(
          root
            .collection("auditEvents")
            .doc(),

          {
            actor:
              uid,

            action:
              "social_links_updated",

            target:
              ref.path,

            createdAt:
              now
          }
        );

        return {
          version:
            next,

          links:
            clean
        };
      }
    );

    return reply(result);
  } catch (e) {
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
          "Unable to access website settings."
      },

      e instanceof AccessDenied
        ? 403
        : 503
    );
  }
}
