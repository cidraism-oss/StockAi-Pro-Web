import {
  FieldPath,
  type Firestore,
  type Transaction
} from "firebase-admin/firestore";

import { database } from "@/lib/store";
import { identity } from "@/lib/identity";

import {
  AccessDenied,
  checkAccount
} from "@/lib/productionAccess";

import { policy } from "@/lib/assistantPermissions.mjs";
import { hash } from "@/lib/previewAccess.mjs";
import { inspect } from "@/lib/buildGuard";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

const kinds = [
  "Enquiry",
  "Quote",
  "Callback"
] as const;

const hex = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[a-f0-9]{64}$/.test(v);

const jobId = (v: unknown): v is string =>
  typeof v === "string" &&
  /^brief-[a-f0-9]{64}$/.test(v);

const projectId = (owner: string, job: string) =>
  "project-" +
  hash(JSON.stringify([owner, job, "live"]));

function reply(data: object, status = 200) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store"
    }
  });
}

function failure(error: unknown) {
  if (error instanceof Blocked) {
    return reply(
      { error: error.message },
      error.status
    );
  }

  if (error instanceof AccessDenied) {
    return reply(
      { error: "Enquiries unavailable." },
      403
    );
  }

  return reply(
    {
      error: "Unable to confirm the result. Please retry."
    },
    503
  );
}

/* ==========================================
   VALIDATE LIVE CUSTOMER WEBSITE
   ========================================== */

async function live(
  db: Firestore,
  tx: Transaction,
  id: string
) {
  const record = await tx.get(
    db.doc("coreWebsiteLive/" + id)
  );

  const binding = record.get("binding");
  const t = binding?.target;

  if (
    !t ||
    t.reviewId !== id ||
    record.get("reviewId") !== id ||
    record.get("state") !== "live" ||
    !Number.isSafeInteger(record.get("validUntil")) ||
    record.get("validUntil") <= Date.now() ||
    !jobId(t.job) ||
    typeof t.owner !== "string" ||
    t.owner === process.env.CORE_TEST_CUSTOMER_UID ||
    t.project !== projectId(t.owner, t.job) ||
    !binding.receipt ||
    !binding.paymentDigest ||
    id !== hash(
      JSON.stringify([
        "live",
        t.owner,
        t.project,
        t.job,
        binding.receipt
      ])
    ) ||
    !/^[a-z0-9.-]{1,240}$/.test(t.host) ||
    record.get("url") !== "https://" + t.host + "/"
  ) {
    throw new AccessDenied();
  }

  await checkAccount(db, tx, t.owner);

  const [
    purchase,
    payment,
    domain,
    platform,
    flags
  ] = await tx.getAll(
    db.doc("appBuilderPurchases/" + t.project),
    db.doc("coreWebsitePayments/" + t.job),
    db.doc("coreWebsiteDomains/" + id),
    db.doc("settings/platform"),
    db.doc("settings/coreEngines")
  );

  if (
    !platform.exists ||
    platform.get("maintenance") === true ||
    flags.get("core") !== true ||
    flags.get("website") !== true ||
    purchase.get("status") !== "paid" ||
    purchase.get("mode") !== "live" ||
    purchase.get("ownerUid") !== t.owner ||
    purchase.get("quoteId") !== t.job ||
    purchase.get("reviewId") !== id ||
    purchase.get("approvedReceipt") !== binding.receipt ||
    payment.get("state") !== "verified" ||
    payment.get("mode") !== "live" ||
    payment.get("uid") !== t.owner ||
    payment.get("project") !== t.project ||
    payment.get("digest") !== binding.paymentDigest ||
    domain.get("state") !== "verified" ||
    [
      "owner",
      "project",
      "host",
      "job",
      "reviewId"
    ].some(k => domain.get(k) !== t[k])
  ) {
    throw new AccessDenied();
  }

  const rules = await policy(
    db,
    tx,
    t.job,
    t.owner,
    t.project,
    "live"
  );

  if (!rules?.flags.assistant) {
    throw new AccessDenied();
  }

  const allowed = kinds.filter(
    k => rules.flags[k]
  );

  if (!allowed.length) {
    throw new AccessDenied();
  }

  return { t, allowed };
}

/* ==========================================
   ENQUIRY OPTIONS AND OWNER INBOX
   ========================================== */

export async function GET(req: Request) {
  try {
    const query = new URL(req.url).searchParams;
    const release = query.get("release");

    if (hex(release)) {
      const db = database();

      return reply(
        await db.runTransaction(async tx => {
          const { t, allowed } = await live(
            db,
            tx,
            release
          );

          return {
            host: t.host,
            allowed
          };
        })
      );
    }

    const user = await identity(req);
    const job = query.get("job");
    const after = query.get("after");

    if (
      user?.role !== "customer" ||
      !jobId(job) ||
      (after && !hex(after))
    ) {
      throw new AccessDenied();
    }

    const { db, uid } = user;
    const project = projectId(uid, job);

    return reply(
      await db.runTransaction(async tx => {
        await checkAccount(db, tx, uid);

        const purchase = await tx.get(
          db.doc("appBuilderPurchases/" + project)
        );

        if (
          purchase.get("ownerUid") !== uid ||
          purchase.get("quoteId") !== job ||
          purchase.get("mode") !== "live" ||
          purchase.get("status") !== "paid" ||
          purchase.get("productType") !== "website"
        ) {
          throw new AccessDenied();
        }

        const inbox = db.collection(
          "coreBuildJobs/" + job + "/liveEnquiries"
        );

        let list = inbox
          .orderBy("created", "desc")
          .orderBy(FieldPath.documentId(), "desc");

        if (after) {
          const cursor = await tx.get(
            inbox.doc(after)
          );

          if (
            !cursor.exists ||
            cursor.get("owner") !== uid
          ) {
            throw new AccessDenied();
          }

          list = list.startAfter(cursor);
        }

        const page = await tx.get(
          list.limit(21)
        );

        const items = page.docs
          .slice(0, 20)
          .map(row => {
            const d = row.data();

            if (
              d.owner !== uid ||
              d.project !== project ||
              d.job !== job ||
              d.mode !== "live" ||
              d.preview !== false
            ) {
              throw new AccessDenied();
            }

            return {
              id: row.id,
              created: d.created,
              kind: d.kind,
              name: d.name,
              contact: d.contact,
              message: d.message
            };
          });

        return {
          items,
          next: page.size > 20
            ? page.docs[19].id
            : ""
        };
      })
    );
  } catch (error) {
    return failure(error);
  }
}

/* ==========================================
   PROCESS LIVE VISITOR ENQUIRY
   ========================================== */

export async function POST(req: Request) {
  try {
    const {
      release,
      ticket,
      kind,
      name,
      contact,
      message,
      consent
    } = await readJson(req, 8192);

    if (
      !hex(release) ||
      typeof ticket !== "string" ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(ticket) ||
      consent !== true ||
      !kinds.includes(kind) ||
      [name, contact, message].some(
        (v, i) =>
          typeof v !== "string" ||
          !v.trim() ||
          v.length > [100, 160, 1000][i] ||
          /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v)
      ) ||
      /[\r\n]/.test(name + contact)
    ) {
      throw new Blocked(
        "Check your details and consent."
      );
    }

    const phone = /^\+?\d{7,15}$/.test(
      contact.replace(/[ ()-]/g, "")
    );

    if (
      !phone &&
      (
        kind === "Callback" ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
          contact.trim()
        )
      )
    ) {
      throw new Blocked(
        "Enter a valid contact. Callbacks require a phone number."
      );
    }

    const db = database();

    const data = {
      kind,
      name: name.trim(),
      contact: contact.trim(),
      message: message.trim()
    };

    const reference = hash(
      JSON.stringify([release, ticket])
    );

    return reply(
      await db.runTransaction(async tx => {
        const { t, allowed } = await live(
          db,
          tx,
          release
        );

        if (!allowed.includes(kind)) {
          throw new AccessDenied();
        }

        const job = db.doc(
          "coreBuildJobs/" + t.job
        );

        const target = job
          .collection("liveEnquiries")
          .doc(reference);

        const rate = job
          .collection("settings")
          .doc("liveEnquiryRate");

        const [
          prior,
          usage,
          guard
        ] = await tx.getAll(
          target,
          rate,
          db.doc("settings/buildGuard")
        );

        const fingerprint = hash(
          JSON.stringify(data)
        );

        /* DUPLICATE SUBMISSION PROTECTION */

        if (prior.exists) {
          if (
            prior.get("fingerprint") !== fingerprint
          ) {
            throw new Blocked(
              "This submission was already saved. Reload for a new enquiry.",
              409
            );
          }

          return { reference };
        }

        /* CONTENT CHECK */

        if (
          inspect(
            Object.values(data).join(" "),
            guard.get("rules") ?? []
          ).action !== "allow"
        ) {
          throw new Blocked(
            "This enquiry requires review. Please revise your message.",
            422
          );
        }

        /* SUBMISSION RATE CONTROL */

        const now = Date.now();
        const minute = Math.floor(now / 60000);

        const count =
          usage.get("minute") === minute
            ? usage.get("count")
            : 0;

        if (
          !Number.isSafeInteger(count) ||
          count < 0 ||
          count >= 30
        ) {
          throw new Blocked(
            "Too many enquiries. Please retry in a minute.",
            429
          );
        }

        /* SAVE PRODUCTION ENQUIRY */

        tx.create(target, {
          ...data,
          fingerprint,
          release,
          job: t.job,
          owner: t.owner,
          project: t.project,
          mode: "live",
          preview: false,
          created: now,
          consentAt: now,
          status: "New",
          version: 1
        });

        /* ==================================
           AUTOMATED EMAIL NOTIFICATION QUEUE
           ================================== */

        const windowId = Math.floor(
          now / 600000
        );

        const notify =
          process.env.WEBSITE_ENQUIRY_MAIL_ENABLED ===
          "true";

        const queued =
          usage.get("mailWindow") ?? -1;

        if (notify && queued < windowId) {
          const key = hash(
            JSON.stringify([
              t.job,
              windowId
            ])
          );

          tx.create(
            db.doc(
              "coreWebsiteEnquiryMail/" + key
            ),
            {
              job: t.job,
              reference,
              created: now,
              due: (windowId + 1) * 600000,
              state: "queued",
              attempts: 0,
              checks: 0
            }
          );
        }

        /* UPDATE RATE AND NOTIFICATION WINDOW */

        tx.set(rate, {
          minute,
          count: count + 1,
          mailWindow: notify
            ? Math.max(queued, windowId)
            : queued
        });

        return { reference };
      })
    );
  } catch (error) {
    return failure(error);
  }
}
