import {
  identity
} from "@/lib/identity";

import {
  validId
} from "@/lib/engineQueue";

import {
  environment,
  safeId
} from "@/lib/projectFinance";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

const send = (
  data: unknown,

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
      return send({}, 403);
    }

    const {
      db,
      uid
    } = user;

    const {
      job,
      action,
      id,
      status,
      version
    } = await readJson(
      req,
      4096
    );

    if (
      !validId(job) ||

      ![
        "list",
        "update"
      ].includes(action) ||

      (
        (
          action === "update" ||
          id
        ) &&

        (
          typeof id !== "string" ||

          !/^[a-f0-9]{24}$/.test(id)
        )
      )
    ) {
      return send({}, 400);
    }

    return await db.runTransaction(
      async tx => {
        const ref = db.doc(
          "coreBuildJobs/" + job
        );

        const build =
          await tx.get(ref);

        const scope =
          build.get("scope");

        if (
          build.get("engine") !==
            "website" ||

          scope?.owner !== uid ||

          scope.quoteId !== job ||

          scope.delivery !== "demo" ||

          !safeId(scope.project) ||

          ![
            "test",
            "live"
          ].includes(scope.mode)
        ) {
          return send({}, 403);
        }

        const [
          purchase,
          account,
          customer
        ] = await tx.getAll(
          db.collection(
            "appBuilderPurchases"
          ).doc(scope.project),

          db.collection(
            "users"
          ).doc(uid),

          db.collection(
            "customers"
          ).doc(uid)
        );

        if (
          !customer.exists ||

          account.get("role") !==
            "customer" ||

          purchase.get(
            "ownerUid"
          ) !== uid ||

          purchase.get(
            "quoteId"
          ) !== job ||

          environment(
            purchase.get("mode"),

            purchase.get("status")
          ) !== scope.mode
        ) {
          return send({}, 403);
        }

        const inbox =
          ref.collection(
            "previewEnquiries"
          );

        const owns = (
          d: FirebaseFirestore.DocumentSnapshot
        ) =>
          d.exists &&

          d.get("preview") === true &&

          d.get("job") === job &&

          d.get("owner") === uid &&

          d.get("mode") ===
            scope.mode &&

          d.get("project") ===
            scope.project;

        const item = id
          ? await tx.get(
              inbox.doc(id)
            )
          : null;

        if (
          item &&
          !owns(item)
        ) {
          return send({}, 404);
        }

        if (action === "list") {
          const q = inbox.orderBy(
            "created",

            "desc"
          );

          const page = await tx.get(
            (
              item
                ? q.startAfter(item)
                : q
            ).limit(21)
          );

          return send({
            rows: page.docs
              .slice(0, 20)
              .filter(owns)
              .map(
                d => ({
                  id: d.id,

                  data:
                    d.get("data"),

                  created:
                    d.get("created"),

                  version:
                    d.get("version"),

                  status:
                    d.get("status")
                })
              ),

            next:
              page.size > 20
                ? page.docs[19].id
                : ""
          });
        }

        if (
          !item ||

          ![
            "New",
            "In progress",
            "Quoted",
            "Closed"
          ].includes(status) ||

          !Number.isSafeInteger(
            version
          ) ||

          version < 1
        ) {
          return send({}, 400);
        }

        if (
          version !==
          item.get("version")
        ) {
          return send({}, 409);
        }

        const at = Date.now();

        tx.update(
          item.ref,

          {
            status,

            updated: at,

            version: version + 1
          }
        );

        tx.create(
          item.ref
            .collection("events")
            .doc(
              String(version + 1)
            ),

          {
            by: uid,

            at,

            before:
              item.get("status"),

            status
          }
        );

        return send({
          saved: true
        });
      }
    );
  } catch (e) {
    return send(
      {},

      e instanceof Blocked
        ? e.status
        : 503
    );
  }
}
