import {
  identity
} from "@/lib/identity";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

import {
  policy,
  type Policy
} from "@/lib/securityPolicy";

import {
  scannerMode,
  scanFile
} from "@/lib/malwareScanner";

export const runtime = "nodejs";

const reply = (
  data: object,
  status = 200
) =>
  Response.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store"
    }
  });

async function handle(req: Request) {
  try {
    const u = await identity(req);

    if (
      u?.role !== "admin" ||
      !process.env.STOCKAI_OWNER_UID ||
      u.uid !== process.env.STOCKAI_OWNER_UID ||
      (
        req.headers.has("sec-fetch-site") &&
        req.headers.get("sec-fetch-site") !==
          "same-origin"
      )
    ) {
      return reply({}, 403);
    }

    const ref = u.db.doc(
      "settings/websiteSecurity"
    );

    const current = policy(
      (await ref.get()).data()
    );

    const scanner = scannerMode();

    if (req.method === "GET") {
      return reply({
        current,
        scanner
      });
    }

    const {
      version,
      mode,
      limits,
      requireScan,
      confirmed,
      note
    } = await readJson(req, 8000);

    if (
      confirmed !== true ||
      typeof note !== "string" ||
      !note.trim() ||
      note.length > 500
    ) {
      return reply({}, 400);
    }

    if (version !== current.version) {
      return reply({}, 409);
    }

    let next: Policy;

    try {
      next = policy({
        version: version + 1,
        mode,
        limits,
        requireScan
      });
    } catch {
      return reply({}, 400);
    }

    if (
      next.requireScan &&
      await scanFile(
        Buffer.from(
          "StockAI-Pro scanner availability check"
        )
      ) !== "clean"
    ) {
      return reply(
        {
          error:
            "Scanner unavailable. Policy unchanged."
        },
        503
      );
    }

    const event = u.db.collection(
      "shieldPolicyAudit"
    ).doc();

    const saved =
      await u.db.runTransaction(
        async tx => {
          const before = policy(
            (await tx.get(ref)).data()
          );

          if (
            before.version !== version
          ) {
            return false;
          }

          tx.create(event, {
            by: u.uid,
            at: Date.now(),
            note: note.trim(),
            before,
            after: next,
            scanner
          });

          tx.set(ref, next);

          return true;
        }
      );

    return saved
      ? reply({
          current: next,
          scanner
        })
      : reply({}, 409);
  } catch (e) {
    return reply(
      {},
      e instanceof Blocked
        ? e.status
        : 503
    );
  }
}

export {
  handle as GET,
  handle as POST
};
