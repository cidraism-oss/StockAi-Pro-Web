import "server-only";

import type {
  Firestore,
  Transaction
} from "firebase-admin/firestore";

import {
  safeId
} from "./projectFinance";

import {
  digest,
  fingerprint
} from "./knowledgePrivacy";

import {
  AccessDenied,
  productionAccess,
  verifiedRelease
} from "./productionAccess";

export const services={
  email:[
    "email",
    "enquiry.created"
  ],

  messaging:[
    "messaging",
    "message.created"
  ],

  calendar:[
    "booking",
    "reservation.created"
  ],

  crm:[
    "auth",
    "contact.created"
  ],

  payments:[
    "payments",
    "payment.verified"
  ]
} as const;

type Service=
  keyof typeof services;

type Config={
  owner:string;

  project:string;

  service:Service;

  url:string;

  inbound:string;

  outbound:string;
};

export const connections=
  "websiteIntegrations";

export const events=
  "websiteIntegrationEvents";

export function registry(){
  const list:Config[]=JSON.parse(
    process.env.WEBSITE_INTEGRATIONS??"[]"
  );

  if(
    !Array.isArray(list)||

    list.length>100
  ){
    throw Error(
      "Invalid registry"
    );
  }

  const keys=new Set<string>();

  const ids=new Set<string>();

  return list.map(({
    owner,
    project,
    service,
    url,
    inbound,
    outbound
  })=>{
    if(
      !safeId(owner)||

      !safeId(project)||

      typeof service!=="string"||

      !Object.hasOwn(
        services,
        service
      )
    ){
      throw Error(
        "Invalid connection"
      );
    }

    const endpoint=new URL(url);

    if(
      endpoint.protocol!=="https:"||

      endpoint.username||

      endpoint.password||

      endpoint.search||

      endpoint.hash||

      endpoint.port||

      endpoint.href!==url
    ){
      throw Error(
        "Invalid endpoint"
      );
    }

    for(const key of [
      inbound,
      outbound
    ]){
      if(
        !fingerprint(key)||

        keys.has(key)
      ){
        throw Error(
          "Invalid connection key"
        );
      }

      keys.add(key);
    }

    const id=digest([
      "integration-v1",

      owner,

      project,

      service
    ]);

    if(ids.has(id)){
      throw Error(
        "Duplicate connection"
      );
    }

    ids.add(id);

    const binding=digest([
      id,

      url,

      inbound,

      outbound
    ]);

    return {
      id,

      owner,

      project,

      service,

      url,

      inbound,

      outbound,

      binding,

      topic:services[service][1]
    };
  });
}

export type Connection=
  ReturnType<typeof registry>[number];

export async function liveScope(
  db:Firestore,

  tx:Transaction,

  c:Connection
){
  const {
    root,
    approved
  }=await productionAccess(
    db,

    tx,

    c.owner,

    c.owner,

    c.project,

    "settings",

    ""
  );

  const [
    env,
    flags,
    platform
  ]=await tx.getAll(
    root,

    db.doc("settings/coreEngines"),

    db.doc("settings/platform")
  );

  const feature=
    services[c.service][0];

  if(
    !approved.includes(feature)||

    flags.get("core")!==true||

    flags.get("website")!==true||

    !platform.exists||

    platform.get("maintenance")===true||

    !await verifiedRelease(
      db,

      tx,

      env,

      c.owner,

      c.project
    )
  ){
    throw new AccessDenied();
  }

  if(feature==="booking"){
    await productionAccess(
      db,

      tx,

      c.owner,

      c.owner,

      c.project,

      "read",

      feature
    );
  }

  return env.get(
    "activeReviewId"
  ) as string;
}

export async function active(
  db:Firestore,

  tx:Transaction,

  c:Connection
){
  const row=await tx.get(
    db
      .collection(connections)
      .doc(c.id)
  );

  if(
    row.get("owner")!==c.owner||

    row.get("project")!==c.project||

    row.get("service")!==c.service||

    row.get("binding")!==c.binding||

    row.get("admin")!==true||

    row.get("customer")!==true||

    row.get("reviewId")!==await liveScope(
      db,
      tx,
      c
    )
  ){
    throw new AccessDenied();
  }

  return {
    version:
      row.get("version") as number,

    reviewId:
      row.get("reviewId") as string
  };
}
