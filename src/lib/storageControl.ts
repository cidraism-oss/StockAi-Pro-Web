import "server-only";
import type {Firestore} from "firebase-admin/firestore";
import {getApp} from "firebase-admin/app";
import {getStorage} from "firebase-admin/storage";
import {firebaseTarget} from "./firebaseStorage";
import {s3Target} from "./s3Storage";
import {archiveId,destination,readArchive,type Archive} from "./storageRouter";
import {storageUsage,type Provider} from "./storageUsage";
import {queueMigration,retryMigration} from "./storageMigration";
import {fingerprint} from "./knowledgePrivacy";
import {readDemoPackage} from "./packageWorker";

export const migrations="websiteStorageMigrations";
const config="settings/coreEngines";

export async function providerView(db:Firestore,p:Provider,enabled:boolean){
  let target;

  try{
    target=p==="firebase"?firebaseTarget():s3Target();
  }
  catch{
    return {
      provider:p,
      enabled,
      configured:false,
      ready:false,
      usage:null
    };
  }

  let ready=false;

  if(enabled){
    try{
      await destination(db,p);
      ready=true;
    }catch{}
  }

  return {
    provider:p,
    enabled,
    configured:true,
    ready,
    usage:await storageUsage(db,target)
  };
}

export async function firebaseSwitch(
  db:Firestore,
  uid:string,
  version:number,
  enabled:boolean
){
  if(
    !uid||
    uid!==process.env.STOCKAI_OWNER_UID||
    typeof enabled!=="boolean"||
    !Number.isSafeInteger(version)||
    version<0||
    !Number.isSafeInteger(version+1)
  )throw Error("Invalid switch");

  if(enabled){
    firebaseTarget();

    const id=process.env.WEBSITE_ARCHIVE_KEY_ID??"";
    const keys=JSON.parse(process.env.WEBSITE_ARCHIVE_KEYS??"{}");

    if(
      !/^[a-z0-9-]{1,48}$/.test(id)||
      typeof keys?.[id]!=="string"||
      !/^[a-f0-9]{64}$/i.test(keys[id])
    )throw Error("Key unavailable");

    await getStorage(getApp("stockai-web"))
      .bucket(process.env.FIREBASE_STORAGE_BUCKET)
      .getMetadata();
  }

  const ref=db.doc(config);
  const event=db.collection("websiteStorageAudit").doc();

  return db.runTransaction(async tx=>{
    const cfg=await tx.get(ref);

    if(
      (cfg.get("websiteArchiveVersion")??0)!==version||
      (cfg.get("websiteFirebaseArchives")===true)===enabled
    )return false;

    tx.set(ref,{
      websiteFirebaseArchives:enabled,
      websiteArchiveVersion:version+1
    },{merge:true});

    tx.create(event,{
      uid,
      at:Date.now(),
      enabled,
      version:version+1,
      provider:"firebase"
    });

    return true;
  });
}

export async function requestArchive(
  db:Firestore,
  uid:string,
  job:string,
  p:Provider
){
  if(
    !uid||
    uid!==process.env.STOCKAI_OWNER_UID||
    typeof job!=="string"||
    !/^[A-Za-z0-9-]{1,100}$/.test(job)||
    !["firebase","s3"].includes(p)
  )throw Error("Invalid request");

  const row=await db.doc("coreBuildJobs/"+job).get();

  if(
    row.get("engine")!=="website"||
    row.get("status")!=="completed"||
    row.get("scope.delivery")!=="demo"||
    row.get("scope.quoteId")!==job
  )throw Error("Build unavailable");

  return queueMigration(
    db,
    uid,
    row.get("scope"),
    job,
    row.get("workflow.receipts.packageDemo"),
    p
  );
}

export async function reviewArchive(
  db:Firestore,
  uid:string,
  id:string,
  retry:boolean
){
  if(
    !uid||
    uid!==process.env.STOCKAI_OWNER_UID||
    !fingerprint(id)
  )throw Error("Invalid request");

  const ref=db.collection(migrations).doc(id);
  const row=await ref.get();

  const a:Archive=row.get("archive");

  if(!a||archiveId(a)!==id)
    throw Error("Archive changed");

  if(retry){
    await retryMigration(db,uid,id);
    return "queued";
  }

  if(row.get("status")!=="verified")
    throw Error("Archive unavailable");

  const files=await readDemoPackage(
    db,
    a.job,
    a.scope,
    a.receipt
  );

  const raw=await readArchive(db,a);

  if(!raw.equals(Buffer.from(JSON.stringify([...files]))))
    throw Error("Archive mismatch");

  await ref.update({
    verifiedAt:Date.now(),
    verifiedBy:uid
  },{
    lastUpdateTime:row.updateTime!
  });

  return "verified";
}
