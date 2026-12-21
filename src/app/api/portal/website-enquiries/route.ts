import {
  policy,
  validFlags
} from "@/lib/assistantPermissions.mjs";

import { identity } from "@/lib/identity";

import { validId } from "@/lib/engineQueue";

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
  Response.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store"
    }
  });

export async function POST(req: Request) {
  try {
    const user = await identity(req);

    if (user?.role !== "customer") {
      return send({}, 403);
    }

    const { db, uid } = user;

    const {
      job,
      action,
      id,
      status,
      version,
      flags,
      revision,
      reason
    } = await readJson(req, 4096);

    if (
      !validId(job) ||
      ![
        "list",
        "update",
        "save",
        "draft"
      ].includes(action) ||
      (
        (
          action === "update" ||
          action === "draft" ||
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

        const build = await tx.get(ref);

        const scope = build.get("scope");

        if (
          build.get("engine") !== "website" ||
          scope?.owner !== uid ||
          scope.quoteId !== job ||
          scope.delivery !== "demo" ||
          !safeId(scope.project) ||
          !["test", "live"].includes(
            scope.mode
          )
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
          account.get("role") !== "customer" ||
          purchase.get("ownerUid") !== uid ||
          purchase.get("quoteId") !== job ||
          environment(
            purchase.get("mode"),
            purchase.get("status")
          ) !== scope.mode
        ) {
          return send({}, 403);
        }

        const rules = await policy(
          db,
          tx,
          job,
          uid,
          scope.project,
          scope.mode
        );

        if (!rules) {
          return send({}, 403);
        }

        if (action === "save") {
          if (
            !validFlags(flags) ||
            typeof reason !== "string" ||
            !reason.trim() ||
            reason.length > 200
          ) {
            return send({}, 400);
          }

          if (revision !== rules.revision) {
            return send({}, 409);
          }

          const record = {
            owner: uid,
            project: scope.project,
            mode: scope.mode,
            job,
            flags,
            revision: revision + 1,
            reason: reason.trim(),
            at: Date.now()
          };

          tx.set(rules.ref, record);

          tx.create(
            rules.ref
              .collection("events")
              .doc(String(record.revision)),
            {
              ...record,
              before: rules.flags
            }
          );

          return send({
            revision: record.revision
          });
        }

        const inbox = ref.collection(
          "previewEnquiries"
        );

        const owns = (
          d: FirebaseFirestore.DocumentSnapshot
        ) =>
          d.exists &&
          d.get("preview") === true &&
          d.get("job") === job &&
          d.get("owner") === uid &&
          d.get("mode") === scope.mode &&
          d.get("project") === scope.project;

        const item = id
          ? await tx.get(inbox.doc(id))
          : null;

        if (item && !owns(item)) {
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
            flags: rules.flags,
            revision: rules.revision,

            rows: page.docs
              .slice(0, 20)
              .filter(owns)
              .map(d => ({
                id: d.id,
                draft: d.get("draft"),
                data: d.get("data"),
                created: d.get("created"),
                version: d.get("version"),
                status: d.get("status")
              })),

            next:
              page.size > 20
                ? page.docs[19].id
                : ""
          });
        }

        if (action === "draft") {
          if (
            !item ||
            !rules.flags.drafts ||
            item.get("data.kind") !== "Quote" ||
            !item.get("consentAt")
          ) {
            return send({}, 403);
          }

          if (
            revision !== rules.revision ||
            version !== item.get("version") ||
            !Number.isSafeInteger(version) ||
            version < 1 ||
            item.get("draft") ||
            !["New", "In progress"].includes(
              item.get("status")
            )
          ) {
            return send({}, 409);
          }

          const d = item.get("data");

          const draft = [
            "Internal draft · " + id,

            "Prepared for " + d.name,

            "Requested scope · " +
              d.request,

            "Quantity · " +
              (d.quantity || "Confirm"),

            "Delivery area · " +
              (d.location || "Confirm"),

            "Pending review · unit price, delivery, tax, total and validity"
          ].join("\n");

          const at = Date.now();

          tx.update(item.ref, {
            draft,
            updated: at,
            version: version + 1
          });

          tx.create(
            item.ref
              .collection("events")
              .doc(String(version + 1)),
            {
              by: uid,
              at,
              action,
              revision
            }
          );

          return send({
            draft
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
          !Number.isSafeInteger(version) ||
          version < 1
        ) {
          return send({}, 400);
        }

        if (version !== item.get("version")) {
          return send({}, 409);
        }

        const at = Date.now();

        tx.update(item.ref, {
          status,
          updated: at,
          version: version + 1
        });

        tx.create(
          item.ref
            .collection("events")
            .doc(String(version + 1)),
          {
            by: uid,
            at,
            before: item.get("status"),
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
