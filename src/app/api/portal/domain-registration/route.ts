import {
  identity
} from "@/lib/identity";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

import {
  submitRegistrant
} from "@/lib/websiteOnboarding";

export const maxDuration = 45;

const send = (
  data: object,
  status = 200,
) =>
  Response.json(data, {
    status,

    headers: {
      "Cache-Control":
        "private, no-store",
    },
  });

async function handle(
  req: Request,
) {
  try {
    const u = await identity(req);

    if (u?.role !== "customer")
      return send(
        {
          error:
            "Customer sign-in required.",
        },
        403,
      );

    if (req.method === "GET") {
      const list = await u.db
        .collection(
          "coreDomainRegistrations"
        )
        .where(
          "owner",
          "==",
          u.uid,
        )
        .get();

      return send({
        rows: list.docs.map(
          (d) => ({
            id: d.id,

            host:
              d.get(
                "registration.host"
              ),

            status:
              d.get("status"),
          }),
        ),
      });
    }

    const body = await readJson(
      req,
      4096,
    );

    if (
      body.consent !== true ||

      typeof body.id !== "string" ||

      typeof body.host !== "string"
    )
      throw new Blocked(
        "Confirm registration first."
      );

    return send({
      status: await submitRegistrant(
        u.db,

        body.id,

        u.uid,

        body.contact,

        body.host,
      ),
    });

  } catch (e) {
    return send(
      {
        error:
          e instanceof Blocked
            ? e.message
            : "Refresh registration status before retrying.",
      },

      e instanceof Blocked
        ? e.status
        : 503,
    );
  }
}

export const GET = handle;

export const POST = handle;
