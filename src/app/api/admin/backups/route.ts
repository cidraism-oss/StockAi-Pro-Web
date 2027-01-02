import {identity} from "@/lib/identity";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

import {
  queue,
  backupPlan,
  Conflict,
  requestId
} from "@/lib/backupPlan";

import {restorePlan} from "@/lib/restorePlan";

import {infrastructure} from "@/lib/infrastructure";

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
      !u?.uid||
      u.role!=="admin"||
      u.uid!==process.env.STOCKAI_OWNER_UID||
      (
        req.headers.has("sec-fetch-site")&&
        req.headers.get("sec-fetch-site")!=="same-origin"
      )
    )return reply({},403);

    const {db,uid}=u;

    if(req.method==="GET"){
      const jobs=db.collection(queue);

      const after=new URL(req.url)
        .searchParams
        .get("after");

      if(after&&!requestId(after))
        return reply({},400);

      const cursor=after
        ?await jobs.doc(after).get()
        :null;

      if(
        cursor&&
        cursor.get("uid")!==uid
      )return reply({},400);

      const q=jobs
        .where("uid","==",uid)
        .orderBy("at","desc");

      const [cfg,page]=await Promise.all([
        db.doc("settings/coreEngines").get(),

        (
          cursor
            ?q.startAfter(cursor)
            :q
        ).limit(21).get()
      ]);

      const {enabled:e}=infrastructure(
        cfg.data()
      );

      return reply({
        enabled:e.storage&&e.backups,

        replica:
          e.storage&&
          e.backups&&
          e.replica,

        next:page.size>20
          ?page.docs[19].id
          :"",

        rows:page.docs
          .slice(0,20)
          .map(d=>({
            id:d.id,
            job:d.get("job"),
            action:d.get("action"),
            status:d.get("status"),
            at:d.get("at"),
            source:d.get("source")??null
          }))
      });
    }

    const {
      action,
      id,
      job,
      source,
      confirmed
    }=await readJson(req,4096);

    if(
      confirmed!==true||
      !requestId(id)
    )return reply({},400);

    if(action==="backup"){
      await backupPlan(
        db,
        uid,
        id,
        job
      );
    }

    else if(
      action==="restore"||
      action==="replicate"
    ){
      await restorePlan(
        db,
        uid,
        id,
        source,
        action
      );
    }

    else{
      return reply({},400);
    }

    return reply({id},202);

  }catch(e){
    if(e instanceof Conflict){
      return reply({
        error:"Check switches, credentials and source eligibility."
      },409);
    }

    return reply({
      error:"Refresh the queue before retrying."
    },e instanceof Blocked?e.status:503);
  }
}

export {
  handle as GET,
  handle as POST
};
