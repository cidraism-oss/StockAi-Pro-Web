import {
  Resolver
} from "node:dns/promises";

import {
  isIP
} from "node:net";

import {
  identity
} from "@/lib/identity";

import {
  AccessDenied
} from "@/lib/productionAccess";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

import {
  websiteDomain,
  hostname
} from "@/lib/websiteDomain";

/* ==========================================
   STOCKAI-PRO
   CUSTOMER WEBSITE DOMAIN MANAGEMENT
   ========================================== */

function reply(
  data: object,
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

/* ==========================================
   NORMALISE HOSTING IP ADDRESSES
   ========================================== */

function address(ip: string) {
  if (isIP(ip) === 4) {
    return ip;
  }

  if (
    isIP(ip) === 6 &&
    !ip.includes("%")
  ) {
    return new URL(
      "https://[" + ip + "]/"
    ).hostname.slice(1, -1);
  }

  throw Error("Invalid address");
}

/* ==========================================
   VALIDATE CONFIGURED HOSTING ADDRESSES
   ========================================== */

function addresses(raw = "") {
  return [
    ...new Set(
      raw
        .split(",")
        .map(
          (s) => address(s.trim())
        )
    )
  ];
}

/* ==========================================
   CUSTOMER DNS ROUTING DIAGNOSTICS
   ========================================== */

async function routing(host: string) {
  let allowed: Set<string>;

  let targets: string[];

  try {
    /* LOAD AUTHORISED HOSTING ADDRESSES */

    allowed = new Set(
      addresses(
        process.env.STOCKAI_HTTPS_EDGE_IPS
      )
    );

    /* LOAD CUSTOMER-FACING DNS ADDRESSES */

    targets = addresses(
      process.env.STOCKAI_PUBLIC_DNS_IPS
    );

    /* PREVENT INVALID HOSTING INSTRUCTIONS */

    if (
      targets.length > 16 ||

      targets.some(
        (ip) => !allowed.has(ip)
      )
    ) {
      return {
        check:
          "configuration"
      };
    }
  } catch {
    return {
      check:
        "configuration"
    };
  }

  /* ========================================
     GENERATE CUSTOMER DNS INSTRUCTIONS
     ======================================== */

  const records = targets.map(
    (value) => ({
      type:
        isIP(value) === 4
          ? "A"
          : "AAAA",

      name:
        host,

      value
    })
  );

  /* ========================================
     CREATE CONTROLLED DNS RESOLVER
     ======================================== */

  const dns = new Resolver({
    tries:
      1,

    timeout:
      1800
  });

  const timer = setTimeout(
    () => dns.cancel(),
    3000
  );

  try {
    /* ======================================
       CHECK IPV4 AND IPV6 RECORDS
       ====================================== */

    const results = await Promise.all(
      (
        [
          "A",
          "AAAA"
        ] as const
      ).map(
        async (type) => {
          try {
            return await dns.resolve(
              host + ".",
              type
            );
          } catch (e) {
            const code =
              (e as NodeJS.ErrnoException).code;

            if (
              code === "ENODATA" ||
              code === "ENOTFOUND"
            ) {
              return [];
            }

            throw e;
          }
        }
      )
    );

    /* ======================================
       NORMALISE RETURNED DNS INFORMATION
       ====================================== */

    const ips = new Set(
      results
        .flat()
        .map(address)
    );

    /* ======================================
       VERIFY AUTHORISED HOSTING DESTINATIONS
       ====================================== */

    const match =
      ips.size > 0 &&

      ips.size <= 16 &&

      [...ips].every(
        (ip) => allowed.has(ip)
      );

    return {
      records,

      check:
        match
          ? "matched"
          : ips.size
            ? "different"
            : "missing"
    };
  } catch {
    return {
      records,

      check:
        "unavailable"
    };
  } finally {
    clearTimeout(timer);
  }
}

/* ==========================================
   AUTHENTICATED CUSTOMER DOMAIN API
   ========================================== */

export async function POST(req: Request) {
  try {
    /* VERIFY CUSTOMER IDENTITY */

    const user = await identity(req);

    if (user?.role !== "customer") {
      throw new AccessDenied();
    }

    /* READ CONTROLLED REQUEST BODY */

    const {
      id,
      action,
      host,
      confirm
    } = await readJson(
      req,
      2048
    );

    /* ======================================
       VALIDATE CUSTOMER REQUEST
       ====================================== */

    if (
      typeof id !== "string" ||

      !/^brief-[a-f0-9]{64}$/.test(id) ||

      ![
        "status",
        "save"
      ].includes(action) ||

      (
        action === "save" &&
        (
          confirm !== true ||
          typeof host !== "string"
        )
      )
    ) {
      return reply(
        {
          error:
            "Invalid domain request."
        },
        400
      );
    }

    /* ======================================
       RETRIEVE OR SAVE WEBSITE DOMAIN

       Existing ownership, payment and
       deployment verification remains
       handled by websiteDomain.
       ====================================== */

    const registration =
      await user.db.doc(
        "coreDomainRegistrations/" + id
      ).get();

    if (
      registration.exists &&
      registration.get("owner") !== user.uid
    ) {
      throw new AccessDenied();
    }

    if (
      registration.exists &&
      action === "save"
    ) {
      throw new Blocked(
        "Your paid domain is already selected.",
        409
      );
    }

    const info = await websiteDomain(
      user.db,

      id,

      user.uid,

      action === "save"
        ? host
        : undefined
    );

    /* ======================================
       VERIFIED CUSTOMER DOMAIN DIAGNOSTICS

       Only perform destination checks once
       domain ownership has been verified.
       ====================================== */

    if (
      info.kind === "existing" &&

      info.state === "verified" &&

      info.host
    ) {
      return reply({
        ...info,

        routing:
          await routing(
            hostname(info.host)
          )
      });
    }

    /* RETURN NORMAL DOMAIN INFORMATION */

    if (
      registration.get("managed") === true
    ) {
      return reply({
        kind:
          info.kind,

        state:
          info.state,

        host:
          registration.get(
            "registration.host"
          ),

        managed:
          true,

        dnsStatus:
          registration.get(
            "dnsStatus"
          ) ?? null
      });
    }

    return reply(info);
  } catch (e) {
    /* UNAUTHORISED DOMAIN REQUEST */

    if (e instanceof AccessDenied) {
      return reply(
        {
          error:
            "Domain setup unavailable for this account."
        },
        403
      );
    }

    /* CONTROLLED DOMAIN VALIDATION ERROR */

    if (e instanceof Blocked) {
      return reply(
        {
          error:
            e.message
        },
        e.status
      );
    }

    /* TEMPORARY DOMAIN SERVICE ERROR */

    return reply(
      {
        error:
          "Domain setup unavailable. Please try again."
      },
      503
    );
  }
}
