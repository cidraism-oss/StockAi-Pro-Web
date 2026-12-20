import {
  identity
} from "@/lib/identity";

import {
  rankNotes
} from "@/lib/memorySearch";

import {
  ownerProduct,

  valid
} from "@/lib/productLinks";

import {
  memoryPage,

  MemoryError
} from "@/lib/projectMemory";

import {
  readJson,

  Blocked
} from "@/lib/uploadShield";

const send = (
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

export async function POST(
  req: Request
) {
  try {
    const user =
      await identity(req);

    if (
      user?.role !== "customer"
    ) {
      return send(
        {
          error:
            "Sign in as a customer."
        },

        403
      );
    }

    const body =
      await readJson(
        req,

        12000
      );

    const text =
      typeof body.text === "string"

        ? body.text.trim()

        : "";

    const before =
      body.before ?? 0;

    if (
      !valid(body.product) ||

      !text ||

      text.length > 800 ||

      typeof body.memory !==
        "boolean" ||

      !Number.isSafeInteger(before) ||

      before < 0 ||

      (
        before &&

        !body.memory
      )
    ) {
      return send(
        {
          error:
            "Check the product, question and search options."
        },

        400
      );
    }

    const {
      db,

      uid
    } = user;

    return await db.runTransaction(
      async tx => {
        // Resolve the product through
        // authenticated ownership.

        const scope =
          await ownerProduct(
            db,

            tx,

            body.product,

            uid
          );

        if (!scope) {
          return send(
            {
              error:
                "Product unavailable."
            },

            403
          );
        }

        // Reject outdated connections
        // and stale search pages.

        if (
          (
            before ||

            body.version !== undefined
          ) &&

          body.version !== scope.version
        ) {
          return send(
            {
              error:
                "Connection changed. Start a new search."
            },

            409
          );
        }

        // Search the authorised product
        // navigation directory.

        const pages = rankNotes(
          scope.pages.map(
            (page, seq) => ({
              seq,

              at: 0,

              kind: "Page",

              text: page.title
            })
          ),

          text
        ).map(
          hit =>
            scope.pages[
              hit.note.seq
            ]
        );

        const base = {
          pages,

          version:
            scope.version,

          mode:
            scope.mode,

          charge: 0
        };

        // Private memory is accessed only
        // when explicitly requested.

        if (!body.memory) {
          return send({
            ...base,

            matches: [],

            checked: 0,

            next: 0
          });
        }

        // Apply the same workspace checks
        // used by the customer portal.

        const {
          rows,

          next
        } = await memoryPage(
          db,

          tx,

          {
            owner: uid,

            project:
              scope.project,

            mode:
              scope.mode
          },

          before,

          100
        );

        // Only return relevant excerpts.

        const matches = rankNotes(
          rows,

          text
        ).map(
          ({
            note,

            excerpt
          }) => ({
            seq:
              note.seq,

            kind:
              note.kind,

            at:
              note.at,

            excerpt
          })
        );

        return send({
          ...base,

          matches,

          checked:
            rows.length,

          next
        });
      }
    );
  } catch (error) {
    if (
      error instanceof MemoryError ||

      error instanceof Blocked
    ) {
      return send(
        {
          error:
            error.message
        },

        error.status
      );
    }

    return send(
      {
        error:
          "Search unavailable. Please retry."
      },

      503
    );
  }
}
