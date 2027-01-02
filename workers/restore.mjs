import {
  check,
  download,
  execute,
  hash,
  main
} from "./backup.mjs";

export async function restore(
  db,
  j,
  guard,
  read=download
){
  check(
    j.stage==="websiteRecoveryStaging/"+j.id
  );

  const {raw}=await read(j);

  const root="coreBuildJobs/"+j.job;

  const records=raw
    .toString("utf8")
    .trimEnd()
    .split("\n");

  const seen=new Set();

  check(records.length<=2000);

  for(const line of records){
    const [path,data]=JSON.parse(line);

    check(
      data[0]==="map"&&
      !seen.has(path)
    );

    check(
      !seen.size
        ?path===root
        :path.startsWith(root+"/")&&
          /^(tasks\/[^/]+|artifacts\/[^/]+(\/(files|chunks|attempts)\/[^/]+)?)$/
            .test(
              path.slice(root.length+1)
            )
    );

    seen.add(path);
  }

  const ref=db.doc(j.stage);

  const parts=ref.collection("parts");

  const step=512*1024;

  let count=0;

  for(
    let i=0;
    i<raw.length;
    i+=step
  ){
    const bytes=raw.subarray(i,i+step);

    const part=parts.doc(
      String(count++)
    );

    await guard();

    const old=await part.get();

    if(old.exists){
      check(
        bytes.equals(old.get("bytes"))
      );
    }else{
      await part.create({bytes});
    }

    check(
      bytes.equals(
        (await part.get()).get("bytes")
      )
    );
  }

  return {
    status:"staged",

    stage:tx=>tx.create(ref,{
      schema:1,

      job:j.job,
      scope:j.scope,
      source:j.source,
      manifest:j.manifest,

      count,
      records:seen.size,

      sha256:hash(raw),

      at:Date.now()
    })
  };
}

await main(
  import.meta.url,
  db=>execute(db,"restore",restore)
);
