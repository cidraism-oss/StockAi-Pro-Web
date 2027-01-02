import "server-only";

import type {
  Firestore,
  Transaction
} from "firebase-admin/firestore";

import {infrastructure} from "./infrastructure";
import {binding} from "./infrastructureSecrets";
import {s3Target} from "./s3Storage";
import {digest,scopeKey} from "./knowledgePrivacy";

export const queue="websiteRecoveryJobs";

export const buildId=(s:unknown):s is string=>
  typeof s==="string"&&
  /^[A-Za-z0-9_-]{1,120}$/.test(s);

export const requestId=(s:unknown):s is string=>
  typeof s==="string"&&
  /^[a-f0-9]{64}$/.test(s);

export class Conflict extends Error {}

export async function gate(
  db:Firestore,
  tx:Transaction,
  uid:string,
  replica=false
){
  if(
    !uid||
    uid!==process.env.STOCKAI_OWNER_UID
  )throw new Conflict();

  const services=replica
    ?["storage","backups","replica"] as const
    :["storage","backups"] as const;

  const [cfg,...checks]=await tx.getAll(
    db.doc("settings/coreEngines"),

    ...services.map(s=>
      db.doc("websiteInfrastructureChecks/"+s)
    )
  );

  const {enabled,version}=infrastructure(
    cfg.data()
  );

  services.forEach((s,i)=>{
    const key=binding(s);

    if(
      !enabled[s]||
      !key||
      checks[i].get("passed")!==true||
      checks[i].get("key")!==key
    )throw new Conflict();
  });

  return {
    version,
    location:s3Target().location,
    keyId:binding("backups")!
  };
}

export async function backupPlan(
  db:Firestore,
  uid:string,
  id:string,
  job:string
){
  if(
    !requestId(id)||
    !buildId(job)
  )throw new Conflict();

  return db.runTransaction(async tx=>{
    const target=await gate(db,tx,uid);

    const ref=db.collection(queue).doc(id);

    const [old,row]=await tx.getAll(
      ref,
      db.doc("coreBuildJobs/"+job)
    );

    if(old.exists){
      if(
        old.get("uid")!==uid||
        old.get("action")!=="backup"||
        old.get("job")!==job
      )throw new Conflict();

      return id;
    }

    if(
      row.get("engine")!=="website"||
      row.get("status")!=="completed"||
      !row.updateTime
    )throw new Conflict();

    const scope=scopeKey(
      row.get("scope")
    );

    const revision=digest([
      job,
      scope,
      row.updateTime.seconds,
      row.updateTime.nanoseconds
    ]);

    tx.create(ref,{
      uid,
      action:"backup",
      job,
      scope,
      revision,
      ...target,

      schema:1,
      status:"queued",
      at:Date.now(),
      attempts:0
    });

    return id;
  });
}
