import "server-only";

import type {
  Firestore,
  Transaction
} from "firebase-admin/firestore";

import {
  isDeepStrictEqual
} from "node:util";

import {
  modulePlan,
  type Selection
} from "./databasePlan";

import {
  AccessDenied
} from "../productionAccess";

export async function registerModules(
  db:Firestore,
  tx:Transaction,
  s:Selection
){
  const plan=modulePlan(s);

  const root=db.doc(plan.root);

  const ref=root
    .collection("_moduleReleases")
    .doc(s.reviewId);

  const [
    env,
    base,
    binding,
    approval,
    prior
  ]=await tx.getAll(
    root,

    root
      .collection("_system")
      .doc("schema-v1"),

    root
      .collection("_releases")
      .doc(s.reviewId),

    db
      .collection("websiteModuleApprovals")
      .doc(s.reviewId),

    ref
  );

  if(
    env.get("owner")!==s.owner||

    env.get("project")!==s.project||

    env.get("environment")!=="live-production"||

    ![
      "registered",
      "active"
    ].includes(
      env.get("status")
    )||

    base.get("owner")!==s.owner||

    base.get("project")!==s.project||

    base.get("policy.clientAccess")!==false||

    base.get("policy.default")!=="deny"||

    !isDeepStrictEqual(
      base.get("modules"),
      plan.approved
    )||

    !env.get("schemaId")||

    binding.get("schemaId")!==
      env.get("schemaId")||

    binding.get("reviewId")!==s.reviewId||

    binding.get("owner")!==s.owner||

    binding.get("project")!==s.project||

    binding.get("sourceDigest")!==
      s.sourceDigest||

    approval.get("status")!=="approved"||

    approval.get("digest")!==plan.digest
  ){
    throw new AccessDenied();
  }

  const registration={
    plan,

    schemaId:env.get("schemaId")
  };

  if(prior.exists){
    if(
      !isDeepStrictEqual(
        prior.data(),
        registration
      )
    ){
      throw new AccessDenied();
    }

  }else{
    tx.create(
      ref,
      registration
    );
  }

  return plan;
}
