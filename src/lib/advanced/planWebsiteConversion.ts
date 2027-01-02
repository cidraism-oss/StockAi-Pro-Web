import "server-only";

import type {
  Firestore,
  Transaction
} from "firebase-admin/firestore";

import {
  isDeepStrictEqual
} from "node:util";

import {
  AccessDenied,
  productionAccess,
  verifiedRelease
} from "../productionAccess";

import {
  digest,
  fingerprint
} from "../knowledgePrivacy";

import {
  modulePlan
} from "./databasePlan";

import {
  moduleTemplates
} from "./moduleTemplates";

export type ModuleRequest={
  owner:string;

  project:string;

  reviewId:string;

  selected:readonly string[];
};

export async function planWebsiteConversion(
  db:Firestore,

  tx:Transaction,

  input:ModuleRequest
){
  const {
    owner,
    project,
    reviewId,
    selected
  }=input;

  if(!fingerprint(reviewId))
    throw new AccessDenied();

  const {
    root,
    approved
  }=await productionAccess(
    db,
    tx,
    owner,
    owner,
    project,
    "settings",
    ""
  );

  const output=db.doc(
    "coreWebsiteProductionSources/"+reviewId
  );

  const [
    env,
    platform,
    flags,
    source,
    candidate
  ]=await tx.getAll(
    root,

    db.doc("settings/platform"),

    db.doc("settings/coreEngines"),

    output,

    db.doc(
      "coreWebsiteConversionCandidates/"+
      reviewId
    )
  );

  if(
    env.get("activeReviewId")!==reviewId||

    !platform.exists||

    platform.get("maintenance")===true||

    flags.get("core")!==true||

    flags.get("website")!==true
  ){
    throw new AccessDenied();
  }

  const live=await verifiedRelease(
    db,
    tx,
    env,
    owner,
    project
  );

  const d=source.data();

  const c=candidate.get("input");

  if(
    !live||

    !d||

    !c||

    d.status!=="converted_checks_passed"||

    d.reason!=="passed"||

    d.format!=="production-source-v1"||

    d.deploymentAuthorised!==false||

    d.checkedDigest!==d.digest||

    !fingerprint(d.digest)||

    !fingerprint(d.fingerprint)||

    d.reviewId!==reviewId||

    d.databaseSchemaId!==env.get("schemaId")||

    candidate.get("status")!=="converted"||

    candidate.get("outputPath")!==output.path||

    candidate.get("outputDigest")!==d.digest||

    candidate.get("deploymentAuthorised")!==false||

    !isDeepStrictEqual(
      live.get("modules"),
      approved
    )||

    !isDeepStrictEqual(
      c.modules,
      approved
    )||

    [
      "reviewId",
      "owner",
      "project",
      "job",
      "mode",
      "receipt",
      "sourceDigest",
      "fingerprint",
      "databaseSchemaId"
    ].some(k=>
      d[k]!==live.get(k)||
      d[k]!==c[k]
    )
  ){
    throw new AccessDenied();
  }

  const selection={
    owner,

    project,

    reviewId,

    approved,

    selected,

    sourceDigest:d.sourceDigest
  };

  const plan=modulePlan(selection);

  const templates=moduleTemplates(plan);

  const binding={
    reviewId,

    planDigest:plan.digest,

    sourceDigest:d.sourceDigest,

    outputDigest:d.digest,

    routes:templates.map(
      ({
        id,
        version,
        path
      })=>({
        id,
        version,
        path
      })
    )
  };

  const releaseDigest=digest([
    binding,
    templates,
    d.databaseSchemaId
  ]);

  return {
    root,
    selection,
    plan,
    templates,
    binding,
    releaseDigest
  };
}
