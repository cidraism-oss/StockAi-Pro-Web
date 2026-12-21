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

import {
  learningCollection,
  ownsLearningRecord,
  reviewFeedback,
  summariseLearning,
  type LearningRecord,
  type LearningScope
} from "@/lib/assistantLearning";

function send(
  data: unknown,
  status = 200
) {
  return Response.json(data, {
    status,

    headers: {
      "Cache-Control": "private, no-store"
    }
  });
}

const reference = (
  v: unknown
): v is string =>
  typeof v === "string" &&
  /^[a-f0-9]{64}$/.test(v);

export async function POST(
  req: Request
) {
  try {
    const user = await identity(req);

    if (user?.role !== "customer") {
      return send({}, 403);
    }

    const { db, uid } = user;

    const {
      job,
      action,
      after = "",
      id,
      version,
      reason,
      correction = ""
    } = await readJson(req, 32768);

    if (!validId(job)) {
      return send({}, 400);
    }

    if (action === "list") {
      if (
        after !== "" &&
        !reference(after)
      ) {
        return send({}, 400);
      }
    } else if (
      ![
        "reviewed",
        "approved",
        "rejected"
      ].includes(action) ||

      !reference(id) ||

      !Number.isSafeInteger(version) ||

      version < 1 ||

      typeof reason !== "string" ||

      !reason.trim() ||

      reason.length > 500 ||

      typeof correction !== "string" ||

      correction.length > 4000 ||

      (
        action === "approved"
          ? !correction.trim()
          : correction !== ""
      )
    ) {
      return send({}, 400);
    }

    return await db.runTransaction(
      async tx => {
        const build = await tx.get(
          db.doc(
            "coreBuildJobs/" + job
          )
        );

        const s = build.get("scope");

        if (
          build.get("engine") !== "website" ||

          s?.owner !== uid ||

          s.quoteId !== job ||

          s.delivery !== "demo" ||

          !safeId(s.project) ||

          !["test", "live"].includes(
            s.mode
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
          ).doc(s.project),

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
          ) !== s.mode
        ) {
          return send({}, 403);
        }

        const scope: LearningScope = {
          owner: uid,

          project: s.project,

          job,

          mode: s.mode
        };

        const feedback = learningCollection(
          db,

          scope
        );

        if (action === "list") {
          let query = feedback.orderBy(
            "created",

            "desc"
          );

          if (after) {
            const cursor = await tx.get(
              feedback.doc(after)
            );

            if (
              !cursor.exists ||

              !ownsLearningRecord(
                cursor.data() as LearningRecord,

                scope
              )
            ) {
              return send({}, 404);
            }

            query = query.startAfter(
              cursor
            );
          }

          const page = await tx.get(
            query.limit(21)
          );

          const records: LearningRecord[] = [];

          const rows = [];

          for (
            const doc of
            page.docs.slice(0, 20)
          ) {
            const item =
              doc.data() as LearningRecord;

            if (
              !ownsLearningRecord(
                item,

                scope
              )
            ) {
              return send({}, 403);
            }

            records.push(item);

            const {
              question,

              answer,

              rating,

              comment,

              status,

              correction,

              created,

              updated,

              version
            } = item;

            rows.push({
              id: doc.id,

              question,

              answer,

              rating,

              comment,

              status,

              correction,

              created,

              updated,

              version
            });
          }

          return send({
            rows,

            pageSummary:
              summariseLearning(
                records,

                scope
              ),

            next:
              page.size > 20
                ? page.docs[19].id
                : ""
          });
        }

        const guard = await tx.get(
          db.doc(
            "settings/buildGuard"
          )
        );

        const result =
          await reviewFeedback(
            db,

            tx,

            scope,

            id,

            version,

            action,

            correction,

            reason,

            uid,

            guard.get("rules") ?? []
          );

        return send(result);
      }
    );
  } catch (error) {
    if (error instanceof Blocked) {
      return send({}, error.status);
    }

    if (error instanceof Error) {
      switch (error.message) {
        case "Learning version conflict":
          return send({}, 409);

        case "Feedback not found":

        case "Learning ownership mismatch":
          return send({}, 404);

        case "Learning content requires review":
          return send({}, 422);

        case "Invalid learning review":

        case "Missing learning content":

        case "Invalid learning content":
          return send({}, 400);
      }
    }

    return send({}, 503);
  }
}
