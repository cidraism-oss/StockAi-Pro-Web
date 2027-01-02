const categories=[
  "property",
  "vehicle",
  "service",
  "product"
] as const;

type Category=
  typeof categories[number];

type State=
  |"draft"
  |"published"
  |"withdrawn"
  |"sold";

type Fields={
  category:Category;

  title:string;

  description:string;

  location:string;

  priceMinor:number|null;

  currency:"ZAR"|"NAD";
};

export type Listing=Fields&{
  state:State;

  version:number;
};

function text(
  s:string,
  max:number
){
  if(
    typeof s!=="string"||

    !s.trim()||

    s.length>max||

    /[\x00-\x08\x0b-\x1f\x7f]/.test(s)
  ){
    throw Error(
      "Invalid listing text"
    );
  }

  return s.trim();
}

export function listing(
  v:Fields
):Listing{
  if(
    !categories.includes(v.category)||

    ![
      "ZAR",
      "NAD"
    ].includes(v.currency)||

    (
      v.priceMinor!==null&&

      (
        !Number.isSafeInteger(v.priceMinor)||
        v.priceMinor<0
      )
    )
  ){
    throw Error(
      "Invalid listing or price"
    );
  }

  return {
    category:v.category,

    title:text(v.title,160),

    description:text(v.description,5000),

    location:text(v.location,160),

    priceMinor:v.priceMinor,

    currency:v.currency,

    state:"draft",

    version:1
  };
}

export function changeListing(
  row:Listing,

  version:number,

  state:State,

  edit?:Fields
):Listing{
  const allowed:Record<State,State[]>={
    draft:[
      "draft",
      "published"
    ],

    published:[
      "withdrawn",
      "sold"
    ],

    withdrawn:[
      "draft",
      "published"
    ],

    sold:[]
  };

  if(
    row.version!==version||

    !Number.isSafeInteger(version+1)||

    !allowed[row.state].includes(state)||

    (
      edit&&
      state!=="draft"
    )
  ){
    throw Error(
      "Invalid listing change"
    );
  }

  return {
    ...listing(edit??row),

    state,

    version:version+1
  };
}

export function searchListings(
  rows:readonly Listing[],

  query:string,

  category?:Category,

  ceiling?:{
    currency:"ZAR"|"NAD";

    minor:number;
  }
){
  if(
    typeof query!=="string"||

    query.length>160||

    (
      category!==undefined&&
      !categories.includes(category)
    )||

    (
      ceiling&&

      (
        !Number.isSafeInteger(ceiling.minor)||
        ceiling.minor<0
      )
    )
  ){
    throw Error(
      "Invalid filter"
    );
  }

  const terms=query
    .trim()
    .toLowerCase()
    .split(/\s+/);

  return rows.filter(r=>{
    const content=[
      r.title,
      r.location,
      r.description
    ]
      .join(" ")
      .toLowerCase();

    return (
      r.state==="published"&&

      (
        !category||
        r.category===category
      )&&

      (
        !ceiling||

        (
          r.currency===ceiling.currency&&

          r.priceMinor!==null&&

          r.priceMinor<=ceiling.minor
        )
      )&&

      terms.every(
        t=>content.includes(t)
      )
    );
  });
}

export function enquiry(
  row:Listing,

  contact:string,

  message:string
){
  if(row.state!=="published")
    throw Error("Listing unavailable");

  return {
    contact:text(contact,200),

    message:text(message,2000),

    listingVersion:row.version,

    status:"new",

    createdAt:Date.now()
  };
}
