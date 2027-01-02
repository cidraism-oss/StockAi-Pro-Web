import {
  check,
  download,
  execute,
  main,
  replicateEncryptedObject
} from "./backup.mjs";

export async function replicate(
  db,
  j,
  guard,
  read=download,
  send=replicateEncryptedObject
){
  const {bytes}=await read(j);

  await guard();

  const receipt=await send(
    j.replicaKey,
    j.source,
    j.manifest,
    bytes,
    j.manifest
  );

  check(
    receipt===j.manifest
  );

  return {
    status:"replicated",
    receipt,
    bytes:bytes.length
  };
}

await main(
  import.meta.url,
  db=>execute(db,"replicate",replicate)
);
