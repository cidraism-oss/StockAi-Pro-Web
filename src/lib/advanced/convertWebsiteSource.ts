import "server-only";

import {
  convertWebsiteSource
} from "../convertWebsiteSource";

import {
  productionPlan
} from "../productionPlan";

import {
  modulePlan
} from "./databasePlan";

import {
  digest
} from "../knowledgePrivacy";

export function convertModuleSource(
  source:Record<string,any>,

  chunks:Buffer[],

  design:Parameters<
    typeof productionPlan
  >[2],

  pack:string,

  reviewId:string,

  selected:readonly string[],

  approvedDigest:string
){
  const base=productionPlan(
    source,
    chunks,
    design,
    process.env
  );

  const plan=modulePlan({
    owner:source.owner,

    project:source.project,

    reviewId,

    sourceDigest:
      base.sourceDigest,

    approved:
      base.modules,

    selected
  });

  if(
    approvedDigest!==plan.digest
  ){
    throw Error(
      "Module approval changed"
    );
  }

  const result=convertWebsiteSource(
    source,
    chunks,
    design.screens,
    pack
  );

  const routes=plan.modules.map(m=>({
    id:m.id,

    version:m.version,

    path:
      "/api/website-modules/"+
      m.id
  }));

  const binding={
    reviewId,

    planDigest:
      plan.digest,

    sourceDigest:
      base.sourceDigest,

    outputDigest:
      result.manifest.digest,

    routes
  };

  return {
    ...result,

    plan,

    base,

    binding:{
      ...binding,

      digest:digest(binding)
    },

    deploymentAuthorised:false
  };
}
