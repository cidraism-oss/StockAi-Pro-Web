import {
  FieldPath
} from "firebase-admin/firestore";

import {
  identity
} from "@/lib/identity";

import {
  AccessDenied,
  checkAccount
} from "@/lib/productionAccess";

import {
  hash
} from "@/lib/previewAccess.mjs";

function reply(
  data: object,
  status = 200
) {
  return Response.json(data, {
    status,

    headers: {
      "Cache-Control": "private, no-store"
    }
  });
}

export async function GET(req: Request) {
  try {
    const user = await identity(req);

    if (user?.role !== "customer") {
      throw new AccessDenied();
    }

    const { db, uid } = user;

    if (
      uid === process.env.CORE_TEST_CUSTOMER_UID
    ) {
      return reply({
        sites: [],
        next: null
      });
    }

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
      return reply({}, 400);
    }

    let query = db
      .collection("appBuilderPurchases")
      .where(
        "ownerUid",
        "==",
        uid
      )
      .orderBy(
        FieldPath.documentId()
      );

    if (after) {
      query = query.startAfter(after);
    }

    const result = await db.runTransaction(
      async tx => {
        await checkAccount(
          db,
          tx,
          uid
        );

        const page = await tx.get(
          query.limit(21)
        );

        const sites = [];

        for (
          const row of page.docs.slice(0, 20)
        ) {
          const p = row.data();

          const id = p.quoteId;

          if (
            p.ownerUid !== uid ||
            p.productType !== "website" ||
            p.mode !== "live" ||
            p.status !== "paid" ||
            typeof id !== "string" ||
            !/^brief-[a-f0-9]{64}$/.test(id) ||

            row.id !==
              "project-" +
                hash(
                  JSON.stringify([
                    uid,
                    id,
                    "live"
                  ])
                )
          ) {
            continue;
          }

          const title =
            typeof p.title === "string"
              ? p.title.trim().slice(0, 120)
              : "";

          sites.push({
            id,

            title: title || "Website"
          });
        }

        return {
          sites,

          next:
            page.size > 20
              ? page.docs[19].id
              : null
        };
      }
    );

    return reply(result);
  } catch (error) {
    return reply(
      {},

      error instanceof AccessDenied
        ? 403
        : 503
    );
  }
}
