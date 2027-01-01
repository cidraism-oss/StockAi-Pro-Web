import { rules } from "./briefRules";

import {
  modules,
  schema,
  financialModule
} from "./databaseSchema";

import {
  websiteCapability
} from "./websiteCapabilities";

export type ModuleSpec = {
  id: string;
  version: number;
  requires: readonly string[];
  conflicts: readonly string[];
};

export function websiteRegistry() {
  const ids = Object.keys(rules).sort();

  if (
    ids.length !== Object.keys(modules).length
  ) {
    throw Error(
      "Feature and database registries differ"
    );
  }

  return Object.freeze(
    ids.map(id => {
      if (
        !/^[a-z][a-z0-9_-]{0,63}$/.test(id) ||
        !Object.hasOwn(modules, id)
      ) {
        throw Error(
          "Unknown website module " + id
        );
      }

      const [
        title,
        kind,
        ,
        setup,
        recurring,
        deps = []
      ] = rules[id];

      const {
        requires,
        records
      } = modules[id];

      const dependencies = [
        ...new Set([
          ...requires,
          ...deps
        ])
      ].sort();

      if (
        dependencies.some(
          dep =>
            !ids.includes(dep) ||
            dep === id
        ) ||

        records.some(
          key => !Object.hasOwn(schema, key)
        )
      ) {
        throw Error(
          "Invalid module definition " + id
        );
      }

      const capability =
        kind === "CORE module"
          ? "core"
          : websiteCapability(id, kind);

      const needsReview =
        financialModule(id) ||
        capability === "review";

      return Object.freeze({
        id,

        version: 1,

        title,

        kind,

        setup,

        recurring,

        capability,

        needsReview,

        requires: Object.freeze(
          dependencies
        ),

        conflicts: Object.freeze(
          [] as string[]
        ),

        records: Object.freeze(
          [...records].sort()
        )
      });
    })
  );
}
