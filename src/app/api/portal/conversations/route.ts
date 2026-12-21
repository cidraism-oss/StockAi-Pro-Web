import { identity } from "@/lib/identity";
import { validId } from "@/lib/engineQueue";
import { environment, safeId } from "@/lib/projectFinance";
import { Blocked, readJson } from "@/lib/uploadShield";
import { FieldPath } from "firebase-admin/firestore";

const key = (x: unknown) =>
  typeof x === "string" &&
  /^[a-f0-9]{64}$/.test(x);

const choices = [0, 7, 30, 90];

function send(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store"
    }
  });
}

export async function POST(req: Request) {
  try {
    const user = await identity(req);

    if (user?.role !== "customer")
      return send({}, 403);

    const {
      job,
      action,
      revision,
      days,
      id,
      after
    } = await readJson(req, 2048);

    if (
      !validId(job) ||
      !["list", "save", "delete"].includes(action)
    ) {
      return send({}, 400);
    }

    if (
      action === "save" &&
      (
        !choices.includes(days) ||
        !Number.isSafeInteger(revision)
      )
    ) {
      return send({}, 400);
    }

    if (action === "delete" && !key(id))
      return send({}, 400);

    if (
      after !== undefined &&
      (
        !key(after?.id) ||
        !Number.isSafeInteger(after?.until) ||
        after.until < 1 ||
        after.until > 253402300799999
      )
    ) {
      return send({}, 400);
    }

    const { db, uid } = user;

    return await db.runTransaction(async tx => {
      const ref = db.doc(
        "coreBuildJobs/" + job
      );

      const build = await tx.get(ref);
      const s = build.get("scope");

      if (
        build.get("engine") !== "website" ||
        s?.owner !== uid ||
        s.delivery !== "demo" ||
        s.quoteId !== job ||
        !safeId(s.project) ||
        !["test", "live"].includes(s.mode)
      ) {
        return send({}, 403);
      }

      const [
        purchase,
        account,
        customer
      ] = await tx.getAll(
        db.collection("appBuilderPurchases")
          .doc(s.project),

        db.collection("users")
          .doc(uid),

        db.collection("customers")
          .doc(uid)
      );

      if (
        !customer.exists ||
        account.get("role") !== "customer" ||
        purchase.get("ownerUid") !== uid ||
        purchase.get("quoteId") !== job ||
        environment(
          purchase.get("mode"),
          purchase.get("status")
        ) !== s.mode
      ) {
        return send({}, 403);
      }

      const matches = (
        d: FirebaseFirestore.DocumentSnapshot
      ) =>
        d.get("owner") === uid &&
        d.get("project") === s.project &&
        d.get("job") === job &&
        d.get("mode") === s.mode;

      const settings = ref
        .collection("settings")
        .doc("conversations");

      const config = await tx.get(settings);

      const current = config.exists
        ? config.get("revision")
        : 0;

      if (
        config.exists &&
        (
          !matches(config) ||
          !choices.includes(config.get("days")) ||
          !Number.isSafeInteger(current) ||
          current < 1
        )
      ) {
        return send({}, 409);
      }

      if (action === "save") {
        if (current !== revision)
          return send({}, 409);

        tx.set(settings, {
          owner: uid,
          project: s.project,
          job,
          mode: s.mode,
          days,
          revision: current + 1,
          updatedAt: new Date()
        });

        return send({
          saved: true
        });
      }

      const records = ref.collection(
        "previewConversations"
      );

      if (action === "delete") {
        const row = await tx.get(
          records.doc(id)
        );

        if (!row.exists || !matches(row))
          return send({}, 404);

        tx.delete(row.ref);

        return send({
          deleted: true
        });
      }

      let query = records
        .where("expiresAt", ">", new Date())
        .orderBy("expiresAt", "desc")
        .orderBy(FieldPath.documentId(), "desc");

      if (after) {
        query = query.startAfter(
          new Date(after.until),
          after.id
        );
      }

      const page = await tx.get(
        query.limit(21)
      );

      const docs = page.docs.slice(0, 20);

      const rows = docs.flatMap(d => {
        if (
          !matches(d) ||
          !key(d.id) ||
          d.get("consent") !== true ||
          d.get("visibility") !== "private" ||
          d.get("centralSharing") !== false ||
          typeof d.get("question") !== "string" ||
          typeof d.get("answer") !== "string"
        ) {
          return [];
        }

        const until = d
          .get("expiresAt")
          .toMillis();

        if (until <= Date.now())
          return [];

        return [{
          id: d.id,

          at: d
            .get("createdAt")
            .toMillis(),

          until,

          question: d.get("question"),

          answer: d.get("answer")
        }];
      });

      const last = docs[19];

      return send({
        job,

        days: config.exists
          ? config.get("days")
          : 0,

        revision: current,

        rows,

        next: page.size > 20
          ? {
              id: last.id,

              until: last
                .get("expiresAt")
                .toMillis()
            }
          : null
      });
    });

  } catch (e) {
    return send(
      {},
      e instanceof Blocked ? 400 : 503
    );
  }
}
