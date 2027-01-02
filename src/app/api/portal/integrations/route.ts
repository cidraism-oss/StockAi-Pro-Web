import {
  FieldValue
} from "firebase-admin/firestore";

import {
  identity
} from "@/lib/identity";

import {
  safeId
} from "@/lib/projectFinance";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

import {
  AccessDenied
} from "@/lib/productionAccess";

import {
  connections,
  registry,
  liveScope
} from "@/lib/integrationRegistry";

const reply=(
  data:object,

  status=200
)=>
  Response.json(
    data,

    {
      status,

      headers:{
        "Cache-Control":
          "private, no-store"
      }
    }
  );

export async function POST(
  req:Request
){
  try{
    const u=await identity(req);

    if(
      u?.role!=="customer"||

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

    const {
      action,
      project,
      id,
      version,
      enabled,
      confirmed
    }=await readJson(
      req,
      2048
    );

    if(!safeId(project)){
      throw new Blocked(
        "Invalid project."
      );
    }

    const options=registry().filter(
      c=>
        c.owner===uid&&
        c.project===project
    );

    const refs=db.collection(
      connections
    );

    if(action==="status"){
      if(!options.length){
        return reply({
          rows:[]
        });
      }

      const docs=await db.getAll(
        ...options.map(
          c=>refs.doc(c.id)
        )
      );

      return reply({
        rows:options.map((c,i)=>{
          const r=docs[i];

          const approved=
            r.get("admin")===true&&

            r.get("binding")===c.binding;

          return {
            id:c.id,

            host:new URL(c.url).host,

            topic:c.topic,

            service:c.service,

            approved,

            enabled:
              r.get("customer")===true,

            version:
              r.get("version")??0
          };
        })
      });
    }

    const c=options.find(
      x=>x.id===id
    );

    if(
      !c||

      action!=="toggle"||

      confirmed!==true||

      typeof enabled!=="boolean"||

      !Number.isSafeInteger(version)||

      version<1||

      !Number.isSafeInteger(version+1)
    ){
      throw new Blocked(
        "Invalid change."
      );
    }

    return await db.runTransaction(
      async tx=>{
        const ref=refs.doc(c.id);

        const row=await tx.get(ref);

        if(
          row.get("owner")!==uid||

          row.get("project")!==project||

          row.get("service")!==c.service
        ){
          throw new AccessDenied();
        }

        if(
          row.get("version")!==version||

          row.get("customer")!==(!enabled)
        ){
          throw new Blocked(
            "Refresh connection settings.",
            409
          );
        }

        if(
          enabled&&

          (
            row.get("admin")!==true||

            row.get("binding")!==c.binding||

            row.get("reviewId")!==await liveScope(
              db,
              tx,
              c
            )
          )
        ){
          throw new AccessDenied();
        }

        const at=Date.now();

        tx.update(ref,{
          customer:enabled,

          version:version+1,

          at,

          activatedAt:enabled
            ?FieldValue.serverTimestamp()
            :null
        });

        tx.create(
          db
            .collection("websiteIntegrationAudit")
            .doc(),

          {
            id,

            uid,

            project,

            customer:enabled,

            version:version+1,

            at
          }
        );

        return reply({
          saved:true
        });
      }
    );

  }catch(e){
    if(e instanceof Blocked){
      return reply(
        {
          message:e.message
        },

        e.status
      );
    }

    return reply(
      {
        message:"Check platform approval and active website release."
      },

      e instanceof AccessDenied
        ?403
        :503
    );
  }
}
