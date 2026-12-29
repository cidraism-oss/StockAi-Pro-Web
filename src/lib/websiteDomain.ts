import "server-only";

import {
  randomBytes
} from "node:crypto";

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

/* ==========================================
   STOCKAI-PRO
   CUSTOMER WEBSITE DOMAIN MANAGEMENT
   ========================================== */

const zone =
  "sites.stockai-pro.co.za";

/* RESERVED PLATFORM AND NON-PUBLIC DOMAINS */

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

/* ==========================================
   VALIDATE CUSTOMER-OWNED HOSTNAME
   ========================================== */

export function hostname(
  value: unknown
) {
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
        !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(
          s
        )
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

/* ==========================================
   CUSTOMER WEBSITE DOMAIN ALLOCATION
   ========================================== */

export async function websiteDomain(
  db: Firestore,
  job: string,
  owner: string,
  requested?: unknown,
  scheduledId?: string
) {
  /* VERIFY ORIGINAL WEBSITE JOB */

  if (
    !/^brief-[a-f0-9]{64}$/.test(job) ||

    typeof owner !== "string" ||

    !owner
  ) {
    throw new AccessDenied();
  }

  return db.runTransaction(
    async (tx) => {
      /* ======================================
         VERIFY CUSTOMER ACCOUNT
         ====================================== */

      await checkAccount(
        db,
        tx,
        owner
      );

      /* ======================================
         RETRIEVE ORIGINAL AGREEMENT AND PAYMENT
         ====================================== */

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

      /* ======================================
         VERIFY COMMERCIAL ELIGIBILITY
         ====================================== */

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

        a.paymentStatus !==
          "verified" ||

        p.state !== "verified" ||

        p.mode !== "live" ||

        p.uid !== owner ||

        p.id !== job ||

        p.project !== project ||

        !p.reference ||

        p.reference !==
          a.paymentReference ||

        !p.digest ||

        p.digest !== a.digest ||

        !Number.isSafeInteger(
          p.amount
        ) ||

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

      /* ======================================
         VERIFY PLATFORM OPERATING STATUS
         ====================================== */

      if (
        !platform.exists ||

        platform.get("maintenance") ===
          true ||

        flags.get("core") !== true ||

        flags.get("website") !== true
      ) {
        throw new Blocked(
          "Domain setup is paused.",
          503
        );
      }

      /* ======================================
         RETRIEVE CUSTOMER DOMAIN RECORD
         ====================================== */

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

      /* VERIFY EXISTING DOMAIN OWNERSHIP */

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

      /* PREVENT CUSTOMER PACKAGE CHANGES */

      if (
        requested !== undefined &&
        kind !== "existing"
      ) {
        throw new Blocked(
          "Your agreement uses an automatic subdomain.",
          409
        );
      }

      /* ======================================
         GENERATE UNIQUE PLATFORM SUBDOMAIN
         ====================================== */

      const automatic =
        "site-" +
        hash(project).slice(0, 20) +
        "." +
        zone;

      /* ======================================
         IDENTIFY REQUIRED WEBSITE ADDRESS
         ====================================== */

      const host =
        kind === "subdomain"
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

      const changed =
        old?.host !== host;

      /* ======================================
         PROTECT VERIFIED WEBSITE DOMAINS
         ====================================== */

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

      /* ======================================
         CHECK GLOBAL WEBSITE HOSTNAME REGISTRY
         ====================================== */

      const registry = db.doc(
        "coreWebsiteHostnames/" + host
      );

      const taken =
        await tx.get(registry);

      if (
        taken.exists &&
        (
          taken.get("reviewId") !== id ||

          taken.get("project") !==
            project ||

          taken.get("owner") !==
            owner ||

          taken.get("host") !== host
        )
      ) {
        throw new Blocked(
          "This address is already allocated.",
          409
        );
      }

      /* ======================================
         VERIFY HOSTING PROCESS STATUS
         ====================================== */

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

      /* ======================================
         VERIFY SUCCESSFUL PRIVATE HOSTING TEST
         ====================================== */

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
          check.get("reason") !==
            "passed" ||

          check.get("digest") !==
            spec.digest ||

          check.get("image") !==
            spec.image ||

          check.get("pagesExpected") !==
            d.pagesExpected ||

          !Number.isInteger(
            d.pagesExpected
          ) ||

          d.pagesExpected < 1 ||

          check.get("pagesChecked") !==
            d.pagesExpected ||

          d.pagesChecked !==
            d.pagesExpected
        ) {
          throw new AccessDenied();
        }
      }

      /* ======================================
         GENERATE DNS OWNERSHIP VERIFICATION

         Preserve the existing verification
         value unless the hostname changes.
         ====================================== */

      const now = Date.now();

      const txt =
        kind === "existing"
          ? changed
            ? "stockai-verify=" +
              randomBytes(24)
                .toString("hex")
            : old?.txt
          : null;

      const identity = {
        owner,

        project,

        job,

        reviewId: id,

        host,

        kind
      };

      /* ======================================
         RESERVE PLATFORM-OWNED SUBDOMAINS

         Customer-owned domains are only
         allocated globally after successful
         DNS ownership verification.
         ====================================== */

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

      /* ======================================
         SAVE CUSTOMER DOMAIN REQUIREMENTS
         ====================================== */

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

      /* ======================================
         PROGRESS TO DNS VERIFICATION
         ====================================== */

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

      /* ======================================
         RETURN CUSTOMER DOMAIN STATUS
         ====================================== */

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
