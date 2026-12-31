import "server-only";

import {
  randomBytes
} from "node:crypto";

import {
  Resolver
} from "node:dns/promises";

import {
  isIP
} from "node:net";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  hash
} from "./previewAccess.mjs";

import {
  checkAccount,
  AccessDenied
} from "./productionAccess";

import {
  Blocked
} from "./uploadShield";

const zone = "sites.stockai-pro.co.za";

const reserved = [
  "stockai-pro.co.za",
  "localhost",
  "local",
  "internal",
  "test",
  "invalid",
  "example",
  "example.com",
  "example.org",
  "example.net",
  "onion",
  "arpa"
];

export function hostname(value: unknown) {
  const host =
    typeof value === "string"
      ? value
          .trim()
          .toLowerCase()
          .replace(/\.$/, "")
      : "";

  const labels = host.split(".");

  if (
    host.length > 240 ||

    labels.length < 2 ||

    isIP(host) ||

    !/^[a-z]{2,63}$/.test(
      labels.at(-1)!
    ) ||

    labels.some(
      (s) =>
        !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s)
    ) ||

    reserved.some(
      (s) =>
        host === s ||
        host.endsWith("." + s)
    )
  ) {
    throw new Blocked(
      "Enter a public hostname without https://, a port or a path.",
      400
    );
  }

  return host;
}

async function lookup(
  db: Firestore,
  id: string,
  owner: string,
  job: string
) {
  if (!/^[a-f0-9]{64}$/.test(id)) {
    throw new AccessDenied();
  }

  const row = (
    await db.doc(
      "coreWebsiteDomains/" + id
    ).get()
  ).data();

  if (
    !row ||

    row.kind !== "existing" ||

    row.state !== "pending_dns" ||

    row.owner !== owner ||

    row.job !== job ||

    row.reviewId !== id ||

    row.nextCheckAt > Date.now()
  ) {
    return null;
  }

  const host = hostname(row.host);

  const txt = row.txt;

  if (
    host !== row.host ||

    typeof txt !== "string" ||

    !/^stockai-verify=[a-f0-9]{48}$/.test(txt)
  ) {
    throw new AccessDenied();
  }

  const resolver = new Resolver({
    timeout: 1500,
    tries: 1
  });

  const timer = setTimeout(
    () => resolver.cancel(),
    2500
  );

  try {
    const records =
      await resolver.resolveTxt(
        "_stockai." + host + "."
      );

    return {
      host,

      txt,

      ok: records.some(
        (parts) => parts.join("") === txt
      )
    };
  } catch {
    return {
      host,
      txt,
      ok: false
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function websiteDomain(
  db: Firestore,
  job: string,
  owner: string,
  requested?: unknown,
  scheduledId?: string
) {
  if (
    !/^brief-[a-f0-9]{64}$/.test(job) ||

    typeof owner !== "string" ||

    !owner
  ) {
    throw new AccessDenied();
  }

  const proof =
    scheduledId !== undefined &&
    requested === undefined
      ? await lookup(
          db,
          scheduledId,
          owner,
          job
        )
      : null;

  return db.runTransaction(
    async (tx) => {
      await checkAccount(
        db,
        tx,
        owner
      );

      const [
        agreement,
        payment,
        platform,
        flags
      ] = await tx.getAll(
        db.doc(
          "coreAgreements/" + job
        ),

        db.doc(
          "coreWebsitePayments/" + job
        ),

        db.doc(
          "settings/platform"
        ),

        db.doc(
          "settings/coreEngines"
        )
      );

      const a = agreement.data();

      const p = payment.data();

      const id =
        a?.approval?.reviewId;

      const project =
        "project-" +
        hash(
          JSON.stringify([
            owner,
            job,
            "live"
          ])
        );

      const kind =
        a?.terms?.domain;

      if (
        !a ||

        !p ||

        owner ===
          process.env.CORE_TEST_CUSTOMER_UID ||

        a.owner !== owner ||

        a.terms?.id !== job ||

        a.terms.mode !== "live" ||

        a.terms.engine !== "website" ||

        ![
          "existing",
          "subdomain"
        ].includes(kind) ||

        a.receipt?.project !== project ||

        a.paymentStatus !== "verified" ||

        p.state !== "verified" ||

        p.mode !== "live" ||

        p.uid !== owner ||

        p.id !== job ||

        p.project !== project ||

        !p.reference ||

        p.reference !== a.paymentReference ||

        !p.digest ||

        p.digest !== a.digest ||

        !Number.isSafeInteger(p.amount) ||

        p.amount <= 0 ||

        p.amount !== a.terms.price ||

        p.amount !== a.receipt.price ||

        typeof id !== "string" ||

        !/^[a-f0-9]{64}$/.test(id) ||

        id !== hash(
          JSON.stringify([
            "live",
            owner,
            project,
            job,
            a.approval.receipt
          ])
        ) ||

        (
          scheduledId !== undefined &&
          scheduledId !== id
        )
      ) {
        throw new AccessDenied();
      }

      if (
        !platform.exists ||

        platform.get("maintenance") === true ||

        flags.get("core") !== true ||

        flags.get("website") !== true
      ) {
        throw new Blocked(
          "Domain setup is paused.",
          503
        );
      }

      const ref = db.doc(
        "coreWebsiteDomains/" + id
      );

      const deployment = db.doc(
        "coreWebsiteDeployments/" + id
      );

      const [
        record,
        row
      ] = await tx.getAll(
        ref,
        deployment
      );

      const old = record.data();

      const d = row.data();

      if (
        old &&
        (
          old.owner !== owner ||

          old.project !== project ||

          old.job !== job ||

          old.kind !== kind ||

          old.reviewId !== id
        )
      ) {
        throw new AccessDenied();
      }

      if (
        requested !== undefined &&
        kind !== "existing"
      ) {
        throw new Blocked(
          "Your agreement uses an automatic subdomain.",
          409
        );
      }

      const automatic =
        "site-" +
        hash(project).slice(0, 20) +
        "." +
        zone;

      const registration =
        a.terms.registration;

      if (registration) {
        const record = await tx.get(
          db.doc(
            "coreDomainRegistrations/" + job
          )
        );

        if (
          record.get("owner") !== owner ||

          record.get("reference") !==
            p.reference ||

          record.get("registration.host") !==
            registration.host ||

          (
            requested !== undefined &&
            hostname(requested) !==
              registration.host
          )
        ) {
          throw new AccessDenied();
        }

        if (
          record.get("status") !== "registered"
        ) {
          return {
            kind,

            state:
              "awaiting_registration"
          };
        }
      }

      const host = registration
        ? hostname(registration.host)
        : kind === "subdomain"
          ? automatic
          : requested === undefined
            ? old?.host
            : hostname(requested);

      if (!host) {
        return {
          kind,

          state:
            "needs_hostname"
        };
      }

      if (
        kind === "existing" &&
        hostname(host) !== host
      ) {
        throw new AccessDenied();
      }

      const changed =
        old?.host !== host;

      if (
        old &&
        old.state !== "pending_dns"
      ) {
        if (changed) {
          throw new Blocked(
            "This domain is already locked.",
            409
          );
        }

        return {
          kind,

          host,

          state:
            old.state
        };
      }

      const registry = db.doc(
        "coreWebsiteHostnames/" + host
      );

      const taken =
        await tx.get(registry);

      if (
        taken.exists &&
        (
          taken.get("reviewId") !== id ||

          taken.get("project") !== project ||

          taken.get("owner") !== owner ||

          taken.get("host") !== host
        )
      ) {
        throw new Blocked(
          "This address is already allocated.",
          409
        );
      }

      const ready =
        d?.status === "awaiting_domain" ||
        d?.status === "awaiting_dns";

      if (
        changed &&
        d &&
        ![
          "awaiting_hosting",
          "hosting_checking",
          "awaiting_domain",
          "awaiting_dns"
        ].includes(d.status)
      ) {
        throw new Blocked(
          "Domain changes are unavailable at this stage.",
          409
        );
      }

      if (ready) {
        const spec = d.spec;

        const token =
          d.hostingCheck;

        if (
          d.deploymentAuthorised !== false ||

          d.reason !== "passed" ||

          spec?.owner !== owner ||

          spec.project !== project ||

          spec.job !== job ||

          spec.mode !== "live" ||

          spec.reviewId !== id ||

          spec.domain !== kind ||

          spec.receipt !==
            a.approval.receipt ||

          typeof token !== "string" ||

          !/^[a-f0-9-]{36}$/.test(token)
        ) {
          throw new AccessDenied();
        }

        const check = await tx.get(
          deployment
            .collection("hostingChecks")
            .doc(token)
        );

        if (
          check.get("reason") !== "passed" ||

          check.get("digest") !== spec.digest ||

          check.get("image") !== spec.image ||

          check.get("pagesExpected") !==
            d.pagesExpected ||

          !Number.isInteger(d.pagesExpected) ||

          d.pagesExpected < 1 ||

          check.get("pagesChecked") !==
            d.pagesExpected ||

          d.pagesChecked !== d.pagesExpected
        ) {
          throw new AccessDenied();
        }
      }

      const now = Date.now();

      const txt =
        kind === "existing"
          ? changed
            ? "stockai-verify=" +
              randomBytes(24).toString("hex")
            : old?.txt
          : null;

      const identity = {
        owner,

        project,

        job,

        reviewId:
          id,

        host,

        kind
      };

      // Ownership verification is performed by
      // the authenticated scheduled release process.

      if (
        scheduledId === id &&

        requested === undefined &&

        ready &&

        !changed &&

        d.status === "awaiting_dns" &&

        d.hostname === host
      ) {
        const automaticProof =
          kind === "subdomain" &&

          host === automatic &&

          taken.get("state") === "reserved" &&

          taken.get("job") === job &&

          taken.get("kind") === kind;

        const current =
          kind === "existing" &&

          proof &&

          proof.host === host &&

          proof.txt === txt &&

          !(old?.nextCheckAt > now);

        if (
          automaticProof ||
          (
            current &&
            proof.ok &&
            !taken.exists
          )
        ) {
          const method = automaticProof
            ? "platform_reservation"
            : "dns_txt";

          const verified = {
            ...identity,

            method,

            state:
              "verified",

            verifiedAt:
              now
          };

          if (automaticProof) {
            tx.update(
              registry,
              verified
            );
          } else {
            tx.create(
              registry,
              {
                ...verified,

                createdAt:
                  now
              }
            );
          }

          tx.update(
            ref,
            {
              ...verified,

              updated:
                now,

              nextCheckAt:
                null
            }
          );

          tx.update(
            deployment,
            {
              status:
                "awaiting_routing",

              domainVerifiedAt:
                now,

              domainMethod:
                method
            }
          );

          return {
            kind,

            host,

            state:
              "verified"
          };
        }

        // Retry DNS verification with a delay
        // that increases to a maximum of one hour.

        if (current && !proof.ok) {
          const attempts = Math.min(
            1000000,

            (Number(old?.attempts) || 0) + 1
          );

          const delay = Math.min(
            3600000,

            60000 *
              2 ** Math.min(
                6,
                attempts - 1
              )
          );

          tx.update(
            ref,
            {
              attempts,

              nextCheckAt:
                now + delay,

              updated:
                now
            }
          );
        }
      }

      // Only the platform's own subdomains
      // can be reserved before ownership proof.

      if (
        kind === "subdomain" &&
        !taken.exists
      ) {
        tx.create(
          registry,
          {
            ...identity,

            state:
              "reserved",

            createdAt:
              now
          }
        );
      }

      if (changed) {
        tx.set(
          ref,
          {
            ...identity,

            txt,

            state:
              "pending_dns",

            createdAt:
              old?.createdAt ?? now,

            updated:
              now
          }
        );
      }

      if (
        ready &&
        (
          d.status === "awaiting_domain" ||
          changed
        )
      ) {
        tx.update(
          deployment,
          {
            status:
              "awaiting_dns",

            hostname:
              host,

            domainUpdatedAt:
              now
          }
        );
      }

      return {
        kind,

        host,

        state:
          "pending_dns",

        txt,

        hostingReady:
          ready
      };
    }
  );
}
