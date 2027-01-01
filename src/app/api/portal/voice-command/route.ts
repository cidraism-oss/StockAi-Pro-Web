import {
  readJson,
  Blocked
} from "@/lib/uploadShield";

import {
  identity
} from "@/lib/identity";

import {
  AccessDenied,
  checkAccount
} from "@/lib/productionAccess";

import {
  voicePath
} from "@/lib/voiceActions";

const reply = (
  path: string | null,
  status = 200
) =>
  Response.json(
    { path },
    {
      status,
      headers: {
        "Cache-Control": "private, no-store"
      }
    }
  );

export async function POST(req: Request) {
  try {
    const user = await identity(req);

    if (user?.role !== "customer") {
      return reply(null, 403);
    }

    const body = await readJson(
      req,
      1024
    );

    if (
      !body ||
      typeof body !== "object" ||
      !("id" in body)
    ) {
      return reply(null, 400);
    }

    const path = voicePath(
      body.id,
      true
    );

    if (
      !path ||
      voicePath(body.id) ||
      Object.keys(body).length !== 1
    ) {
      return reply(null, 400);
    }

    const { db, uid } = user;

    await db.runTransaction(async tx => {
      await checkAccount(
        db,
        tx,
        uid
      );

      const platform = await tx.get(
        db.doc("settings/platform")
      );

      if (
        !platform.exists ||
        platform.get("maintenance") === true
      ) {
        throw new AccessDenied();
      }
    });

    return reply(path);
  } catch (e) {
    if (e instanceof Blocked) {
      return reply(null, e.status);
    }

    return reply(
      null,
      e instanceof AccessDenied
        ? 403
        : 503
    );
  }
}
