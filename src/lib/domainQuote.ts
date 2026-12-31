export type RegistrarConfig = {
  managed?: boolean;
  enabled: boolean;
  ns1: string;
  ns2: string;
  rates: {
    suffix: string;
    cost: number;
    price: number;
    renewal: number;
  }[];
  version: string;
};

export type Registration = {
  host: string;
  price: number;
  renewal: number;
  version: string;
};

export const off: RegistrarConfig = {
  enabled: false,
  ns1: "",
  ns2: "",
  rates: [],
  version: "",
};

const label =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export function dnsName(value: string) {
  if (typeof value !== "string") {
    throw Error();
  }

  const name =
    value.trim().toLowerCase();

  const parts =
    name.split(".");

  if (
    name.length > 253 ||

    parts.length < 2 ||

    !parts.every(
      (x) =>
        label.test(x) &&
        !x.startsWith("xn--")
    ) ||

    !/^[a-z]{2,63}$/.test(
      parts.at(-1)!
    )
  ) {
    throw Error();
  }

  return name;
}

export function settings(
  input: RegistrarConfig,
  version: string
): RegistrarConfig {
  if (
    typeof input.enabled !== "boolean" ||

    !Array.isArray(input.rates) ||

    input.rates.length > 20
  ) {
    throw Error();
  }

  const ns1 = input.ns1
    ? dnsName(input.ns1)
    : "";

  const ns2 = input.ns2
    ? dnsName(input.ns2)
    : "";

  if (
    input.enabled &&
    (
      (
        !input.managed &&
        (
          !ns1 ||
          !ns2 ||
          ns1 === ns2
        )
      ) ||

      !input.rates.length ||

      (
        input.managed !== undefined &&
        typeof input.managed !== "boolean"
      )
    )
  ) {
    throw Error();
  }

  const rates = input.rates.map(
    ({
      suffix,
      cost,
      price,
      renewal
    }) => {
      const t =
        dnsName("shop." + suffix)
          .slice(5);

      if (
        ![
          "co.za",
          "org.za",
          "net.za",
          "com",
          "net",
          "org"
        ].includes(t) ||

        ![
          cost,
          price,
          renewal
        ].every(
          (n) =>
            Number.isSafeInteger(n) &&
            n > 0 &&
            n <= 10000000
        ) ||

        price < cost
      ) {
        throw Error();
      }

      return {
        suffix: t,
        cost,
        price,
        renewal
      };
    }
  );

  if (
    new Set(
      rates.map(r => r.suffix)
    ).size !== rates.length
  ) {
    throw Error();
  }

  return {
    managed: input.managed === true,

    enabled: input.enabled,

    ns1,

    ns2,

    rates,

    version
  };
}

export function offer(
  c: RegistrarConfig,
  name: string
): Registration {
  const host =
    dnsName(name);

  if (
    [
      "stockai-pro.co.za",
      "example.com",
      "example.org",
      "example.net"
    ].includes(host)
  ) {
    throw Error();
  }

  const rate = c.rates.find(
    (r) =>
      r.suffix ===
      host.slice(
        host.indexOf(".") + 1
      )
  );

  if (
    !c.enabled ||
    !rate ||
    !c.version
  ) {
    throw Error();
  }

  return {
    host,

    price: rate.price,

    renewal: rate.renewal,

    version: c.version
  };
}

export function current(
  c: RegistrarConfig,
  q: Registration
) {
  const x = offer(
    c,
    q.host
  );

  if (
    x.host !== q.host ||

    x.price !== q.price ||

    x.renewal !== q.renewal ||

    x.version !== q.version
  ) {
    throw Error();
  }

  return c.rates.find(
    (r) =>
      r.suffix ===
      x.host.slice(
        x.host.indexOf(".") + 1
      )
  )!;
}

export function description(
  q: Registration
) {
  return (
    q.host +

    " · year 1 registration · renewal currently R" +

    (q.renewal / 100).toFixed(2) +

    "/year"
  );
}
