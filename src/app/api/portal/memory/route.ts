import {
  identity
} from "@/lib/identity";

import {
  customerMemory,
  MemoryError
} from "@/lib/projectMemory";

function reply(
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

async function handle(req: Request) {
  try {
    const account = await identity(req);

    if (
      !account ||
      account.role !== "customer"
    ) {
      return reply(
        {
          error:
            "Sign in with a verified customer account."
        },
        403
      );
    }

    const q = new URL(
      req.url
    ).searchParams;

    const scope = {
      owner: account.uid,

      project:
        q.get("project") ?? "",

      mode:
        q.get("mode") ?? ""
    };

    if (req.method === "GET") {
      return reply(
        await customerMemory(
          account.db,
          scope,
          Number(q.get("before"))
        )
      );
    }

    if (
      Number(
        req.headers.get("content-length")
      ) > 16000
    ) {
      return reply(
        {
          error: "Message too large."
        },
        413
      );
    }

    const body = await req
      .json()
      .catch(() => null);

    if (
      !body ||
      typeof body.kind !== "string"
    ) {
      return reply(
        {
          error: "Invalid message."
        },
        400
      );
    }

    return reply(
      await customerMemory(
        account.db,
        scope,
        0,
        {
          key: body.key,
          kind: body.kind,
          text: body.text
        }
      )
    );
  } catch (error) {
    if (error instanceof MemoryError) {
      return reply(
        {
          error: error.message
        },
        error.status
      );
    }

    return reply(
      {
        error:
          "Memory unavailable. Please retry."
      },
      503
    );
  }
}

export {
  handle as GET,
  handle as POST
};
