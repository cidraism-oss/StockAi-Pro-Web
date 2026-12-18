import {
  modules,
  schema
} from "./databaseSchema";

type Scope = {
  owner: string;

  project: string;

  mode: "test" | "live";

  delivery: "demo" | "production";

  approvedIds: readonly string[];
};

export function databasePlan(
  scope: Scope
) {
  const {
    owner,
    project,
    mode,
    delivery,
    approvedIds
  } = scope;

  for (const id of [
    owner,
    project
  ]) {
    if (
      typeof id !== "string" ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(id)
    ) {
      throw new Error(
        "Invalid database scope"
      );
    }
  }

  if (
    (
      mode !== "test" &&
      mode !== "live"
    ) ||
    (
      delivery !== "demo" &&
      delivery !== "production"
    ) ||
    !Array.isArray(approvedIds)
  ) {
    throw new Error(
      "Invalid database environment"
    );
  }

  const ids = new Set(
    approvedIds
  );

  if (
    ids.size !== approvedIds.length
  ) {
    throw new Error(
      "Duplicate module"
    );
  }

  const names = new Set<
    keyof typeof schema
  >([
    "auditEvents",
    "assistantMemory"
  ]);

  const approved = [
    ...ids
  ].sort();

  for (const id of approved) {
    if (
      typeof id !== "string" ||
      !Object.prototype.hasOwnProperty.call(
        modules,
        id
      )
    ) {
      throw new Error(
        "Unsupported database module"
      );
    }

    for (
      const dependency
      of modules[id].requires
    ) {
      if (
        !ids.has(dependency)
      ) {
        throw new Error(
          id +
          " requires " +
          dependency
        );
      }
    }

    for (
      const name
      of modules[id].records
    ) {
      names.add(name);
    }
  }

  const collections = [
    ...names
  ].sort().map(
    name => {
      const definition =
        schema[name];

      const fields:
        Record<string, string> =
          definition.fields;

      if (
        !fields[
          definition.index.equality
        ]
      ) {
        throw new Error(
          "Invalid index"
        );
      }

      for (
        const type
        of Object.values(fields)
      ) {
        const [
          kind,
          target
        ] = type.split(":");

        if (
          (
            kind === "ref" ||
            kind === "optionalRef"
          ) &&
          !names.has(
            target as keyof typeof schema
          )
        ) {
          throw new Error(
            "Missing reference for " +
            name
          );
        }
      }

      return {
        name,

        ...definition
      };
    }
  );

  return {
    version: 1,

    status: "planned",

    root: [
      "tenants",

      owner,

      "projects",

      project,

      "environments",

      mode + "-" + delivery
    ].join("/"),

    approved,

    collections,

    access: {
      default: "deny",

      clientAccess: false,

      server:
        "Verify tenant, project, environment, service and actor permissions per operation",

      assistantMemory:
        "Require opt-in and matching subject. Exclude expired entries and raw voice",

      audit:
        "Record changes without secrets or document contents"
    },

    validation: {
      requiredUnlessOptional: true,

      rejectUnknownFields: true,

      references:
        "Resolve existing document IDs within this root only",

      integers:
        "Safe integers only. uint includes zero",

      money:
        "Integer minor units in the declared currency",

      appendOnly:
        "Reject updates and deletes",

      ...(
        ids.has("ledger") && {
          journalLines: {
            minimum: 2,

            fields: {
              accountId:
                "ref:accounts",

              debitMinor:
                "uint",

              creditMinor:
                "uint"
            },

            checks: [
              "Exactly one positive side per line",

              "Account currency matches journal currency",

              "Equal debit and credit totals with safe integer arithmetic",

              "Enforce unique sourceKey atomically",

              "Reverse once with opposite entries linked to the original"
            ]
          }
        }
      ),

      ...(
        ids.has("booking") && {
          reservations:
            "Require startsAt before endsAt"
        }
      ),

      ...(
        ids.has("shop") && {
          orders:
            "Sum quantity times unitMinor in order currency"
        }
      )
    }
  };
}
