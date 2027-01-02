import "server-only";

import {
  digest,
  fingerprint
} from "../knowledgePrivacy";

type Lesson={
  id:string;

  title:string;

  body:string;
};

type Course={
  title:string;

  lessons:Lesson[];

  revision:string;
};

type Enrolment={
  courseId:string;

  revision:string;

  subject:string;

  active:boolean;
};

type Progress={
  enrolmentId:string;

  completed:string[];

  percent:number;

  completedAt:number|null;
};

function text(
  v:string,

  max:number
){
  if(
    typeof v!=="string"||

    !v.trim()||

    v.length>max||

    v.includes("\0")
  ){
    throw Error(
      "Invalid course text"
    );
  }

  return v.trim();
}

export function course(
  title:string,

  items:readonly Lesson[]
):Course{
  if(
    !Array.isArray(items)||

    !items.length||

    items.length>200
  ){
    throw Error(
      "Invalid lesson count"
    );
  }

  const lessons=items.map(l=>{
    if(!fingerprint(l.id))
      throw Error("Invalid lesson ID");

    return {
      id:l.id,

      title:text(l.title,160),

      body:text(l.body,20000)
    };
  });

  if(
    new Set(
      lessons.map(l=>l.id)
    ).size!==lessons.length
  ){
    throw Error(
      "Duplicate lesson"
    );
  }

  const name=text(title,160);

  return {
    title:name,

    lessons,

    revision:digest([
      name,
      lessons
    ])
  };
}

export function enrolStudent(
  c:Course,

  courseId:string,

  subject:string
){
  if(
    !subject||

    !fingerprint(courseId)||

    !fingerprint(c.revision)
  ){
    throw Error(
      "Invalid enrolment"
    );
  }

  const data:Enrolment={
    courseId,

    subject,

    revision:c.revision,

    active:true
  };

  return {
    id:digest([
      courseId,
      c.revision,
      subject
    ]),

    data
  };
}

export function completeLesson(
  c:Course,

  e:Enrolment,

  subject:string,

  lessonId:string,

  prior?:Progress
):Progress{
  const current=course(
    c.title,
    c.lessons
  );

  if(
    e.active!==true||

    e.subject!==subject||

    e.revision!==current.revision||

    c.revision!==current.revision
  ){
    throw Error(
      "Course access changed"
    );
  }

  const enrolmentId=enrolStudent(
    c,
    e.courseId,
    subject
  ).id;

  const done=prior
    ?prior.completed
    :[];

  if(
    (
      prior&&
      prior.enrolmentId!==enrolmentId
    )||

    !Array.isArray(done)||

    done.length>c.lessons.length||

    done.some(
      (id,i)=>id!==c.lessons[i].id
    )
  ){
    throw Error(
      "Invalid course history"
    );
  }

  const completed=[...done];

  if(!done.includes(lessonId)){
    if(
      !fingerprint(lessonId)||

      c.lessons[done.length]?.id!==lessonId
    ){
      throw Error(
        "Complete lessons in order"
      );
    }

    completed.push(lessonId);
  }

  const percent=Math.floor(
    100*completed.length/
    c.lessons.length
  );

  return {
    enrolmentId,

    completed,

    percent,

    completedAt:percent===100
      ?prior?.completedAt??Date.now()
      :null
  };
}
