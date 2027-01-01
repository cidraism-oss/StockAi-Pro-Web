import type {
  Destination
} from "./voiceCommands";

const paths: Record<
  Destination,
  string
> = {
  home: "/",

  solutions: "/solutions",

  start: "/get-started",

  signin: "/signin",

  core: "/stockai-core",

  dashboard: "/customer-portal",

  orders: "/customer-portal/orders",

  staff: "/customer-portal/staff",

  interview: "/interview",

  brief: "/brief",

  profile: "/business-profile",

  memory: "/project-memory"
};

const publicIds = new Set([
  "home",
  "solutions",
  "start",
  "signin",
  "core"
]);

export function voicePath(
  id: unknown,
  customer = false
) {
  if (
    typeof id !== "string" ||
    !Object.hasOwn(paths, id) ||
    (
      !customer &&
      !publicIds.has(id)
    )
  ) {
    return null;
  }

  return paths[id as Destination];
}
