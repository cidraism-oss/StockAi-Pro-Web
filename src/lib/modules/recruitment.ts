import "server-only";

import {
  digest,
  fingerprint
} from "../knowledgePrivacy";

type Vacancy={
  title:string;

  description:string;

  location:string;

  closesAt:number;

  open:boolean;
};

type Stage=
  |"submitted"
  |"shortlisted"
  |"interview"
  |"offered"
  |"accepted"
  |"rejected"
  |"withdrawn";

type Application={
  applicant:string;

  vacancyId:string;

  cvId:string;

  letter:string;

  stage:Stage;

  version:number;

  submittedAt:number;

  updatedAt:number;
};

function text(
  s:string,

  max:number
){
  if(
    typeof s!=="string"||

    !s.trim()||

    s.length>max||

    s.includes("\0")
  ){
    throw Error("Invalid text");
  }

  return s.trim();
}

export function vacancy(
  v:Omit<Vacancy,"open">,

  now=Date.now()
):Vacancy{
  if(
    !Number.isSafeInteger(v.closesAt)||

    v.closesAt<=now
  ){
    throw Error(
      "Invalid closing time"
    );
  }

  return {
    title:text(v.title,160),

    description:text(v.description,8000),

    location:text(v.location,160),

    closesAt:v.closesAt,

    open:true
  };
}

// File metadata must come from the trusted
// upload record for this project.

export function apply(
  v:Vacancy,

  vacancyId:string,

  applicant:string,

  letter:string,

  file:{
    id:string;

    owner:string;

    clean:boolean;
  },

  consent:boolean,

  now=Date.now()
){
  if(
    !fingerprint(vacancyId)||

    !applicant||

    v.open!==true||

    !Number.isSafeInteger(now)||

    !Number.isSafeInteger(v.closesAt)||

    now>=v.closesAt||

    consent!==true||

    !fingerprint(file.id)||

    file.owner!==applicant||

    file.clean!==true
  ){
    throw Error(
      "Application unavailable"
    );
  }

  const data:Application={
    applicant,

    vacancyId,

    cvId:file.id,

    letter:text(letter,4000),

    stage:"submitted",

    version:1,

    submittedAt:now,

    updatedAt:now
  };

  return {
    id:digest([
      vacancyId,
      applicant
    ]),

    data
  };
}

export function moveApplication(
  row:Application,

  version:number,

  next:Stage,

  actor:string,

  recruiter:boolean,

  now=Date.now()
):Application{
  const allowed:Record<Stage,Stage[]>={
    submitted:[
      "shortlisted",
      "rejected"
    ],

    shortlisted:[
      "interview",
      "rejected"
    ],

    interview:[
      "offered",
      "rejected"
    ],

    offered:[
      "rejected"
    ],

    accepted:[],

    rejected:[],

    withdrawn:[]
  };

  const applicant=
    actor===row.applicant;

  const permitted=applicant
    ?(
      next==="withdrawn"&&
      allowed[row.stage].length>0
    )||(
      next==="accepted"&&
      row.stage==="offered"
    )

    :recruiter===true&&
      allowed[row.stage].includes(next);

  if(
    !actor||

    !permitted||

    row.version!==version||

    !Number.isSafeInteger(version+1)||

    !Number.isSafeInteger(now)||

    now<row.updatedAt
  ){
    throw Error(
      "Invalid application change"
    );
  }

  return {
    ...row,

    stage:next,

    version:version+1,

    updatedAt:now
  };
}
