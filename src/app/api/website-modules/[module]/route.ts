import {
  FieldPath
} from "firebase-admin/firestore";

import {
  identity
} from "@/lib/identity";

import {
  safeId
} from "@/lib/projectFinance";

import {
  AccessDenied
} from "@/lib/productionAccess";

import {
  moduleAccess
} from "@/lib/advanced/productionAccess";

import {
  booking
} from "@/lib/advanced/booking";

import {
  isWebsiteModule
} from "@/lib/websiteModules";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

import {
  fingerprint,
  digest
} from "@/lib/knowledgePrivacy";

import {
  listing
} from "@/lib/modules/listings";

import {
  vacancy
} from "@/lib/modules/recruitment";

import {
  membershipPlan
} from "@/lib/modules/memberships";

import {
  course
} from "@/lib/modules/learning";

import {
  vendor
} from "@/lib/modules/marketplace";

import {
  menu
} from "@/lib/modules/restaurant";

import {
  workflow
} from "@/lib/modules/workflows";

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

function build(
  key:string,

  id:string,

  v:any
){
  switch(key){
    case "listings/listings":
      return listing(v);

    case "recruitment/vacancies":
      return vacancy(v);

    case "memberships/plans":
      return membershipPlan(v);

    case "learning/courses":
      return course(
        v.title,
        v.lessons
      );

    case "marketplace/vendors":
      return vendor(
        id,
        v.name
      );

    case "restaurant/menus":
      return {
        items:[
          ...menu(v.items).values()
        ]
      };

    case "workflows/definitions":
      return workflow(
        v.name,
        v.steps
      );

    default:
      throw new Blocked(
        "Use the dedicated operation for this record."
      );
  }
}

export async function POST(
  req:Request,

  ctx:{
    params:Promise<{
      module:string
    }>
  }
){
  try{
    const u=await identity(req);

    const {
      module:m
    }=await ctx.params;

    if(
      u?.role!=="customer"||

      !isWebsiteModule(m)||

      (
        req.headers.has("sec-fetch-site")&&

        req.headers.get("sec-fetch-site")!==
          "same-origin"
      )
    ){
      throw new AccessDenied();
    }

    const b=await readJson(
      req,
      65536
    );

    const {
      project,
      reviewId,
      record,
      action,
      requestId,
      after
    }=b;

    if(
      !safeId(project)||

      !safeId(record)||

      !fingerprint(reviewId)||

      ![
        "list",
        "create",
        "reserve",
        "available"
      ].includes(action)||

      (
        after!==undefined&&
        !safeId(after)
      )
    ){
      throw new Blocked(
        "Invalid module request."
      );
    }

    const result=await u.db.runTransaction(
      async tx=>{
        const read=
          action==="list"||
          action==="available";

        const a=await moduleAccess(
          u.db,

          tx,

          u.uid,

          u.uid,

          project,

          m,

          record,

          read?"read":"create"
        );

        if(a.reviewId!==reviewId)
          throw new AccessDenied();

        const col=a.collection;

        const root=col.parent!;

        if(action==="list"){
          const q=col.orderBy(
            FieldPath.documentId()
          );

          const page=await tx.get(
            (
              after
                ?q.startAfter(after)
                :q
            ).limit(11)
          );

          return {
            rows:page.docs
              .slice(0,10)
              .map(d=>({
                id:d.id,

                data:d.data()
              })),

            next:page.size>10
              ?page.docs[9].id
              :null
          };
        }

        if(action!=="create"){
          if(
            m!=="reservations"||
            record!=="reservations"
          ){
            throw new AccessDenied();
          }

          return booking(
            tx,

            root,

            reviewId,

            u.uid,

            b
          );
        }

        if(
          !fingerprint(requestId)||
          !b.data
        ){
          throw new Blocked(
            "Request ID and data required."
          );
        }

        const id=digest([
          reviewId,
          m,
          record,
          requestId
        ]);

        const ref=col.doc(id);

        const old=await tx.get(ref);

        const signature=digest(b.data);

        if(old.exists){
          if(
            old.get("_request")!==
            signature
          ){
            throw new Blocked(
              "Request ID reused.",
              409
            );
          }

          return {id};
        }

        let data;

        try{
          data=build(
            m+"/"+record,
            id,
            b.data
          );

        }catch{
          throw new Blocked(
            "Invalid or unsupported record."
          );
        }

        tx.create(ref,{
          ...data,

          _request:signature
        });

        tx.create(
          root.collection("auditEvents").doc(),

          {
            actor:u.uid,

            action:"module_create",

            target:col.id+"/"+id,

            createdAt:new Date()
          }
        );

        return {id};
      }
    );

    return reply(result);

  }catch(e){
    if(e instanceof Blocked)
      return reply(
        {message:e.message},
        e.status
      );

    return reply(
      {
        message:"Check module access and release status."
      },

      e instanceof AccessDenied
        ?403
        :503
    );
  }
}
