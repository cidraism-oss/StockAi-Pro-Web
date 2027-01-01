import "server-only";

import {
  createHash
} from "node:crypto";

import {
  isService,
  type Service
} from "./infrastructure";

const refs = {
  workers: [
    "WEBSITE_POOL_URL",
    "WEBSITE_POOL_TOKEN"
  ],

  localAI: [
    "WEBSITE_LOCAL_AI_URL",
    "WEBSITE_LOCAL_AI_TOKEN",
    "WEBSITE_LOCAL_AI_MODEL"
  ],

  training: [
    "WEBSITE_TRAINING_URL",
    "WEBSITE_TRAINING_TOKEN"
  ],

  storage: [
    "WEBSITE_S3_URL",
    "WEBSITE_S3_BUCKET",
    "WEBSITE_S3_REGION",
    "WEBSITE_S3_ACCESS_KEY",
    "WEBSITE_S3_SECRET_KEY"
  ],

  backups: [
    "WEBSITE_BACKUP_KEY"
  ],

  replica: [
    "WEBSITE_REPLICA_URL",
    "WEBSITE_REPLICA_TOKEN"
  ]
} as const;

export function resolveService<
  S extends Service
>(
  service: S
) {
  if (!isService(service)) {
    throw Error(
      "Unknown service"
    );
  }

  const values: Record<
    string,
    string
  > = {};

  for (
    const name of refs[service]
  ) {
    const value = process.env[name];

    if (
      !value ||
      value.trim() !== value ||
      /[\u0000-\u001f\u007f]/.test(
        value
      )
    ) {
      return null;
    }

    if (name.endsWith("_URL")) {
      try {
        const u = new URL(value);

        if (
          u.protocol !== "https:" ||
          u.username ||
          u.password ||
          u.search ||
          u.hash
        ) {
          return null;
        }
      } catch {
        return null;
      }
    }

    if (
      name === "WEBSITE_BACKUP_KEY" &&
      !/^[a-f0-9]{64}$/i.test(value)
    ) {
      return null;
    }

    values[name] = value;
  }

  return Object.freeze(
    values
  ) as Readonly<
    Record<
      typeof refs[S][number],
      string
    >
  >;
}

export function binding(
  service: Service
) {
  const values =
    resolveService(service);

  return values
    ? createHash("sha256")
        .update(
          JSON.stringify([
            service,
            values
          ])
        )
        .digest("hex")
    : null;
}
