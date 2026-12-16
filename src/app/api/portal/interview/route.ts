import {
  identity
} from "@/lib/identity";

import {
  validate,
  type Answers
} from "@/lib/interview";

function send(
  data: unknown,
  status = 200
) {
  return Response.json(
    data,

    {
      status,

      headers: {
        "Cache-Control":
          "private, no-store"
      }
    }
  );
}

async function handle(
  req: Request
) {
  try {
    const user = await identity(
      req
    );

    if (
      !user ||

      user.role !== "customer"
    ) {
      return send(
        {
          error:
            "Customer sign-in required."
        },

        403
      );
    }

    const {
      db,
      uid
    } = user;

    const customer = db.collection(
      "customers"
    ).doc(uid);

    const ref = customer.collection(
      "interviews"
    ).doc("draft");

    let update:
      | {
          answers: Answers;

          version: number;
        }
      | undefined;

    if (req.method === "POST") {
      try {
        const body = await req.json();

        if (
          !Number.isSafeInteger(
            body.version
          ) ||

          body.version < 0
        ) {
          throw Error();
        }

        update = {
          answers: validate(
            body.answers
          ),

          version:
            body.version
        };
      } catch {
        return send(
          {
            error:
              "Check your answers and length limits."
          },

          400
        );
      }
    }

    return await db.runTransaction(
      async tx => {
        const [
          profile,
          account,
          saved
        ] = await tx.getAll(
          customer,

          db.collection(
            "users"
          ).doc(uid),

          ref
        );

        if (
          !profile.exists ||

          account.get(
            "role"
          ) !== "customer"
        ) {
          return send(
            {
              error:
                "Customer profile required."
            },

            403
          );
        }

        const version =
          saved.get("version") ?? 0;

        if (!update) {
          return send({
            version,

            answers:
              saved.get(
                "answers"
              ) ?? {}
          });
        }

        if (
          update.version !== version
        ) {
          return send(
            {
              error:
                "A newer draft exists. Copy your changes before reloading."
            },

            409
          );
        }

        tx.set(ref, {
          answers:
            update.answers,

          version:
            version + 1,

          updated:
            Date.now()
        });

        return send({
          version:
            version + 1
        });
      }
    );
  } catch {
    return send(
      {
        error:
          "Interview unavailable. Please retry."
      },

      503
    );
  }
}

export {
  handle as GET,

  handle as POST
};
