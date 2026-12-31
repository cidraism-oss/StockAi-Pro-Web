export type Parcel = {
  sku: string;

  length: number;

  width: number;

  height: number;

  grams: number;
};

export type Settings = {
  enabled: boolean;

  pickup: string;

  courier: string;

  rates: {
    label: string;
    minor: number;
  }[];

  parcels: Parcel[];
};

export const empty: Settings = {
  enabled: false,

  pickup: "",

  courier: "",

  rates: [],

  parcels: []
};

function clean(
  s: string,
  max: number
) {
  if (
    typeof s !== "string" ||

    !s.trim() ||

    s.length > max ||

    /[\x00-\x1f\x7f]/.test(s)
  ) {
    throw Error();
  }

  return s.trim();
}

function integer(
  n: number,
  min = 1
) {
  if (
    !Number.isSafeInteger(n) ||

    n < min ||

    n > 10000000
  ) {
    throw Error();
  }

  return n;
}

export function validate(
  s: Settings
): Settings {
  if (
    typeof s.enabled !== "boolean" ||

    !Array.isArray(s.rates) ||

    !Array.isArray(s.parcels) ||

    s.rates.length > 12 ||

    s.parcels.length > 300
  ) {
    throw Error();
  }

  const pickup = s.pickup
    ? clean(s.pickup, 400)
    : "";

  const courier = s.courier
    ? clean(s.courier, 254)
    : "";

  if (
    courier &&
    !/^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$/.test(
      courier
    )
  ) {
    throw Error();
  }

  if (
    s.enabled &&
    (
      !pickup ||

      !courier ||

      !s.rates.length ||

      !s.parcels.length
    )
  ) {
    throw Error();
  }

  const rates = s.rates.map(
    (r) => ({
      label:
        clean(r.label, 60),

      minor:
        integer(r.minor, 0)
    })
  );

  const parcels = s.parcels.map(
    (p) => ({
      sku:
        clean(p.sku, 160),

      length:
        integer(p.length),

      width:
        integer(p.width),

      height:
        integer(p.height),

      grams:
        integer(p.grams)
    })
  );

  if (
    new Set(
      parcels.map((p) => p.sku)
    ).size !== parcels.length ||

    new Set(
      rates.map((r) => r.label)
    ).size !== rates.length
  ) {
    throw Error();
  }

  return {
    pickup,

    courier,

    enabled:
      s.enabled,

    rates,

    parcels
  };
}

export function options(
  s: Settings,
  version: string
) {
  return {
    version,

    rates:
      s.enabled
        ? s.rates
        : [],

    eligible:
      s.enabled
        ? s.parcels.map(
            (p) => p.sku
          )
        : []
  };
}

export function quote(
  s: Settings,

  version: string,

  choice:
    | {
        index: number;
        version: string;
        phone: string;
        address: string;
        minor: number;
      }
    | undefined,

  currency: string,

  lines: {
    sku: string;
    quantity: number;
  }[]
) {
  if (
    choice === undefined ||
    choice?.index === -1
  ) {
    return {
      method:
        "Collection",

      minor:
        0
    };
  }

  const rate =
    s.rates[choice.index];

  if (
    !s.enabled ||

    currency !== "ZAR" ||

    !Number.isInteger(choice.index) ||

    !rate ||

    choice.version !== version ||

    rate.minor !== choice.minor
  ) {
    throw Error();
  }

  const phone = clean(
    choice.phone,
    30
  );

  if (
    !/^\+?[0-9 ()-]+$/.test(phone) ||

    phone.replace(
      /\D/g,
      ""
    ).length < 7
  ) {
    throw Error();
  }

  const packages = lines.map(
    (l) => {
      const p = s.parcels.find(
        (p) => p.sku === l.sku
      );

      if (!p) {
        throw Error();
      }

      return {
        ...p,

        quantity:
          l.quantity
      };
    }
  );

  return {
    method:
      "Delivery",

    ...rate,

    address:
      clean(choice.address, 400),

    phone,

    packages,

    pickup:
      s.pickup,

    courier:
      s.courier
  };
}

export function matches(
  sum: number,
  fee: number,
  total: number
) {
  return (
    Number.isSafeInteger(fee) &&

    fee >= 0 &&

    Number.isSafeInteger(total) &&

    sum + fee === total
  );
}

export function recipients(
  status: string,
  method: string
) {
  return status !== "paid"
    ? []
    : method === "Delivery"
      ? [
          "buyer",
          "owner",
          "courier"
        ]
      : [
          "buyer",
          "owner"
        ];
}

export function message(
  role: string,

  id: string,

  d: any,

  total: number,

  currency: string,

  url: string
) {
  const f = d.fulfilment;

  const amount = (v: number) =>
    currency +
    " " +
    (v / 100).toFixed(2);

  const destination =
    f.method === "Delivery"
      ? [
          "Collect at " +
            f.pickup,

          "Deliver to " +
            d.name +
            ", " +
            f.address,

          "Phone " +
            f.phone,

          "Service " +
            f.label
        ]
      : [
          "Customer collection"
        ];

  if (role === "courier") {
    return [
      "Delivery request for order " + id,

      ...destination,

      ...f.packages.map(
        (
          p: Parcel & {
            quantity: number;
          }
        ) =>
          p.quantity +

          " × " +

          p.sku +

          " — each " +

          p.length +

          " × " +

          p.width +

          " × " +

          p.height +

          " cm, " +

          p.grams +

          " g"
      ),

      "Confirm receipt within 7 days",

      url
    ].join("\n");
  }

  return [
    role === "buyer"
      ? "Thank you for your purchase, " +
        d.name +
        "!"
      : "Paid order from " +
        d.name +
        " <" +
        d.email +
        ">",

    "Order " +
      id,

    "Payment " +
      d.paymentReference,

    ...d.receiptLines.map(
      (p: any) =>
        p.quantity +

        " × " +

        p.name +

        " (" +

        p.sku +

        ") " +

        amount(
          p.quantity * p.priceMinor
        )
    ),

    "Delivery fee " +
      amount(f.minor),

    "Paid " +
      amount(total),

    ...(
      role === "buyer"
        ? destination.slice(
            f.method === "Delivery"
              ? 1
              : 0
          )
        : destination
    )
  ].join("\n");
}
