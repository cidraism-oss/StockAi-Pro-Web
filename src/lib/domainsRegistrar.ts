import type { RegistrarConfig } from "./domainQuote";

const base = "https://api.domains.co.za/api/";

export function configured() {
  return Boolean(
    process.env.DOMAINS_USERNAME &&
    process.env.DOMAINS_PASSWORD
  );
}

async function request(
  path: string,
  params: Record<string, string>,
  token = "",
  get = false,
) {
  const body = new URLSearchParams(params);

  const response = await fetch(
    base + path + (get ? "?" + body : ""),
    {
      method: get ? "GET" : "POST",

      headers: token
        ? { Authorization: "Bearer " + token }
        : {},

      body: get ? undefined : body,

      cache: "no-store",

      redirect: "error",

      signal: AbortSignal.timeout(7500),
    },
  );

  if (!response.ok)
    throw Error("Registrar unavailable");

  return response.json();
}

export async function connect() {
  if (!configured()) throw Error();

  const r = await request("login", {
    username: process.env.DOMAINS_USERNAME!,
    password: process.env.DOMAINS_PASSWORD!,
  });

  if (
    r.intReturnCode !== 1 ||
    typeof r.token !== "string" ||
    !r.token
  )
    throw Error();

  return r.token as string;
}

export async function available(
  host: string,
  token: string,
) {
  const [sld, ...rest] = host.split("."),
    tld = rest.join(".");

  const r = await request(
    "domain/check",
    { sld, tld },
    token,
    true,
  );

  return (
    [0, 1].includes(r.intReturnCode) &&
    r.sld === sld &&
    r.tld === tld &&
    [true, "true"].includes(r.isAvailable) &&
    [false, "false"].includes(r.isPremium)
  );
}

export type Contact = {
  name: string;
  email: string;
  country: string;
  province: string;
  phone: string;
  postal: string;
  address: string;
  city: string;
};

export function contact(input: Contact): Contact {
  const clean = (v: string) => {
    if (
      typeof v !== "string" ||
      !v.trim() ||
      v.length > 120 ||
      /[\x00-\x1f\x7f]/.test(v)
    )
      throw Error();

    return v.trim();
  };

  const name = clean(input.name),
    email = clean(input.email),
    country = clean(input.country).toUpperCase(),
    phone = clean(input.phone);

  if (
    !/^[A-Z]{2}$/.test(country) ||
    !/^\+\d{1,3}\.\d{6,14}$/.test(phone) ||
    !/^\S+@[^@\s]+\.\S+$/.test(email)
  )
    throw Error();

  return {
    name,
    email,
    country,
    phone,
    province: clean(input.province),
    postal: clean(input.postal),
    address: clean(input.address),
    city: clean(input.city),
  };
}

export async function register(
  host: string,
  c: RegistrarConfig,
  person: Contact,
  token: string,
) {
  if (
    !c.enabled ||
    (!c.managed && (!c.ns1 || !c.ns2)) ||
    !token
  )
    throw Error();

  const p = contact(person),
    [sld, ...parts] = host.split(".");

  const r = await request(
    "domain",
    {
      sld,

      tld: parts.join("."),

      period: "1",

      ...(c.managed
        ? { dns: "managed" }
        : {
            dns: "custom",
            ns1: c.ns1,
            ns2: c.ns2,
          }),

      registrantName: p.name,

      registrantEmail: p.email,

      registrantCountry: p.country,

      registrantProvince: p.province,

      registrantContactNumber: p.phone,

      registrantPostalCode: p.postal,

      registrantAddress1: p.address,

      registrantCity: p.city,
    },
    token,
  );

  if (
    typeof r.strUUID !== "string" ||
    !r.strUUID ||
    r.strDomainName !== host ||
    ![1, 2].includes(r.intReturnCode)
  )
    throw Error();

  return {
    status:
      r.intReturnCode === 1
        ? "registered"
        : "pending",

    receipt: r.strUUID,
  };
}

import { randomUUID } from "node:crypto";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  off,
  settings
} from "./domainQuote";

import {
  Blocked,
  readJson
} from "./uploadShield";

export async function registrarControls(
  db: Firestore,
  uid: string,
  req: Request,
) {
  const ref = db.doc(
    "settings/domainRegistrar"
  );

  if (req.method === "GET")
    return {
      config:
        (await ref.get()).get("config") ?? off,

      configured: configured(),
    };

  const body = await readJson(req, 8192);

  let config;

  try {
    config = settings(body, randomUUID());
  } catch {
    throw new Blocked(
      "Check nameservers, suffixes and prices."
    );
  }

  if (config.enabled) {
    try {
      await connect();
    } catch {
      throw new Blocked(
        "Registrar login failed. Check server credentials.",
        409,
      );
    }
  }

  const next = config;

  await db.runTransaction(async (tx) => {
    const old = await tx.get(ref);

    if (
      (old.get("config.version") ?? "") !==
      body.version
    )
      throw new Blocked(
        "Settings changed. Reload first.",
        409,
      );

    tx.set(ref, {
      config: next,
      updatedBy: uid,
      updatedAt: Date.now(),
    });
  });

  return {
    config: next,
    configured: configured(),
  };
}

import { isIP } from "node:net";

type RecordValue = {
  type: string;
  name: string;
  content: string;
};

function parts(host: string) {
  const [sld, ...rest] = host.split(".");

  return {
    sld,
    tld: rest.join("."),
  };
}

export function missingRecords(
  host: string,
  txt: string,
  records: RecordValue[],
  targets: string[],
  allowed: string[],
) {
  if (
    !/^stockai-verify=[a-f0-9]{48}$/.test(txt) ||
    !targets.length ||
    targets.length > 16 ||
    targets.some(
      (ip) =>
        !isIP(ip) ||
        !allowed.includes(ip)
    )
  )
    throw Error();

  const desired = [
    ...new Set(targets)
  ].map((content) => ({
    type:
      isIP(content) === 4
        ? "A"
        : "AAAA",

    name: host,

    content,
  }));

  desired.push({
    type: "TXT",

    name: "_stockai." + host,

    content: txt,
  });

  for (const r of records) {
    const name = r.name
      .toLowerCase()
      .replace(/\.$/, "");

    if (
      (
        name === host ||
        name === "_stockai." + host
      ) &&
      r.type === "CNAME"
    )
      throw Error();

    if (
      name === host &&
      ["A", "AAAA"].includes(r.type) &&
      !targets.includes(r.content)
    )
      throw Error();

    if (
      name === "_stockai." + host &&
      r.type === "TXT" &&
      r.content.replace(/^"|"$/g, "") !== txt
    )
      throw Error();
  }

  return desired.filter(
    (d) =>
      !records.some(
        (r) =>
          r.name
            .toLowerCase()
            .replace(/\.$/, "") === d.name &&

          r.type === d.type &&

          r.content.replace(/^"|"$/g, "") ===
            d.content,
      ),
  );
}

export async function syncDomain(
  host: string,
  submitted: number,
  token: string,
  txt?: string,
) {
  const params = parts(host);

  const info = await request(
    "domain",
    params,
    token,
    true,
  );

  if (
    info.intReturnCode !== 1 ||
    info.strDomainName !== host ||
    info.strStatus !== "ok" ||
    !Number.isFinite(info.intCrDate) ||
    info.intCrDate * 1000 <
      submitted - 300000 ||
    !(info.intExDate * 1000 > Date.now())
  )
    throw Error();

  if (!txt) return "registered";

  if (String(info.strDns) !== "1")
    throw Error();

  const records = await request(
    "domain/dns",
    params,
    token,
    true,
  );

  if (
    records.intReturnCode !== 1 ||
    !Array.isArray(records.arrRecords)
  )
    throw Error();

  const split = (s = "") =>
    s
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);

  const missing = missingRecords(
    host,

    txt,

    records.arrRecords,

    split(
      process.env.STOCKAI_PUBLIC_DNS_IPS
    ),

    split(
      process.env.STOCKAI_HTTPS_EDGE_IPS
    ),
  );

  if (!missing.length)
    return "configured";

  const result = await request(
    "domain/dns/entry",

    {
      ...params,
      ...missing[0],
    },

    token,
  );

  if (
    ![1, 2].includes(result.intReturnCode)
  )
    throw Error();

  return "propagating";
}
