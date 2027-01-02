import "server-only";

import {databasePlan} from "../databasePlan";

import {websiteModules} from "../websiteModules";

import {
  digest,
  fingerprint
} from "../knowledgePrivacy";

export type Selection={
  owner:string;

  project:string;

  reviewId:string;

  sourceDigest:string;

  approved:readonly string[];

  selected:readonly string[];
};

export function modulePlan(s:Selection){
  if(
    !fingerprint(s.reviewId)||
    !fingerprint(s.sourceDigest)
  ){
    throw Error("Invalid release");
  }

  const base=databasePlan({
    owner:s.owner,

    project:s.project,

    mode:"live",

    delivery:"production",

    approvedIds:s.approved
  });

  const modules=websiteModules(
    s.selected,
    base.approved
  );

  const spec={
    version:1,

    root:base.root,

    owner:s.owner,

    project:s.project,

    reviewId:s.reviewId,

    sourceDigest:s.sourceDigest,

    approved:base.approved,

    modules,

    collections:modules.flatMap(m=>
      m.records.map(record=>({
        module:m.id,

        record,

        name:
          "wm_"+
          m.id+
          "_"+
          record,

        appendOnly:
          record==="events"||
          record==="allocations"
      }))
    ),

    policy:{
      clientAccess:false,

      importDemoData:false,

      default:"deny"
    }
  };

  return {
    ...spec,

    digest:digest(spec)
  };
}

export type ModulePlan=
  ReturnType<typeof modulePlan>;
