import {
  database
} from "@/lib/store";

import {
  Blocked,
  readBody
} from "@/lib/uploadShield";

import {
  AccessDenied
} from "@/lib/productionAccess";

import {
  active,
  events,
  registry
} from "@/lib/integrationRegistry";

import {
  checkReceipt
} from "@/lib/integrationEvents";

export const runtime="nodejs";

export async function POST(
  req:Request,

  ctx:{
    params:Promise<{
      connection:string
    }>
  }
){
  try{
    const {
      connection
    }=await ctx.params;

    const c=registry().find(
      x=>x.id===connection
    );

    if(!c)
      throw new AccessDenied();

    const bytes=await readBody(
      req,

      "application/json",

      2048
    );

    const {
      event,
      status
    }=checkReceipt(
      c.inbound,

      c.id,

      req.headers.get(
        "x-stockai-time"
      )??"",

      req.headers.get(
        "x-stockai-signature"
      )??"",

      bytes
    );

    const db=database();

    const ref=db
      .collection(events)
      .doc(event);

    await db.runTransaction(
      async tx=>{
        const scope=await active(
          db,
          tx,
          c
        );

        const r=await tx.get(ref);

        if(
          r.get("connection")!==c.id||

          r.get("version")!==scope.version||

          r.get("reviewId")!==scope.reviewId||

          r.get("topic")!==c.topic||

          !(r.get("attempts")>0)
        ){
          throw new AccessDenied();
        }

        if(r.get("receipt")){
          if(
            r.get("receipt")!==status
          ){
            throw new Blocked(
              "Conflicting receipt.",
              409
            );
          }

          return;
        }

        if(
          ![
            "running",
            "queued",
            "accepted",
            "failed"
          ].includes(
            r.get("status")
          )
        ){
          throw new Blocked(
            "Invalid event state.",
            409
          );
        }

        tx.update(ref,{
          receipt:status,

          status,

          updated:Date.now(),

          lease:null,

          due:null
        });
      }
    );

    return new Response(
      null,

      {
        status:204
      }
    );

  }catch(e){
    return new Response(
      null,

      {
        status:
          e instanceof AccessDenied
            ?403

            :e instanceof Blocked
              ?e.status

              :e instanceof SyntaxError
                ?400
                :503
      }
    );
  }
}
