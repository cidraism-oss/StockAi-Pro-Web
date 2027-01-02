import {
  main,
  sweepShield
} from "./backup.mjs";

export async function monitor(
  db,
  sweep=sweepShield
){
  const result=await sweep(db);

  return result.errors||
    result.warnings.length
      ?"degraded"
      :"checked";
}

await main(
  import.meta.url,
  db=>monitor(db)
);
