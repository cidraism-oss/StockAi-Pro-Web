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
  learningCollection
} from "@/lib/assistantLearning";

import {
  policy
} from "@/lib/assistantPermissions.mjs";

function send(
  body: unknown,
  status = 200
) {
  return Response.json(
    body,

    {
      status,

      headers: {
        "Cache-Control":
          "private, no-store"
      }
    }
  );
}

export async function GET(
  req: Request
) {
  try {
    const user =
      await identity(req);

    if (user?.role !== "customer") {
      return send({}, 403);
    }

    const job =
      new URL(req.url)
        .searchParams
        .get("job");

    if (
      !job ||
      !validId(job)
    ) {
      return send({}, 400);
    }

    const {
      db,
      uid
    } = user;

    return await db.runTransaction(
      async tx => {
        const ref = db.doc(
          "coreBuildJobs/" + job
        );

        const build =
          await tx.get(ref);

        const s =
          build.get("scope");

        if (
          build.get("engine") !==
            "website" ||

          s?.owner !== uid ||

          s.delivery !== "demo" ||

          s.quoteId !== job ||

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

          account.get("role") !==
            "customer" ||

          purchase.get("ownerUid") !==
            uid ||

          purchase.get("quoteId") !==
            job ||

          environment(
            purchase.get("mode"),

            purchase.get("status")
          ) !== s.mode
        ) {
          return send({}, 403);
        }

        const rules = await policy(
          db,

          tx,

          job,

          uid,

          s.project,

          s.mode
        );

        if (!rules) {
          return send({}, 403);
        }

        const scope = {
          owner: uid,

          project: s.project,

          job,

          mode: s.mode
        };

        const enquiries = ref
          .collection(
            "previewEnquiries"
          )
          .where(
            "owner",
            "==",
            uid
          )
          .where(
            "project",
            "==",
            s.project
          )
          .where(
            "job",
            "==",
            job
          )
          .where(
            "mode",
            "==",
            s.mode
          )
          .where(
            "preview",
            "==",
            true
          );

        const feedback =
          learningCollection(
            db,
            scope
          )
            .where(
              "scope.owner",
              "==",
              uid
            )
            .where(
              "scope.project",
              "==",
              s.project
            )
            .where(
              "scope.job",
              "==",
              job
            )
            .where(
              "scope.mode",
              "==",
              s.mode
            )
            .where(
              "visibility",
              "==",
              "private"
            )
            .where(
              "centralSharing",
              "==",
              false
            );

        const count = async (
          query: FirebaseFirestore.Query
        ) =>
          (
            await tx.get(
              query.count()
            )
          ).data().count;

        const [
          total,
          quotes,
          callbacks,
          general,
          fresh,
          working,
          quoted,
          closed,
          ratings,
          helpful,
          pending,
          incorrect,
          unanswered,
          enabled
        ] = await Promise.all([
          count(enquiries),

          count(
            enquiries.where(
              "data.kind",
              "==",
              "Quote"
            )
          ),

          count(
            enquiries.where(
              "data.kind",
              "==",
              "Callback"
            )
          ),

          count(
            enquiries.where(
              "data.kind",
              "==",
              "Enquiry"
            )
          ),

          count(
            enquiries.where(
              "status",
              "==",
              "New"
            )
          ),

          count(
            enquiries.where(
              "status",
              "==",
              "In progress"
            )
          ),

          count(
            enquiries.where(
              "status",
              "==",
              "Quoted"
            )
          ),

          count(
            enquiries.where(
              "status",
              "==",
              "Closed"
            )
          ),

          count(feedback),

          count(
            feedback.where(
              "rating",
              "==",
              "helpful"
            )
          ),

          count(
            feedback.where(
              "status",
              "==",
              "pending"
            )
          ),

          count(
            feedback.where(
              "rating",
              "==",
              "incorrect"
            )
          ),

          count(
            feedback.where(
              "rating",
              "==",
              "unanswered"
            )
          ),

          count(
            feedback
              .where(
                "status",
                "==",
                "approved"
              )
              .where(
                "preview",
                "==",
                true
              )
          )
        ]);

        return send({
          job,

          mode: s.mode,

          assistant:
            rules.flags.assistant,

          at: Date.now(),

          total,

          quotes,

          callbacks,

          general,

          fresh,

          working,

          quoted,

          closed,

          ratings,

          helpful,

          pending,

          incorrect,

          unanswered,

          enabled,

          helpfulRate:
            ratings
              ? Math.round(
                  100 *
                  helpful /
                  ratings
                )
              : null
        });
      },

      {
        readOnly: true
      }
    );
  } catch {
    return send({}, 503);
  }
}
