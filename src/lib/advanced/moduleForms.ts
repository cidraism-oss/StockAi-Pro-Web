import type {
  WebsiteModule
} from "../websiteModules";

type Form={
  record:string;

  fields:string[];

  label:string;
};

export const forms:Record<
  WebsiteModule,
  Form
>={
  reservations:{
    record:"reservations",

    fields:[],

    label:"Bookings"
  },

  listings:{
    record:"listings",

    fields:[
      "title",
      "category",
      "description",
      "location",
      "price",
      "currency"
    ],

    label:"Listing drafts"
  },

  recruitment:{
    record:"vacancies",

    fields:[
      "title",
      "description",
      "location",
      "closing"
    ],

    label:"Vacancies"
  },

  memberships:{
    record:"plans",

    fields:[
      "name",
      "days",
      "price",
      "currency"
    ],

    label:"Membership plans"
  },

  learning:{
    record:"courses",

    fields:[
      "title",
      "lessons"
    ],

    label:"Courses"
  },

  marketplace:{
    record:"vendors",

    fields:[
      "name"
    ],

    label:"Vendors"
  },

  restaurant:{
    record:"menus",

    fields:[
      "dishes",
      "currency"
    ],

    label:"Menus"
  },

  quotations:{
    record:"requests",

    fields:[],

    label:"Quote requests"
  },

  portals:{
    record:"requests",

    fields:[],

    label:"Service requests"
  },

  workflows:{
    record:"definitions",

    fields:[
      "name",
      "stages"
    ],

    label:"Workflows"
  }
};

export function minor(
  value:string
){
  if(
    !/^\d+(\.\d{1,2})?$/.test(value)
  ){
    throw Error(
      "Enter a price such as 125.50."
    );
  }

  const [
    whole,
    decimal=""
  ]=value.split(".");

  const result=Number(
    whole+
    decimal.padEnd(2,"0")
  );

  if(!Number.isSafeInteger(result)){
    throw Error(
      "Price too large."
    );
  }

  return result;
}

export function formData(
  id:WebsiteModule,

  data:FormData,

  key:string
){
  const get=(k:string)=>
    String(
      data.get(k)??""
    ).trim();

  const title=get("title");

  const name=get("name");

  const currency=get("currency");

  const description=get(
    "description"
  );

  const location=get(
    "location"
  );

  function pairs(
    field:string
  ){
    return get(field)
      .split(/\r?\n/)
      .map(line=>{
        const at=line.indexOf("|");

        const a=line
          .slice(0,at)
          .trim();

        const b=line
          .slice(at+1)
          .trim();

        if(
          at<1||
          !a||
          !b
        ){
          throw Error(
            "Enter two values separated by | on each line."
          );
        }

        return [a,b];
      });
  }

  switch(id){
    case "listings":
      return {
        title,

        description,

        location,

        currency,

        category:get("category"),

        priceMinor:get("price")
          ?minor(get("price"))
          :null
      };

    case "recruitment":
      return {
        title,

        description,

        location,

        closesAt:Date.parse(
          get("closing")+"+02:00"
        )
      };

    case "memberships":
      return {
        name,

        days:Number(get("days")),

        currency,

        priceMinor:minor(
          get("price")
        ),

        active:false
      };

    case "marketplace":
      return {
        name
      };

    case "learning":
      return {
        title,

        lessons:pairs("lessons").map(
          ([title,body],i)=>({
            id:
              key.slice(0,60)+
              i.toString(16).padStart(4,"0"),

            title,

            body
          })
        )
      };

    case "restaurant":
      return {
        items:pairs("dishes").map(
          ([name,price],i)=>({
            id:key+"_"+i,

            name,

            currency,

            unitMinor:minor(price),

            available:true,

            rules:{}
          })
        )
      };

    case "workflows":
      return {
        name,

        steps:pairs("stages").map(
          ([name,role])=>({
            name,

            role
          })
        )
      };

    default:
      throw Error(
        "This panel is read only."
      );
  }
}
