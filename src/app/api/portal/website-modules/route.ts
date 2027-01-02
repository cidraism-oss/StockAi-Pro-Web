import {
  identity
} from "@/lib/identity";

import {
  safeId
} from "@/lib/projectFinance";

import {
  fingerprint
} from "@/lib/knowledgePrivacy";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

import {
  AccessDenied,
  productionAccess,
  verifiedRelease
} from "@/lib/productionAccess";

import {
  planWebsiteConversion
} from "@/lib/advanced/planWebsiteConversion";

import {
  prepareModuleRelease
} from "@/lib/advanced/prepareModuleRelease";

import {
  websiteModules,
  isWebsiteModule
} from "@/lib/websiteModules";

const reply=(
  data:object,
  status=200
)=>
  Response.json(data,{
    status,

    headers:{
      "Cache-Control":"private, no-store"
    }
  });

const ids=[
  "reservations",
  "listings",
  "recruitment",
  "memberships",
  "learning",
  "marketplace",
  "restaurant",
  "quotations",
  "portals",
  "workflows"
];

export async function POST(
  req:Request
){
  try{
    const u=await identity(req);

    if(
      !u?.uid||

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

    const b=await readJson(
      req,
      4096
    );

    const {
      action,
      project,
      reviewId,
      selected,
      expected
    }=b;

    const queue=db.collection(
      "websiteModuleRequests"
    );

    if(action==="role"){
      return reply({
        admin:
          u.role==="admin"&&
          uid===process.env.STOCKAI_OWNER_UID
      });
    }

    if(
      ![
        "status",
        "inbox",
        "preview"
      ].includes(action)&&

      b.confirmed!==true
    ){
      throw new Blocked(
        "Confirmation required."
      );
    }

    if(
      u.role==="admin"&&
      uid===process.env.STOCKAI_OWNER_UID
    ){
      if(action==="inbox"){
        const page=await queue
          .where("status","==","pending")
          .limit(30)
          .get();

        return reply({
          requests:page.docs.map(d=>({
            id:d.get("expected"),

            owner:d.get("owner"),

            project:d.get("project"),

            reviewId:d.get("reviewId"),

            selected:d.get("selected")
          }))
        });
      }

      if(
        !fingerprint(expected)||

        ![
          "approve",
          "dismiss"
        ].includes(action)
      ){
        throw new AccessDenied();
      }

      if(!fingerprint(reviewId))
        throw new AccessDenied();

      await db.runTransaction(async tx=>{
        const ref=queue.doc(reviewId);

        const row=await tx.get(ref);

        if(
          row.get("status")!=="pending"||

          row.get("expected")!==expected
        ){
          throw new AccessDenied();
        }

        if(action==="approve"){
          const owner=row.get("owner");

          const project=row.get("project");

          const selected=row.get("selected");

          const {
            plan,
            releaseDigest
          }=await planWebsiteConversion(
            db,

            tx,

            {
              owner,
              project,
              reviewId,
              selected
            }
          );

          if(releaseDigest!==expected)
            throw new AccessDenied();

          tx.create(
            db.doc(
              "websiteModuleApprovals/"+
              reviewId
            ),

            {
              owner,

              project,

              reviewId,

              selected,

              digest:plan.digest,

              releaseDigest,

              status:"approved",

              by:uid,

              at:Date.now()
            }
          );
        }

        tx.update(ref,{
          status:action==="approve"
            ?"approved"
            :"dismissed",

          by:uid,

          at:Date.now()
        });
      });

      return reply({
        saved:true
      });
    }

    if(
      u.role!=="customer"||

      !safeId(project)
    ){
      throw new AccessDenied();
    }

    const input={
      owner:uid,

      project,

      reviewId,

      selected
    };

    if(action==="status"){
      return reply(
        await db.runTransaction(async tx=>{
          const {
            root,
            approved
          }=await productionAccess(
            db,

            tx,

            uid,

            uid,

            project,

            "settings",

            ""
          );

          const env=await tx.get(root);

          const id=env.get(
            "activeReviewId"
          );

          if(
            !fingerprint(id)||

            !await verifiedRelease(
              db,
              tx,
              env,
              uid,
              project
            )
          ){
            throw new AccessDenied();
          }

          const [
            approval,
            s,
            request
          ]=await tx.getAll(
            db.doc(
              "websiteModuleApprovals/"+id
            ),

            root
              .collection("_system")
              .doc("websiteModules-v1"),

            queue.doc(id)
          );

          const accepted=
            approval.get("status")==="approved";

          const prepared=
            accepted&&

            s.get("reviewId")===id&&

            s.get("releaseDigest")===
              approval.get("releaseDigest");

          return {
            reviewId:id,

            request:
              request.get("status")??null,

            eligible:ids.filter(k=>{
              try{
                websiteModules(
                  [k],
                  approved
                );

                return true;

              }catch{
                return false;
              }
            }),

            selected:accepted
              ?approval.get("selected")
              :request.get("selected")??[],

            expected:accepted
              ?approval.get("releaseDigest")
              :null,

            prepared,

            enabled:prepared
              ?s.get("enabled")
              :{},

            version:prepared
              ?s.get("version")
              :0
          };
        })
      );
    }

    if(
      !fingerprint(reviewId)||

      !Array.isArray(selected)||

      !selected.length||

      selected.length>10||

      !selected.every(isWebsiteModule)
    ){
      throw new Blocked(
        "Check module selection."
      );
    }

    if(
      action==="preview"||
      action==="prepare"
    ){
      return reply(
        await prepareModuleRelease(
          db,

          u,

          input,

          action,

          expected
        )
      );
    }

    if(!fingerprint(expected)){
      throw new Blocked(
        "Preview first."
      );
    }

    return reply(
      await db.runTransaction(async tx=>{
        const {
          root,
          plan,
          releaseDigest
        }=await planWebsiteConversion(
          db,
          tx,
          input
        );

        if(releaseDigest!==expected){
          throw new Blocked(
            "Refresh the release.",
            409
          );
        }

        const approval=await tx.get(
          db.doc(
            "websiteModuleApprovals/"+
            reviewId
          )
        );

        if(action==="request"){
          if(approval.exists){
            throw new Blocked(
              "This release already has an approval record.",
              409
            );
          }

          tx.set(
            queue.doc(reviewId),

            {
              ...input,

              expected,

              status:"pending",

              at:Date.now()
            }
          );

          return {
            pending:true
          };
        }

        const {
          id,
          enabled,
          version
        }=b;

        if(
          action!=="toggle"||

          typeof enabled!=="boolean"||

          !plan.modules.some(
            m=>m.id===id
          )||

          approval.get("status")!=="approved"||

          approval.get("digest")!==plan.digest||

          approval.get("releaseDigest")!==expected
        ){
          throw new AccessDenied();
        }

        const ref=root
          .collection("_system")
          .doc("websiteModules-v1");

        const s=await tx.get(ref);

        if(
          s.get("reviewId")!==reviewId||

          s.get("releaseDigest")!==expected||

          s.get("digest")!==plan.digest||

          s.get("version")!==version||

          !Number.isSafeInteger(version)||

          !Number.isSafeInteger(version+1)||

          s.get("enabled."+id)!==(!enabled)
        ){
          throw new Blocked(
            "Settings changed. Refresh first.",
            409
          );
        }

        tx.update(ref,{
          ["enabled."+id]:enabled,

          version:version+1
        });

        tx.create(
          root.collection("_moduleHistory").doc(),

          {
            by:uid,

            reviewId,

            id,

            enabled,

            version:version+1,

            at:Date.now()
          }
        );

        return {
          saved:true
        };
      })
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
        message:"Check live website access, dependencies and approval."
      },

      e instanceof AccessDenied
        ?403
        :503
    );
  }
}
