import {
  identity
} from "@/lib/identity";

import {
  safeId
} from "@/lib/projectFinance";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

import {
  AccessDenied,
  productionAccess,
  verifiedRelease
} from "@/lib/productionAccess";

const reply = (
  body: object,
  status = 200
) =>
  Response.json(body, {
    status,

    headers: {
      "Cache-Control": "private, no-store"
    }
  });

export async function POST(
  req: Request
) {
  try {
    const u = await identity(req);

    if (
      !u?.uid ||
      (
        req.headers.has("sec-fetch-site") &&
        req.headers.get("sec-fetch-site") !==
          "same-origin"
      )
    ) {
      throw new AccessDenied();
    }

    const {
      uid,
      db
    } = u;

    const {
      project,
      pages
    } = await readJson(
      req,
      4096
    );

    if (
      !safeId(project) ||
      !Array.isArray(pages) ||
      !pages.length ||
      pages.length > 100 ||
      new Set(pages).size !== pages.length ||
      pages.some(
        n =>
          !Number.isSafeInteger(n) ||
          n < 1
      )
    ) {
      throw new Blocked(
        "Select distinct page numbers starting at 1."
      );
    }

    return reply(
      await db.runTransaction(
        async tx => {
          const {
            root
          } = await productionAccess(
            db,
            tx,
            uid,
            uid,
            project,
            "settings",
            ""
          );

          const env = await tx.get(root);

          const plan = await verifiedRelease(
            db,
            tx,
            env,
            uid,
            project
          );

          if (!plan) {
            throw new AccessDenied();
          }

          const agreement = await tx.get(
            db.doc(
              "coreAgreements/" +
              plan.get("job")
            )
          );

          const count = agreement.get(
            "terms.pages"
          );

          if (
            !Number.isSafeInteger(count) ||
            count < 1 ||
            count > 100 ||
            pages.some(n => n > count)
          ) {
            throw new Blocked(
              "Check the approved page list."
            );
          }

          return {
            project,

            reviewId:
              env.get("activeReviewId"),

            pages,

            currency: "ZAR",

            unitCents: 2500,

            totalCents:
              2500 * pages.length,

            estimateOnly: true
          };
        }
      )
    );
  } catch (e) {
    if (e instanceof Blocked) {
      return reply(
        {
          message: e.message
        },
        e.status
      );
    }

    return reply(
      {
        message:
          "Live site unavailable."
      },
      e instanceof AccessDenied
        ? 403
        : 503
    );
  }
}
