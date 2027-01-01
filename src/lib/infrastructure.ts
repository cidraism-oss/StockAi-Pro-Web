import "server-only";

export const services = [
  "workers",
  "localAI",
  "training",
  "storage",
  "backups",
  "replica"
] as const;

export type Service =
  typeof services[number];

export type Switches =
  Record<Service, boolean>;

export type State = {
  version: number;
  enabled: Switches;
};

export const fields: Record<
  Service,
  string
> = {
  workers:
    "websiteWorkerPool",

  localAI:
    "localAI",

  training:
    "websiteModelTraining",

  storage:
    "websiteOffsiteStorage",

  backups:
    "websiteOffsiteBackups",

  replica:
    "websiteDatabaseReplica"
};

export const needs: Record<
  Service,
  Service[]
> = {
  workers: [],

  localAI: [],

  training: [
    "workers",
    "localAI"
  ],

  storage: [],

  backups: [
    "storage"
  ],

  replica: [
    "backups"
  ]
};

export function isService(
  v: unknown
): v is Service {
  return (
    typeof v === "string" &&
    services.some(
      s => s === v
    )
  );
}

export function infrastructure(
  raw: Record<string, unknown> = {}
): State {
  const v =
    raw.websiteInfrastructureVersion;

  if (
    v !== undefined &&
    (
      typeof v !== "number" ||
      !Number.isSafeInteger(v) ||
      v < 0
    )
  ) {
    throw Error(
      "Invalid infrastructure version"
    );
  }

  const enabled = {} as Switches;

  for (const s of services) {
    const value =
      raw[fields[s]];

    if (
      value !== undefined &&
      typeof value !== "boolean"
    ) {
      throw Error(
        "Invalid infrastructure switch"
      );
    }

    enabled[s] = value === true;
  }

  return {
    version: v ?? 0,
    enabled
  };
}

export function change(
  before: State,
  target: Service,
  on: boolean
) {
  const enabled = {
    ...before.enabled,
    [target]: on
  };

  if (!on) {
    const queue = [target];

    for (const parent of queue) {
      for (const s of services) {
        if (
          needs[s].includes(parent) &&
          !queue.includes(s)
        ) {
          enabled[s] = false;

          queue.push(s);
        }
      }
    }
  }

  const changed = services.filter(
    s =>
      enabled[s] !==
      before.enabled[s]
  );

  const version =
    before.version + 1;

  if (
    !Number.isSafeInteger(version)
  ) {
    throw Error(
      "Version exhausted"
    );
  }

  const patch: Record<
    string,
    boolean | number
  > = {
    websiteInfrastructureVersion:
      version
  };

  for (const s of changed) {
    patch[fields[s]] =
      enabled[s];
  }

  return {
    after: {
      version,
      enabled
    },

    patch,

    changed
  };
}
