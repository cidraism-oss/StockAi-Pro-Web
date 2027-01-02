import {
  identity
} from "@/lib/identity";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

import {
  AccessDenied
} from "@/lib/productionAccess";

import {
  fingerprint
} from "@/lib/knowledgePrivacy";

import {
  connections,
  liveScope,
  registry
} from "@/lib/integrationRegistry";

import {
  isReason
} from "@/lib/infrastructureAudit";

export const runtime="nodejs";

const reply=(
  value:object,

  status=200
)=>
  Response.json(
    value,

    {
      status,

      headers:{
        "Cache-Control":
          "private, no-store"
      }
    }
  );

async function handle(
  req:Request
){
  try{
    const u=await identity(req);

    if(
      !u?.uid||

      u.role!=="admin"||

      u.uid!==process.env.STOCKAI_OWNER_UID||

      (
        req.headers.has("sec-fetch-site")&&

        req.headers.get("sec-fetch-site")!==
          "same-origin"
      )
    ){
      throw new AccessDenied();
    }

    const {
      db,
      uid
    }=u;

    const refs=db.collection(
      connections
    );

    if(req.method==="GET"){
      const configs=registry();

      if(!configs.length){
        return reply({
          rows:[]
        });
      }

      const docs=await db.getAll(
        ...configs.map(
          c=>refs.doc(c.id)
        )
      );

      return reply({
        rows:configs.map((c,i)=>{
          const d=docs[i];

          const current=
            d.get("binding")===c.binding;

          return {
            id:c.id,

            owner:c.owner,

            project:c.project,

            service:c.service,

            topic:c.topic,

            host:new URL(c.url).host,

            version:
              d.get("version")??0,

            admin:
              d.get("admin")===true,

            customer:
              current&&
              d.get("customer")===true,

            changed:
              d.exists&&!current
          };
        })
      });
    }

    const {
      id,
      enabled,
      confirmed,
      reason,
      version
    }=await readJson(
      req,
      2048
    );

    if(
      !fingerprint(id)||

      typeof enabled!=="boolean"||

      confirmed!==true||

      !isReason(reason)||

      !Number.isSafeInteger(version)||

      version<0||

      !Number.isSafeInteger(version+1)
    ){
      return reply(
        {
          error:"Invalid change."
        },

        400
      );
    }

    const ref=refs.doc(id);

    return await db.runTransaction(
      async tx=>{
        const row=await tx.get(ref);

        if(
          (
            row.get("version")??0
          )!==version||

          (
            row.get("admin")===true
          )===enabled
        ){
          return reply(
            {
              error:"Refresh settings."
            },

            409
          );
        }

        const at=Date.now();

        const patch={
          admin:enabled,

          customer:false,

          version:version+1,

          at
        };

        if(enabled){
          const c=registry().find(
            x=>x.id===id
          );

          if(!c)
            throw new AccessDenied();

          const reviewId=await liveScope(
            db,

            tx,

            c
          );

          tx.set(ref,{
            ...patch,

            owner:c.owner,

            project:c.project,

            service:c.service,

            binding:c.binding,

            reviewId
          });

        }else{
          tx.update(
            ref,
            patch
          );
        }

        tx.create(
          db
            .collection(
              "websiteIntegrationAudit"
            )
            .doc(),

          {
            id,

            uid,

            reason,

            ...patch
          }
        );

        return reply({
          saved:true,

          version:version+1
        });
      }
    );

  }catch(e){
    return reply(
      {
        error:"Check owner access, website approval and provider configuration."
      },

      e instanceof AccessDenied
        ?403

        :e instanceof Blocked
          ?e.status
          :503
    );
  }
}

export {
  handle as GET,
  handle as POST
};
