import "server-only";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  AccessDenied
} from "../productionAccess";

import {
  fingerprint
} from "../knowledgePrivacy";

import {
  planWebsiteConversion,
  type ModuleRequest
} from "./planWebsiteConversion";

import {
  registerModules
} from "./productionDatabase";

import {
  migration
} from "./moduleMigrations";

type Actor={
  uid:string;

  role:string;
};

export async function prepareModuleRelease(
  db:Firestore,

  actor:Actor,

  input:ModuleRequest,

  action:"preview"|"approve"|"prepare",

  expected?:string
){
  const admin=
    actor.role==="admin"&&

    !!actor.uid&&

    actor.uid===process.env.STOCKAI_OWNER_UID;

  if(
    !actor.uid||

    ![
      "preview",
      "approve",
      "prepare"
    ].includes(action)||

    (
      action==="approve"
        ?!admin
        :actor.uid!==input.owner&&
          !(admin&&action==="preview")
    )
  ){
    throw new AccessDenied();
  }

  return db.runTransaction(async tx=>{
    const {
      root,
      selection,
      plan,
      templates,
      binding,
      releaseDigest
    }=await planWebsiteConversion(
      db,
      tx,
      input
    );

    const {
      owner,
      project,
      reviewId
    }=plan;

    const ref=db.doc(
      "websiteModuleApprovals/"+reviewId
    );

    const settings=root
      .collection("_system")
      .doc("websiteModules-v1");

    const [
      approval,
      current
    ]=await tx.getAll(
      ref,
      settings
    );

    const summary={
      reviewId,

      releaseDigest,

      templates,

      binding
    };

    if(action==="preview")
      return summary;

    if(
      !fingerprint(expected)||
      expected!==releaseDigest
    ){
      throw new AccessDenied();
    }

    if(approval.exists){
      if(
        approval.get("status")!=="approved"||

        approval.get("digest")!==plan.digest||

        approval.get("releaseDigest")!==
          releaseDigest||

        approval.get("owner")!==owner||

        approval.get("project")!==project
      ){
        throw new AccessDenied();
      }

    }else{
      if(action!=="approve")
        throw new AccessDenied();

      tx.create(ref,{
        owner,

        project,

        reviewId,

        digest:plan.digest,

        releaseDigest,

        selected:
          plan.modules.map(m=>m.id),

        status:"approved",

        by:actor.uid,

        at:Date.now()
      });
    }

    if(action==="approve")
      return summary;

    const previousId=current.get(
      "reviewId"
    );

    let previous=null;

    if(current.exists){
      if(!fingerprint(previousId))
        throw new AccessDenied();

      previous=(
        await tx.get(
          root
            .collection("_moduleReleases")
            .doc(previousId)
        )
      ).get("plan");

      if(
        !previous||

        previous.reviewId!==previousId||

        previous.digest!==current.get("digest")
      ){
        throw new AccessDenied();
      }
    }

    const changes=migration(
      previous,
      plan
    );

    await registerModules(
      db,
      tx,
      selection
    );

    if(previousId!==reviewId){
      tx.set(settings,{
        reviewId,

        digest:plan.digest,

        releaseDigest,

        enabled:changes.enabled,

        version:1
      });

      tx.create(
        root.collection("_moduleHistory").doc(),

        {
          reviewId,

          changes,

          by:actor.uid,

          at:Date.now(),

          releaseDigest
        }
      );

    }else if(
      current.get("releaseDigest")!==
      releaseDigest
    ){
      throw new AccessDenied();
    }

    return summary;
  });
}
