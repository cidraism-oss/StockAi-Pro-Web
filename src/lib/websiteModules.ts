import {websiteRegistry} from "./moduleRegistry";

import {resolveModules} from "./moduleDependencies";

const definitions={
  reservations:[
    ["booking"],
    [
      "resources",
      "slots",
      "reservations"
    ]
  ],

  listings:[
    [],
    [
      "listings",
      "enquiries"
    ]
  ],

  recruitment:[
    ["auth","files"],
    [
      "vacancies",
      "applications"
    ]
  ],

  memberships:[
    ["auth"],
    [
      "plans",
      "memberships"
    ]
  ],

  learning:[
    ["auth"],
    [
      "courses",
      "lessons",
      "enrolments",
      "progress"
    ]
  ],

  marketplace:[
    ["auth","shop","payments"],
    [
      "vendors",
      "offers",
      "allocations"
    ]
  ],

  restaurant:[
    ["shop"],
    [
      "menus",
      "tables",
      "tickets"
    ]
  ],

  quotations:[
    [],
    [
      "requests",
      "quotes",
      "lines"
    ]
  ],

  portals:[
    ["auth"],
    [
      "members",
      "requests",
      "messages"
    ]
  ],

  workflows:[
    ["auth"],
    [
      "definitions",
      "runs",
      "events"
    ]
  ]
} as const;

export type WebsiteModule=
  keyof typeof definitions;

export function isWebsiteModule(
  id:unknown
):id is WebsiteModule{
  return (
    typeof id==="string"&&
    Object.hasOwn(definitions,id)
  );
}

export function websiteModules(
  selected:readonly string[],
  approved:readonly string[]
){
  if(
    !Array.isArray(selected)||
    !selected.length||
    !selected.every(isWebsiteModule)||
    new Set(selected).size!==selected.length||
    !Array.isArray(approved)||
    !approved.every(s=>typeof s==="string")
  ){
    throw Error("Invalid website modules");
  }

  const registry=websiteRegistry();

  const base=resolveModules(
    registry,
    approved
  );

  if(
    base.length!==approved.length||
    !approved.includes("ai")||
    !approved.includes("voice")
  ){
    throw Error("Incomplete base approval");
  }

  return [...selected]
    .sort()
    .map(id=>{
      const [
        needs,
        records
      ]=definitions[id];

      const requires=resolveModules(
        registry,
        needs
      ).map(m=>m.id);

      if(
        requires.some(
          dep=>!approved.includes(dep)
        )
      ){
        throw Error(
          "Missing dependency for "+id
        );
      }

      return {
        id,
        version:1,
        requires,
        records:[...records]
      };
    });
}
