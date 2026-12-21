import {
  FieldPath
} from "firebase-admin/firestore";

import {
  identity
} from "@/lib/identity";

import {
  validId
} from "@/lib/engineQueue";

import {
  safeId
} from "@/lib/projectFinance";

const reply = (
  body: unknown,
  status = 200
) =>
  Response.json(
    body,
    {
      status,

      headers: {
        "Cache-Control":
          "private, no-store"
      }
    }
  );

export async function GET(
  req: Request
) {
  try {
    const user =
      await identity(req);

    if (
      user?.role !== "customer"
    ) {
      return reply({}, 403);
    }

    const {
      db,
      uid
    } = user;

    const after = new URL(
      req.url
    ).searchParams.get(
      "after"
    );

    if (
      after &&
      !validId(after)
    ) {
      return reply({}, 400);
    }

    const query = db
      .collection(
        "coreBuildJobs"
      )
      .where(
        "scope.owner",
        "==",
        uid
      )
      .where(
        "engine",
        "==",
        "website"
      )
      .where(
        "scope.delivery",
        "==",
        "demo"
      )
      .orderBy(
        FieldPath.documentId()
      );

    const page = await (
      after
        ? query.startAfter(after)
        : query
    )
      .limit(11)
      .get();

    const projects =
      await Promise.all(
        page.docs
          .slice(0, 10)
          .map(
            async job => {
              const s = job.get(
                "scope"
              );

              if (
                !validId(job.id) ||

                s?.owner !== uid ||

                s.quoteId !== job.id ||

                !safeId(s.project) ||

                ![
                  "test",
                  "live"
                ].includes(s.mode)
              ) {
                return null;
              }

              const purchase =
                await db
                  .collection(
                    "appBuilderPurchases"
                  )
                  .doc(s.project)
                  .get();

              if (
                purchase.get(
                  "ownerUid"
                ) !== uid ||

                purchase.get(
                  "quoteId"
                ) !== job.id
              ) {
                return null;
              }

              const title =
                purchase.get("title");

              const progress =
                job.get("progress");

              return {
                job: job.id,

                test:
                  s.mode === "test",

                title:
                  typeof title ===
                    "string" &&
                  title.trim()
                    ? title
                        .trim()
                        .slice(0, 120)
                    : "Website",

                status:
                  job.get("status"),

                progress:
                  Number.isInteger(
                    progress
                  ) &&

                  progress >= 0 &&

                  progress <= 100
                    ? progress
                    : 0
              };
            }
          )
      );

    return reply({
      projects:
        projects.filter(Boolean),

      next:
        page.size > 10
          ? page.docs[9].id
          : ""
    });
  } catch {
    return reply({}, 503);
  }
}
