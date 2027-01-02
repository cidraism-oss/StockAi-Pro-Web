import {registerHooks,stripTypeScriptTypes} from "node:module";
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {setTimeout as sleep} from "node:timers/promises";

const roots=[
  "./",
  "../src/lib/"
].map(p=>new URL(p,import.meta.url).href);

const local=url=>
  roots.some(root=>url?.startsWith(root));

const hooks=registerHooks({
  resolve(name,ctx,next){
    if(local(ctx.parentURL)){

      if(name==="server-only"){
        return {
          shortCircuit:true,
          url:"data:text/javascript,export%20%7B%7D"
        };
      }

      if(
        name.startsWith(".")&&
        !/\.[cm]?[jt]s$/.test(name)
      ){
        const url=new URL(
          name+".ts",
          ctx.parentURL
        ).href;

        if(local(url)){
          return {
            shortCircuit:true,
            url
          };
        }
      }
    }

    return next(name,ctx);
  },

  load(url,ctx,next){
    if(!local(url)||!url.endsWith(".ts"))
      return next(url,ctx);

    return {
      shortCircuit:true,
      format:"module",

      source:stripTypeScriptTypes(
        readFileSync(new URL(url),"utf8"),
        {mode:"transform"}
      )
    };
  }
});

const {database}=await import("../src/lib/store.ts");

const {migratePackage}=await import(
  "../src/lib/storageMigration.ts"
);

const {migrations}=await import(
  "../src/lib/storageControl.ts"
);

hooks.deregister();

export async function processNext(
  db,
  signal,
  run=migratePackage
){
  signal.throwIfAborted();

  const uid=process.env.STOCKAI_OWNER_UID;

  if(!uid)
    throw Error("Owner unavailable");

  const cfg=await db.doc("settings/coreEngines").get();

  const enabled=[];

  if(cfg.get("websiteFirebaseArchives")===true)
    enabled.push("firebase");

  if(cfg.get("websiteOffsiteStorage")===true)
    enabled.push("s3");

  if(!enabled.length)
    return "disabled";

  const page=await db.collection(migrations)
    .where("status","==","queued")
    .where("uid","==",uid)
    .where("archive.target.provider","in",enabled)
    .orderBy("at","asc")
    .limit(5)
    .get();

  for(const row of page.docs){
    signal.throwIfAborted();

    const status=await run(db,row.id);

    if(status!=="skip")
      return status;
  }

  return "idle";
}

if(
  process.argv[1]&&
  pathToFileURL(process.argv[1]).href===import.meta.url
){
  const stop=new AbortController();

  for(const sig of ["SIGINT","SIGTERM"])
    process.once(sig,()=>stop.abort());

  const db=database();

  try{
    while(!stop.signal.aborted){
      let wait=60000;

      try{
        const status=await processNext(
          db,
          stop.signal
        );

        if(status==="verified")
          wait=1000;

        if(status==="failed")
          console.error("Archive failed. Review the queue.");

      }catch{
        if(!stop.signal.aborted){
          console.error(
            "Archive worker unavailable. Check configuration and indexes."
          );
        }
      }

      await sleep(
        wait,
        undefined,
        {signal:stop.signal}
      ).catch(()=>{});
    }
  }
  finally{
    await db.terminate();
  }
}
