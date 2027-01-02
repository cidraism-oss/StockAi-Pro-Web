import "server-only";

import type {Firestore} from "firebase-admin/firestore";

import {
  queue,
  gate,
  Conflict,
  buildId,
  requestId
} from "./backupPlan";

import {binding} from "./infrastructureSecrets";

export async function restorePlan(
  db:Firestore,
  uid:string,
  id:string,
  source:string,
  action:"restore"|"replicate"
){
  if(
    !requestId(id)||
    !requestId(source)||
    source===id||
    (
      action!=="restore"&&
      action!=="replicate"
    )
  )throw new Conflict();

  return db.runTransaction(async tx=>{
    const target=await gate(
      db,
      tx,
      uid,
      action==="replicate"
    );

    const jobs=db.collection(queue);

    const ref=jobs.doc(id);

    const [old,b]=await tx.getAll(
      ref,
      jobs.doc(source)
    );

    if(old.exists){
      if(
        old.get("uid")!==uid||
        old.get("source")!==source||
        old.get("action")!==action
      )throw new Conflict();

      return id;
    }

    const job=b.get("job");

    const manifest=b.get("manifest");

    const scope=b.get("scope");

    if(
      b.get("uid")!==uid||
      b.get("schema")!==1||
      b.get("action")!=="backup"||
      b.get("status")!=="verified"||
      b.get("location")!==target.location||
      b.get("keyId")!==target.keyId||
      !buildId(job)||
      !requestId(manifest)||
      !requestId(scope)
    )throw new Conflict();

    const destination=action==="restore"
      ?{
        stage:"websiteRecoveryStaging/"+id
      }
      :{
        replicaKey:binding("replica")
      };

    tx.create(ref,{
      uid,
      action,
      job,
      source,
      manifest,
      scope,

      ...target,
      ...destination,

      schema:1,
      status:"queued",
      at:Date.now(),
      attempts:0
    });

    return id;
  });
}
