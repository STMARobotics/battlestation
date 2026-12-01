export const PROTOTYPE_TYPES=['float','int','string'];

export function prototypeMemberAssignment(students,rawName){
 const name=String(rawName??'').trim().replace(/\s+/g,' ');
 if(!name||name.length>100)throw Error('Enter a member name up to 100 characters.');
 const existing=students.find(s=>s.name.trim().replace(/\s+/g,' ').toLowerCase()===name.toLowerCase());
 if(existing){
  if(!existing.active)throw Error('This member is inactive. Restore them in Admin before assigning them.');
  return {students,memberId:existing.id};
 }
 if(students.length>=500)throw Error('The student roster is full. Use an existing member.');
 const student={id:crypto.randomUUID(),name,active:true};
 return {students:[...students,student],memberId:student.id};
}

export function prototypeValue(raw,type){
 if(!PROTOTYPE_TYPES.includes(type))throw Error('Choose a data type.');
 const text=String(raw??'').trim();
 if(type==='string')return text;
 if(!text)return null;
 const value=Number(text);
 if(!Number.isFinite(value)||type==='int'&&!Number.isSafeInteger(value))throw Error(type==='int'?'Enter a whole number.':'Enter a finite decimal number.');
 return value;
}

export function validPrototypes(w){
 if(w.prototypes===undefined)return true;
 const text=(v,max,required=false)=>typeof v==='string'&&v.length<=max&&(!required||!!v.trim());
 const unique=rows=>new Set(rows).size===rows.length;
 return Array.isArray(w.prototypes)&&w.prototypes.length<=1000&&unique(w.prototypes.map(p=>p?.id))&&w.prototypes.every(p=>
  p&&text(p.id,100,true)&&text(p.name,100,true)&&text(p.status,2000)&&
  Array.isArray(p.members)&&p.members.length<=500&&unique(p.members)&&p.members.every(id=>text(id,100,true)&&(w.students||[]).some(s=>s.id===id))&&
  Array.isArray(p.fields)&&p.fields.length<=50&&unique(p.fields.map(f=>f?.id))&&unique(p.fields.map(f=>typeof f?.label==='string'?f.label.trim().toLowerCase():null))&&p.fields.every(f=>
   f&&text(f.id,100,true)&&text(f.label,100,true)&&text(f.unit,40)&&PROTOTYPE_TYPES.includes(f.type)&&
   (f.type==='string'?text(f.value,2000):f.value===null||typeof f.value==='number'&&Number.isFinite(f.value)&&(f.type!=='int'||Number.isSafeInteger(f.value)))
  )
 );
}
