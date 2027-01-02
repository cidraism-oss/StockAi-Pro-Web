import "server-only";

import {
  createHmac,
  timingSafeEqual
} from "node:crypto";

import type {
  Firestore,
  Transaction
} from "firebase-admin/firestore";

import {
  digest,
  fingerprint
} from "./knowledgePrivacy";

import {
  active,
  events,
  registry
} from "./integrationRegistry";

import {
  AccessDenied
} from "./productionAccess";

export function signature(
  key:string,

  id:string,

  time:string,

  body:Buffer
){
  return createHmac(
    "sha256",

    Buffer.from(
      key,
      "hex"
    )
  )
    .update(
      "v1."+
      id+
      "."+
      time+
      "."
    )
    .update(body)
    .digest("hex");
}

export function checkReceipt(
  key:string,

  id:string,

  time:string,

  mac:string,

  body:Buffer,

  now=Date.now()
){
  if(
    !/^\d{13}$/.test(time)||

    Math.abs(
      now-Number(time)
    )>300000||

    !fingerprint(mac)||

    !timingSafeEqual(
      Buffer.from(
        mac,
        "hex"
      ),

      Buffer.from(
        signature(
          key,
          id,
          time,
          body
        ),

        "hex"
      )
    )
  ){
    throw new AccessDenied();
  }

  const v=JSON.parse(
    new TextDecoder(
      "utf-8",

      {
        fatal:true
      }
    ).decode(body)
  );

  if(
    !v||

    !fingerprint(v.event)||

    ![
      "delivered",
      "failed"
    ].includes(v.status)||

    Object.keys(v).length!==2
  ){
    throw Error(
      "Invalid receipt"
    );
  }

  return {
    event:v.event as string,

    status:v.status as
      "delivered"|"failed"
  };
}

// Use the trusted source transaction
// before its first write.

export async function enqueue(
  db:Firestore,

  tx:Transaction,

  input:{
    owner:string;

    project:string;

    reviewId:string;

    connection:string;

    topic:string;

    reference:string;
  }
){
  const c=registry().find(
    x=>x.id===input.connection
  );

  if(
    !c||

    c.owner!==input.owner||

    c.project!==input.project||

    c.topic!==input.topic||

    !fingerprint(input.reference)
  ){
    throw new AccessDenied();
  }

  const scope=await active(
    db,
    tx,
    c
  );

  if(
    scope.reviewId!==input.reviewId
  ){
    throw new AccessDenied();
  }

  const id=digest([
    c.id,

    scope.reviewId,

    c.topic,

    input.reference
  ]);

  const ref=db
    .collection(events)
    .doc(id);

  const old=await tx.get(ref);

  if(!old.exists){
    const at=Date.now();

    tx.create(ref,{
      ...scope,

      connection:c.id,

      topic:c.topic,

      reference:input.reference,

      at,

      due:at,

      status:"queued",

      attempts:0
    });
  }

  return id;
}
