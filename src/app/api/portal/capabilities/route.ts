import {
  FieldValue
} from "firebase-admin/firestore";

import {
  identity
} from "@/lib/identity";

import {
  readJson,
  Blocked
} from "@/lib/uploadShield";

import {
  AccessDenied
} from "@/lib/productionAccess";

import {
  capabilities,
  parseCapability
} from "@/lib/aiCapabilities";

import {
  capabilityAccess
} from "@/lib/capabilityAccess";

import {
  issueConfirmation,
  matchesConfirmation
} from "@/lib/actionConfirmation";

function reply(
  data: object,
  status = 200
) {
  return Response.json(
    data,
    {
      status,

      headers: {
        "Cache-Control": "private, no-store"
      }
    }
  );
}

export async function POST(
  req: Request
) {
  try {
    const user = await identity(req);

    if (user?.role !== "customer") {
      throw new AccessDenied();
    }

    const cmd = parseCapability(
      await readJson(req, 4096)
    );

    if (!cmd) {
      return reply(
        {
          error: "Invalid command."
        },
        400
      );
    }

    const {
      db,
      uid
    } = user;

    const {
      owner,
      project,
      id,
      confirmation
    } = cmd;

    const cap = capabilities[id];

    const result = await db.runTransaction(
      async tx => {
        const {
          root,
          ref,
          state,
          schemaId,
          release,
          revision
        } = await capabilityAccess(
          db,
          tx,
          uid,
          cmd
        );

        const version = state.version;

        const enabled =
          state.enabled.includes(
            cap.feature
          );

        if (cap.action === "explain") {
          return {
            status: "read",
            id,
            enabled,
            version
          };
        }

        const desired =
          id === "cart.enable";

        const pending = root
          .collection("_system")
          .doc("cart-confirmation-v1");

        const binding = {
          actor: uid,
          owner,
          project,
          id,
          release,
          schemaId,
          version,
          revision
        };

        if (confirmation) {
          const saved = await tx.get(
            pending
          );

          if (
            !matchesConfirmation(
              saved.data(),
              binding,
              confirmation,
              Date.now()
            )
          ) {
            throw new Blocked(
              "Confirmation expired or settings changed.",
              409
            );
          }
        }

        if (enabled === desired) {
          tx.delete(pending);

          return {
            status: "unchanged",
            id,
            enabled,
            version
          };
        }

        if (
          !state.enabled.includes("shop") ||
          version >= Number.MAX_SAFE_INTEGER
        ) {
          throw new Blocked(
            "Check catalogue settings first.",
            409
          );
        }

        if (!confirmation) {
          const ticket = issueConfirmation(
            binding,
            Date.now()
          );

          tx.set(
            pending,
            ticket
          );

          return {
            status: "confirmation_required",

            id,

            project,

            enabled,

            desired,

            confirmation:
              ticket.token,

            expires:
              ticket.expires,

            version
          };
        }

        const next = state.selected.filter(
          key =>
            key === "cart"
              ? desired
              : state.enabled.includes(key)
        );

        const now =
          FieldValue.serverTimestamp();

        tx.delete(pending);

        tx.set(ref, {
          schemaId,

          enabled: next,

          version: version + 1,

          updatedAt: now,

          updatedBy: uid
        });

        tx.create(
          root
            .collection("auditEvents")
            .doc(),

          {
            actor: uid,

            action: desired
              ? "feature_enabled"
              : "feature_disabled",

            target: "features/cart",

            createdAt: now
          }
        );

        return {
          status: "applied",

          id,

          enabled: desired,

          version: version + 1
        };
      }
    );

    return reply(result);
  } catch (e) {
    if (e instanceof AccessDenied) {
      return reply(
        {
          error: "Access denied."
        },
        403
      );
    }

    if (e instanceof Blocked) {
      return reply(
        {
          error: e.message
        },
        e.status
      );
    }

    return reply(
      {
        error:
          "Website command unavailable."
      },
      503
    );
  }
}
