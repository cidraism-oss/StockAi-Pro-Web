import "server-only";

import {
  randomUUID
} from "node:crypto";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  digest,
  fingerprint
} from "./knowledgePrivacy";

import {
  AccessDenied
} from "./productionAccess";

import {
  active,
  events,
  registry
} from "./integrationRegistry";

import {
  signature
} from "./integrationEvents";

export function retryDelay(
  attempt:number
){
  return Math.min(
    3600000,

    30000*2**(
      attempt-1
    )
  );
}

export async function deliver(
  db:Firestore,

  id:string
){
  if(!fingerprint(id)){
    throw Error(
      "Invalid event"
    );
  }

  const ref=db
    .collection(events)
    .doc(id);

  const lease=randomUUID();

  const job=await db.runTransaction(
    async tx=>{
      const d=(
        await tx.get(ref)
      ).data();

      const now=Date.now();

      if(
        !d||

        ![
          "queued",
          "running"
        ].includes(d.status)||

        !Number.isSafeInteger(d.due)||

        d.due>now
      ){
        return null;
      }

      const c=registry().find(
        x=>x.id===d.connection
      );

      let authorised=false;

      if(c){
        try{
          const scope=await active(
            db,
            tx,
            c
          );

          authorised=
            scope.version===d.version&&

            scope.reviewId===d.reviewId;

        }catch(e){
          if(!(e instanceof AccessDenied))
            throw e;
        }
      }

      if(
        !c||

        !authorised||

        c.topic!==d.topic||

        !fingerprint(d.reference)||

        digest([
          c.id,

          d.reviewId,

          c.topic,

          d.reference
        ])!==id
      ){
        tx.update(ref,{
          status:"blocked",

          lease:null,

          due:null
        });

        return null;
      }

      if(
        !Number.isInteger(d.attempts)||

        d.attempts<0||

        d.attempts>=6
      ){
        tx.update(ref,{
          status:"failed",

          lease:null,

          due:null
        });

        return null;
      }

      const attempts=d.attempts+1;

      tx.update(ref,{
        attempts,

        status:"running",

        lease,

        due:now+60000
      });

      return {
        c,

        attempts,

        reference:d.reference,

        at:d.at
      };
    }
  );

  if(!job)
    return "skip";

  const {
    c,
    attempts,
    reference,
    at
  }=job;

  const body=Buffer.from(
    JSON.stringify({
      event:id,

      topic:c.topic,

      reference,

      at
    })
  );

  const time=String(
    Date.now()
  );

  let code=0;

  try{
    const res=await fetch(
      c.url,

      {
        method:"POST",

        redirect:"error",

        cache:"no-store",

        signal:AbortSignal.timeout(
          10000
        ),

        body:new Uint8Array(body),

        headers:{
          "Content-Type":
            "application/json",

          "Idempotency-Key":
            id,

          "X-StockAI-Connection":
            c.id,

          "X-StockAI-Time":
            time,

          "X-StockAI-Signature":
            signature(
              c.outbound,

              c.id,

              time,

              body
            )
        }
      }
    );

    code=res.status;

    await res.body?.cancel();

  }catch{}

  return db.runTransaction(
    async tx=>{
      const row=await tx.get(ref);

      if(
        row.get("lease")!==lease||

        row.get("status")!=="running"
      ){
        return "superseded";
      }

      const retry=
        !code||

        code===408||

        code===429||

        code>=500;

      const status=
        code>=200&&code<300
          ?"accepted"

          :retry&&attempts<6
            ?"queued"
            :"failed";

      const now=Date.now();

      tx.update(ref,{
        status,

        code,

        lease:null,

        updated:now,

        due:status==="queued"
          ?now+retryDelay(attempts)
          :null
      });

      return status;
    }
  );
}
