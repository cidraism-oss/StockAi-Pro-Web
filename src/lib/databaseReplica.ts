import "server-only";

import {createHash} from "node:crypto";

import {
  binding,
  resolveService
} from "./infrastructureSecrets";

import {requestId} from "./backupPlan";

export async function replicateEncryptedObject(
  replicaKey:string,
  source:string,
  object:string,
  ciphertext:Buffer,
  expected:string
){
  const cfg=resolveService("replica");

  if(
    !cfg||
    !requestId(replicaKey)||
    binding("replica")!==replicaKey||
    !requestId(source)||
    !requestId(object)||
    !Buffer.isBuffer(ciphertext)||
    ciphertext.length<28||
    ciphertext.length>16*1024*1024||
    createHash("sha256")
      .update(ciphertext)
      .digest("hex")!==expected
  )throw Error("Invalid replica payload");

  const url=new URL(
    cfg.WEBSITE_REPLICA_URL
  );

  url.pathname=
    url.pathname.replace(/\/$/,"")+
    "/v1/snapshots/"+
    source+
    "/"+
    object;

  const headers={
    Authorization:
      "Bearer "+cfg.WEBSITE_REPLICA_TOKEN
  };

  const opts={
    redirect:"error",
    cache:"no-store",
    signal:AbortSignal.timeout(30000)
  } as const;

  const put=await fetch(url,{
    ...opts,

    method:"PUT",

    headers:{
      ...headers,

      "Content-Type":"application/octet-stream",
      "If-None-Match":"*",
      "X-Content-SHA256":expected
    },

    body:new Uint8Array(ciphertext)
  });

  await put.body?.cancel();

  if(
    ![200,201,204,412].includes(put.status)
  )throw Error("Replica rejected");

  const read=await fetch(url,{
    ...opts,
    headers
  });

  const reader=read.body?.getReader();

  if(
    read.status!==200||
    !reader
  ){
    await reader?.cancel();

    throw Error("Replica unavailable");
  }

  let offset=0;

  try{
    while(true){
      const {
        done,
        value
      }=await reader.read();

      if(done)break;

      if(
        !ciphertext
          .subarray(offset,offset+value.length)
          .equals(value)
      )throw Error("Replica mismatch");

      offset+=value.length;
    }

    if(offset!==ciphertext.length)
      throw Error("Incomplete replica");

    return expected;
  }
  finally{
    await reader.cancel().catch(()=>{});
  }
}
