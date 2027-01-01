import type {
  ModuleSpec
} from "./moduleRegistry";

export function resolveModules<
  T extends ModuleSpec
>(
  catalogue: readonly T[],
  requested: readonly string[]
) {
  const byId = new Map<string, T>();

  for (const item of catalogue) {
    if (
      !/^[a-z][a-z0-9_-]{0,63}$/.test(item.id) ||
      byId.has(item.id) ||
      !Number.isSafeInteger(item.version) ||
      item.version < 1
    ) {
      throw Error(
        "Invalid or duplicate module " + item.id
      );
    }

    byId.set(item.id, item);
  }

  if (
    new Set(requested).size !== requested.length
  ) {
    throw Error("Duplicate selection");
  }

  const active = new Set<string>();

  const done = new Set<string>();

  const ordered: T[] = [];

  function visit(id: string) {
    if (done.has(id)) {
      return;
    }

    const item = byId.get(id);

    if (!item) {
      throw Error(
        "Unknown module " + id
      );
    }

    if (active.has(id)) {
      throw Error(
        "Circular dependency " + id
      );
    }

    active.add(id);

    for (
      const dep of [...item.requires].sort()
    ) {
      visit(dep);
    }

    active.delete(id);

    done.add(id);

    ordered.push(item);
  }

  for (const id of [...requested].sort()) {
    visit(id);
  }

  for (const item of ordered) {
    for (const other of item.conflicts) {
      if (!byId.has(other)) {
        throw Error(
          "Unknown conflict " + other
        );
      }

      if (done.has(other)) {
        throw Error(
          "Conflicting modules " +
          item.id +
          " and " +
          other
        );
      }
    }
  }

  return Object.freeze(ordered);
}
