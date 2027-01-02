import {
  cart,
  quantity,
  limits,
  type Limits,
  type Line
} from "../productQuantity";

type Dish={
  id:string;

  name:string;

  currency:string;

  unitMinor:number;

  available:boolean;

  rules:Limits;
};

type Table={
  id:string;

  seats:number;

  active:boolean;
};

type State=
  |"submitted"
  |"preparing"
  |"ready"
  |"served"
  |"cancelled";

export function menu(
  items:readonly Dish[]
){
  if(
    !Array.isArray(items)||

    !items.length||

    items.length>500
  ){
    throw Error("Invalid menu");
  }

  const result=new Map<string,Dish>();

  for(const d of items){
    cart([
      {
        id:d.id,
        quantity:1
      }
    ]);

    if(
      result.has(d.id)||

      typeof d.name!=="string"||

      !d.name.trim()||

      d.name.length>120||

      ![
        "ZAR",
        "NAD"
      ].includes(d.currency)||

      !Number.isSafeInteger(d.unitMinor)||

      d.unitMinor<0||

      typeof d.available!=="boolean"
    ){
      throw Error("Invalid dish");
    }

    result.set(d.id,{
      id:d.id,

      name:d.name.trim(),

      unitMinor:d.unitMinor,

      currency:d.currency,

      available:d.available,

      rules:limits(d.rules)
    });
  }

  return result;
}

export function ticket(
  orderId:string,

  table:Table,

  guests:number,

  items:readonly Dish[],

  lines:Line[]
){
  if(
    !orderId||

    !table.id||

    table.active!==true||

    !Number.isSafeInteger(table.seats)||

    !Number.isSafeInteger(guests)||

    guests<1||

    guests>table.seats
  ){
    throw Error("Table unavailable");
  }

  const dishes=menu(items);

  let totalMinor=0;

  let currency="";

  const entries=cart(lines).map(line=>{
    const d=dishes.get(line.id);

    if(
      !d?.available||

      (
        currency&&
        currency!==d.currency
      )
    ){
      throw Error("Dish unavailable");
    }

    currency=d.currency;

    totalMinor+=quantity(
      line.quantity,
      d.rules
    )*d.unitMinor;

    if(!Number.isSafeInteger(totalMinor))
      throw Error("Ticket overflow");

    return {
      ...line,

      name:d.name,

      unitMinor:d.unitMinor
    };
  });

  return {
    orderId,

    tableId:table.id,

    guests,

    entries,

    totalMinor,

    currency,

    state:"submitted" as State,

    version:1,

    createdAt:Date.now()
  };
}

export function kitchen(
  row:ReturnType<typeof ticket>,

  version:number,

  next:State,

  role:"floor"|"kitchen"
){
  const allowed:Record<State,State[]>={
    submitted:[
      "preparing",
      "cancelled"
    ],

    preparing:[
      "ready"
    ],

    ready:[
      "served"
    ],

    served:[],

    cancelled:[]
  };

  const required=
    next==="served"||
    next==="cancelled"
      ?"floor"
      :"kitchen";

  if(
    role!==required||

    row.version!==version||

    !Number.isSafeInteger(version+1)||

    !allowed[row.state].includes(next)
  ){
    throw Error(
      "Invalid kitchen change"
    );
  }

  return {
    ...row,

    state:next,

    version:version+1,

    updatedAt:Date.now()
  };
}
