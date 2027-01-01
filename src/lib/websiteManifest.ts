import {
  createHash
} from "node:crypto";

import {
  websiteRegistry
} from "./moduleRegistry";

import {
  resolveModules
} from "./moduleDependencies";

import {
  websitePages
} from "./websiteCapabilities";

import {
  databasePlan
} from "./databasePlan";

type Input = {
  owner: string;
  project: string;

  mode:
    | "live"
    | "test";

  version: number;
  fingerprint: string;
  product: string;
  pages: number;

  domain:
    | "existing"
    | "subdomain";

  selected: readonly string[];
};

const digest = (data: unknown) =>
  createHash("sha256")
    .update(JSON.stringify(data))
    .digest("hex");

export function websiteManifest(
  input: Input
) {
  const {
    owner,
    project,
    mode,
    version,
    fingerprint,
    product,
    pages,
    domain,
    selected
  } = input;

  if (
    !Number.isSafeInteger(version) ||
    version < 1 ||
    typeof fingerprint !== "string" ||
    !fingerprint.trim() ||
    fingerprint.length > 256 ||

    ![
      "existing",
      "subdomain"
    ].includes(domain) ||

    !Array.isArray(selected) ||

    selected.some(
      id => typeof id !== "string"
    ) ||

    new Set(selected).size !== selected.length
  ) {
    throw Error(
      "Invalid website selection"
    );
  }

  const titles = websitePages(
    product,
    pages
  );

  if (!titles) {
    throw Error(
      "Confirm website page names and order"
    );
  }

  const requested = [
    ...new Set([
      "ai",
      "voice",
      ...selected
    ])
  ].sort();

  const ordered = resolveModules(
    websiteRegistry(),
    requested
  );

  const ids = ordered.map(
    module => module.id
  );

  const database = databasePlan({
    owner,
    project,
    mode,
    delivery: "demo",
    approvedIds: ids
  });

  const checks = ordered
    .filter(module => module.needsReview)
    .map(
      module => "Review " + module.id
    );

  if (
    ids.includes("payments") &&
    !ids.includes("shop")
  ) {
    checks.push(
      "Verify standalone payments"
    );
  }

  const spec = {
    schema: 1,

    engine: "website",

    owner,

    project,

    mode,

    version,

    fingerprint,

    domain,

    productDigest: digest(product),

    requested,

    screens: titles.map(
      (title, i) => ({
        title,

        path: i
          ? "/page-" + (i + 1)
          : "/"
      })
    ),

    modules: ordered.map(
      module => ({
        id: module.id,

        version: module.version,

        definition: digest(module)
      })
    ),

    dependencies: ids.filter(
      id => !requested.includes(id)
    ),

    providers: ordered
      .filter(
        module =>
          module.kind === "External service"
      )
      .map(module => module.id),

    databaseRoot: database.root,

    checks,

    deploymentAuthorised: false
  };

  return {
    ...spec,
    digest: digest(spec)
  };
}

export function verifyWebsiteSelection(
  input: Input,
  approvedDigest: string,
  approvedIds: readonly string[]
) {
  const current = websiteManifest(input);

  if (
    current.digest !== approvedDigest ||
    !Array.isArray(approvedIds) ||
    approvedIds.length !== current.modules.length ||

    current.modules.some(
      module =>
        !approvedIds.includes(module.id)
    )
  ) {
    throw Error(
      "Website selection changed"
    );
  }

  return current;
}
