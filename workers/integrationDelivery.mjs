import {
  registerHooks,
  stripTypeScriptTypes
} from "node:module";

import {
  readFileSync
} from "node:fs";

import {
  pathToFileURL
} from "node:url";

const roots=[
  "./",
  "../src/lib/"
].map(
  p=>new URL(
    p,
    import.meta.url
  ).href
);

const local=url=>
  roots.some(
    root=>url?.startsWith(root)
  );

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
    if(
      !local(url)||
      !url.endsWith(".ts")
    ){
      return next(
        url,
        ctx
      );
    }

    return {
      shortCircuit:true,

      format:"module",

      source:stripTypeScriptTypes(
        readFileSync(
          new URL(url),

          "utf8"
        ),

        {
          mode:"transform"
        }
      )
    };
  }
});

import {
  FieldPath
} from "firebase-admin/firestore";

const {
  database
}=await import(
  "../src/lib/store.ts"
);

const {
  events,
  connections,
  registry,
  active
}=await import(
  "../src/lib/integrationRegistry.ts"
);

const {
  enqueue
}=await import(
  "../src/lib/integrationEvents.ts"
);

const {
  digest
}=await import(
  "../src/lib/knowledgePrivacy.ts"
);

export const {
  deliver,
  retryDelay
}=await import(
  "../src/lib/integrationDelivery.ts"
);

hooks.deregister();

export function eligible(
  c,
  d,
  review
){
  if(c.service==="email"){
    return (
      d.owner===c.owner&&

      d.project===c.project&&

      d.mode==="live"&&

      d.release===review&&

      d.preview===false&&

      Number.isSafeInteger(
        d.consentAt
      )
    );
  }

  if(c.service==="payments"){
    return (
      d.owner===c.owner&&

      d.project===c.project&&

      d.mode==="live"&&

      d.verified===true&&

      d.manualReview===false&&

      typeof d.id==="string"&&

      /^[a-f0-9]{64}$/.test(d.id)
    );
  }

  if(c.service==="crm"){
    return (
      d.crmConsent===true&&

      d.reviewId===review
    );
  }

  return (
    c.service==="calendar"||

    c.service==="messaging"
  );
}

async function collect(
  db,
  c
){
  const ref=db
    .collection(connections)
    .doc(c.id);

  const row=await ref.get();

  if(
    !row.get("admin")||

    !row.get("customer")||

    !row.get("activatedAt")
  )return;

  const version=row.get(
    "version"
  );

  const review=row.get(
    "reviewId"
  );

  const since=row.get(
    "activatedAt"
  );

  const root=db.doc(
    "tenants/"+

    c.owner+

    "/projects/"+

    c.project+

    "/environments/live-production"
  );

  const cursor=db
    .collection("websiteIntegrationCursors")
    .doc(c.id);

  const saved=await cursor.get();

  const previous=
    saved.get("version")===version
      ?saved.data()
      :null;

  let query;

  let field="createdAt";

  let start=since;

  if(c.service==="email"){
    const plan=await db.doc(
      "coreWebsiteConversionPlans/"+
      review
    ).get();

    const job=plan.get("job");

    if(
      typeof job!=="string"||

      !/^brief-[a-f0-9]{64}$/.test(job)
    ){
      throw Error(
        "Missing website job"
      );
    }

    query=db.collection(
      "coreBuildJobs/"+

      job+

      "/liveEnquiries"
    );

    field="created";

    start=since.toMillis();

  }else if(c.service==="payments"){
    query=db
      .collection("shopPaymentReferences")

      .where(
        "owner",
        "==",
        c.owner
      )

      .where(
        "project",
        "==",
        c.project
      );

    field="verifiedAt";

  }else{
    query=root.collection(
      {
        calendar:"reservations",

        messaging:"messages",

        crm:"integrationContacts"
      }[c.service]
    );
  }

  query=query
    .where(
      field,
      ">=",
      start
    )

    .orderBy(field)

    .orderBy(
      FieldPath.documentId()
    );

  if(previous){
    query=query.startAfter(
      previous.value,

      previous.last
    );
  }

  const page=await query
    .limit(10)
    .get();

  let last=
    previous?.last??null;

  for(const doc of page.docs){
    const advanced=await db.runTransaction(
      async tx=>{
        const [
          pos,
          current,
          config
        ]=await tx.getAll(
          cursor,

          doc.ref,

          ref
        );

        if(
          config.get("version")!==version||

          config.get("binding")!==c.binding||

          (
            pos.get("version")===version
              ?pos.get("last")
              :null
          )!==last
        ){
          return false;
        }

        if(
          current.exists&&

          !current.updateTime.isEqual(
            doc.updateTime
          )
        ){
          return false;
        }

        let send=
          current.exists&&

          eligible(
            c,
            current.data(),
            review
          );

        if(
          send&&
          c.service==="payments"
        ){
          const detail=await tx.get(
            root
              .collection("orders")
              .doc(current.get("id"))
              .collection("_private")
              .doc("checkout")
          );

          send=
            detail.get("release")===review&&

            detail.get("paymentStatus")==="paid"&&

            detail.get("status")!=="cancelled"&&

            detail.get("paymentReference")===doc.id;
        }

        if(send){
          await enqueue(
            db,

            tx,

            {
              owner:c.owner,

              project:c.project,

              connection:c.id,

              reviewId:review,

              topic:c.topic,

              reference:digest([
                doc.ref.path
              ])
            }
          );

        }else{
          await active(
            db,
            tx,
            c
          );
        }

        tx.set(cursor,{
          version,

          last:doc.id,

          value:doc.get(field)
        });

        return true;
      }
    );

    if(!advanced)break;

    last=doc.id;
  }
}

export async function cycle(
  db,

  send=deliver,

  scan=collect
){
  const report={
    accepted:0,

    queued:0,

    failed:0,

    skip:0,

    superseded:0,

    errors:0
  };

  const configs=registry();

  if(!configs.length)
    return report;

  for(const c of configs){
    try{
      await scan(
        db,
        c
      );

    }catch{
      report.errors++;
    }
  }

  const due=await db
    .collection(events)

    .where(
      "status",
      "in",
      ["queued","running"]
    )

    .where(
      "due",
      "<=",
      Date.now()
    )

    .orderBy("due")

    .limit(25)

    .get();

  for(const doc of due.docs){
    try{
      report[
        await send(
          db,
          doc.id
        )
      ]++;

    }catch{
      report.errors++;
    }
  }

  return report;
}

if(
  process.argv[1]&&

  pathToFileURL(
    process.argv[1]
  ).href===import.meta.url
){
  let db;

  try{
    if(registry().length){
      db=database();

      const report=await cycle(db);

      console.log(report);

      if(
        report.failed||
        report.errors
      ){
        process.exitCode=1;
      }
    }

  }catch{
    console.error(
      "Integration cycle failed. Check settings and indexes."
    );

    process.exitCode=1;

  }finally{
    await db?.terminate();
  }
}
