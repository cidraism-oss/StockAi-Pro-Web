import type {
  WebsiteModule
} from "../websiteModules";

import type {
  ModulePlan
} from "./databasePlan";

const templates={
  reservations:[
    "Reservations",
    "resources",
    "Check availability"
  ],

  listings:[
    "Listings",
    "listings",
    "View listings"
  ],

  recruitment:[
    "Careers",
    "vacancies",
    "View vacancies"
  ],

  memberships:[
    "Memberships",
    "plans",
    "Compare plans"
  ],

  learning:[
    "Learning",
    "courses",
    "Explore courses"
  ],

  marketplace:[
    "Marketplace",
    "offers",
    "Browse offers"
  ],

  restaurant:[
    "Restaurant",
    "menus",
    "View menu"
  ],

  quotations:[
    "Quotations",
    "requests",
    "Request a quote"
  ],

  portals:[
    "Customer portal",
    "requests",
    "View requests"
  ],

  workflows:[
    "Workflows",
    "runs",
    "View progress"
  ]
} as const satisfies Record<
  WebsiteModule,

  readonly [
    string,
    string,
    string
  ]
>;

export function moduleTemplates(
  plan:ModulePlan
){
  return plan.modules.map(m=>{
    const [
      title,
      record,
      label
    ]=templates[m.id];

    if(
      m.version!==1||

      !m.records.some(
        r=>r===record
      )
    ){
      throw Error(
        "Template mismatch"
      );
    }

    return {
      id:m.id,

      version:m.version,

      title,

      label,

      record,

      path:
        "/api/website-modules/"+m.id,

      enabled:false
    };
  });
}
