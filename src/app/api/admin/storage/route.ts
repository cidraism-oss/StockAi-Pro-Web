import {FieldPath} from "firebase-admin/firestore";
import {identity} from "@/lib/identity";
import {Blocked,readJson} from "@/lib/uploadShield";
import {fingerprint} from "@/lib/knowledgePrivacy";

import {
  firebaseSwitch,
  migrations,
  providerView,
  requestArchive,
  reviewArchive
} from "@/lib/storageControl";

export const runtime="nodejs";

const reply=(data:object,status=200)=>
  Response.json(data,{
    status,
    headers:{
      "Cache-Control":"private, no-store"
    }
  });

async function handle(req:Request){
  try{
    const u=await identity(req);

    if(
      u?.role!=="admin"||
      !process.env.STOCKAI_OWNER_UID||
      u.uid!==process.env.STOCKAI_OWNER_UID||
      (
        req.headers.has("sec-fetch-site")&&
        req.headers.get("sec-fetch-site")!=="same-origin"
      )
    )return reply({},403);

    const {db,uid}=u;

    if(req.method==="GET"){
      const after=new URL(req.url).searchParams.get("after");

      if(after&&!fingerprint(after))
        return reply({},400);

      const q=db.collection(migrations)
        .orderBy("at","desc")
        .orderBy(FieldPath.documentId());

      const cursor=after
        ?await db.collection(migrations).doc(after).get()
        :null;

      if(cursor&&!cursor.exists)
        return reply({},400);

      const [cfg,page]=await Promise.all([
        db.doc("settings/coreEngines").get(),
        (cursor?q.startAfter(cursor):q).limit(21).get()
      ]);

      const providers=await Promise.all([
        providerView(
          db,
          "firebase",
          cfg.get("websiteFirebaseArchives")===true
        ),
        providerView(
          db,
          "s3",
          cfg.get("websiteOffsiteStorage")===true
        )
      ]);

      return reply({
        version:cfg.get("websiteArchiveVersion")??0,
        providers,
        next:page.size>20?page.docs[19].id:"",
        rows:page.docs.slice(0,20).map(d=>({
          id:d.id,
          job:d.get("archive.job"),
          mode:d.get("archive.scope.mode"),
          provider:d.get("archive.target.provider"),
          status:d.get("status"),
          attempts:d.get("attempts"),
          at:d.get("at"),
          verifiedAt:d.get("verifiedAt")??null,
          bytes:d.get("bytes")??0,
          retry:
            d.get("status")==="failed"||
            (
              d.get("status")==="running"&&
              d.get("until")<=Date.now()
            )
        }))
      });
    }

    const {
      action,
      confirmed,
      enabled,
      version,
      job,
      provider,
      id
    }=await readJson(req,4096);

    if(confirmed!==true)
      return reply({},400);

    if(action==="firebase"){
      if(
        typeof enabled!=="boolean"||
        !Number.isSafeInteger(version)||
        version<0
      )return reply({},400);

      return await firebaseSwitch(db,uid,version,enabled)
        ?reply({status:"saved"})
        :reply({
          error:"Settings changed. Refresh first."
        },409);
    }

    if(
      action==="queue"&&
      typeof job==="string"&&
      /^[A-Za-z0-9-]{1,100}$/.test(job)&&
      ["firebase","s3"].includes(provider)
    ){
      return reply(
        await requestArchive(db,uid,job,provider)
      );
    }

    if(
      (action==="retry"||action==="verify")&&
      fingerprint(id)
    ){
      return reply({
        status:await reviewArchive(
          db,
          uid,
          id,
          action==="retry"
        )
      });
    }

    return reply({
      error:"Check the build ID and destination."
    },400);

  }catch(e){
    return reply({
      error:"Request unconfirmed. Check package access, archive keys and provider settings."
    },e instanceof Blocked?e.status:503);
  }
}

export {
  handle as GET,
  handle as POST
};
