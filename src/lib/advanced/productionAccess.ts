import "server-only";

import type {
  Firestore,
  Transaction
} from "firebase-admin/firestore";

import {
  isDeepStrictEqual
} from "node:util";

import {
  productionAccess,
  verifiedRelease,
  AccessDenied
} from "../productionAccess";

import {
  fingerprint
} from "../knowledgePrivacy";

import {
  isWebsiteModule
} from "../websiteModules";

import {
  modulePlan,
  type ModulePlan
} from "./databasePlan";

export async function moduleAccess(
  db:Firestore,

  tx:Transaction,

  uid:string,

  owner:string,

  project:string,

  id:string,

  record:string,

  action:"read"|"create"|"update"|"delete"
){
  if(
    uid!==owner||

    !isWebsiteModule(id)||

    ![
      "read",
      "create",
      "update",
      "delete"
    ].includes(action)
  ){
    throw new AccessDenied();
  }

  const {
    root,
    approved
  }=await productionAccess(
    db,
    tx,
    uid,
    owner,
    project,
    "settings",
    ""
  );

  const [
    env,
    platform,
    flags
  ]=await tx.getAll(
    root,

    db.doc("settings/platform"),

    db.doc("settings/coreEngines")
  );

  if(
    !platform.exists||

    platform.get("maintenance")===true||

    flags.get("core")!==true||

    flags.get("website")!==true||

    !await verifiedRelease(
      db,
      tx,
      env,
      owner,
      project
    )
  ){
    throw new AccessDenied();
  }

  const reviewId=env.get(
    "activeReviewId"
  );

  if(!fingerprint(reviewId))
    throw new AccessDenied();

  const [
    release,
    approval,
    base,
    settings
  ]=await tx.getAll(
    root
      .collection("_moduleReleases")
      .doc(reviewId),

    db
      .collection("websiteModuleApprovals")
      .doc(reviewId),

    root
      .collection("_releases")
      .doc(reviewId),

    root
      .collection("_system")
      .doc("websiteModules-v1")
  );

  const saved:ModulePlan=
    release.get("plan");

  if(
    !Array.isArray(saved?.modules)||

    release.get("schemaId")!==
      env.get("schemaId")||

    settings.get("reviewId")!==reviewId||

    settings.get(
      "enabled."+id
    )!==true
  ){
    throw new AccessDenied();
  }

  const plan=modulePlan({
    owner,

    project,

    reviewId,

    approved,

    sourceDigest:
      base.get("sourceDigest"),

    selected:
      saved.modules.map(m=>m.id)
  });

  const target=plan.collections.find(
    c=>
      c.module===id&&
      c.record===record
  );

  if(
    !target||

    !isDeepStrictEqual(
      plan,
      saved
    )||

    approval.get("status")!=="approved"||

    approval.get("digest")!==plan.digest||

    (
      target.appendOnly&&
      action!=="read"&&
      action!=="create"
    )
  ){
    throw new AccessDenied();
  }

  const feature=plan.modules.find(
    m=>m.id===id
  )!;

  for(const dep of feature.requires){
    if(
      dep==="shop"||
      dep==="booking"||
      dep==="tracking"
    ){
      await productionAccess(
        db,
        tx,
        uid,
        owner,
        project,

        action==="read"
          ?"read"
          :"write",

        dep
      );
    }
  }

  return {
    collection:
      root.collection(target.name),

    reviewId,

    digest:plan.digest
  };
}
