import {
  createHash
} from "node:crypto";

import {
  identity
} from "@/lib/identity";

import {
  rankNotes,
  type Note
} from "@/lib/memorySearch";

import {
  ownerProduct,
  valid
} from "@/lib/productLinks";

const send = (
  data: object,
  status = 200
) => Response.json(data, {
  status,

  headers: {
    "Cache-Control": "private, no-store"
  }
});

export async function POST(
  req: Request
) {
  try {
    const user = await identity(req);

    if (user?.role !== "customer") {
      return send(
        {
          error: "Sign in as a customer."
        },
        403
      );
    }

    if (
      Number(
        req.headers.get("content-length")
      ) > 12000
    ) {
      return send(
        {
          error: "Request too large."
        },
        413
      );
    }

    const b = await req
      .json()
      .catch(() => null);

    const text =
      typeof b?.text === "string"
        ? b.text.trim()
        : "";

    const before = b?.before ?? 0;

    if (
      !valid(b?.product) ||

      !text ||

      text.length > 800 ||

      typeof b.memory !== "boolean" ||

      !Number.isSafeInteger(before) ||

      before < 0 ||

      (before && !b.memory)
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
        const scope = await ownerProduct(
          db,
          tx,
          b.product,
          uid
        );

        if (!scope) {
          return send(
            {
              error: "Product unavailable."
            },
            403
          );
        }

        if (
          (
            before ||
            b.version !== undefined
          ) &&
          b.version !== scope.version
        ) {
          return send(
            {
              error:
                "Connection changed. Start a new search."
            },
            409
          );
        }

        // Search the authorised product directory.

        const pages = rankNotes(
          scope.pages.map(
            (p, seq) => ({
              seq,

              at: 0,

              kind: "Page",

              text: p.title
            })
          ),
          text
        ).map(
          hit =>
            scope.pages[hit.note.seq]
        );

        const base = {
          pages,

          version: scope.version,

          mode: scope.mode,

          charge: 0
        };

        // Private project memory is searched only
        // when requested by the authenticated owner.

        if (!b.memory) {
          return send({
            ...base,

            matches: [],

            checked: 0,

            next: 0
          });
        }

        const key = createHash("sha256")
          .update(
            JSON.stringify([
              uid,
              scope.project,
              scope.mode
            ])
          )
          .digest("hex");

        const root = db
          .collection("coreProjectMemory")
          .doc(key);

        const head = await tx.get(root);

        if (!head.exists) {
          return send({
            ...base,

            matches: [],

            checked: 0,

            next: 0
          });
        }

        if (
          head.get("owner") !== uid ||

          head.get("project") !==
            scope.project ||

          head.get("mode") !==
            scope.mode
        ) {
          return send(
            {
              error: "Memory unavailable."
            },
            403
          );
        }

        // Read up to 100 entries per search.
        // The additional entry determines whether
        // older history remains available.

        const query = root
          .collection("events")
          .orderBy("seq", "desc");

        const batch = await tx.get(
          (
            before
              ? query.startAfter(before)
              : query
          ).limit(101)
        );

        const notes = batch.docs
          .slice(0, 100)
          .map(
            d => d.data() as Note
          );

        // Rank matching knowledge using the
        // existing StockAI-Pro memory engine.

        const matches = rankNotes(
          notes,
          text
        ).map(
          ({
            note,
            excerpt
          }) => ({
            seq: note.seq,

            kind: note.kind,

            at: note.at,

            excerpt
          })
        );

        return send({
          ...base,

          matches,

          checked: notes.length,

          next:
            batch.size > 100
              ? notes[99].seq
              : 0
        });
      }
    );
  } catch {
    return send(
      {
        error:
          "Search unavailable. Please retry."
      },
      503
    );
  }
}
