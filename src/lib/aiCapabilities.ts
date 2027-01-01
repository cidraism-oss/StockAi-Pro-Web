export const capabilities = {
  "catalogue.status": {
    module: "shop",
    feature: "shop",
    action: "explain",
    ownerOnly: false
  },

  "cart.status": {
    module: "shop",
    feature: "cart",
    action: "explain",
    ownerOnly: false
  },

  "booking.status": {
    module: "booking",
    feature: "booking",
    action: "explain",
    ownerOnly: false
  },

  "cart.enable": {
    module: "shop",
    feature: "cart",
    action: "draft",
    ownerOnly: true
  },

  "cart.disable": {
    module: "shop",
    feature: "cart",
    action: "draft",
    ownerOnly: true
  }
} as const;

export type Capability =
  keyof typeof capabilities;

export type Command = {
  id: Capability;
  owner: string;
  project: string;
  confirmation?: string;
};

export function parseCapability(
  value: unknown
): Command | null {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    return null;
  }

  const data = value as Record<
    string,
    unknown
  >;

  const {
    id,
    owner,
    project,
    confirmation
  } = data;

  const valid = (
    s: unknown
  ): s is string =>
    typeof s === "string" &&
    /^[a-zA-Z0-9_-]{1,128}$/.test(s) &&
    !/^__.*__$/.test(s);

  if (
    typeof id !== "string" ||
    !Object.hasOwn(capabilities, id) ||
    !valid(owner) ||
    !valid(project)
  ) {
    return null;
  }

  const key = id as Capability;

  if (
    Object.hasOwn(data, "confirmation")
  ) {
    if (
      capabilities[key].action !== "draft" ||
      Object.keys(data).length !== 5 ||
      data.confirm !== true ||
      typeof confirmation !== "string" ||
      !/^[a-f0-9]{64}$/.test(confirmation)
    ) {
      return null;
    }

    return {
      id: key,
      owner,
      project,
      confirmation
    };
  }

  if (Object.keys(data).length !== 3) {
    return null;
  }

  return {
    id: key,
    owner,
    project
  };
}
