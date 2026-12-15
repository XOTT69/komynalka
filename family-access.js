import {createOpaqueToken,sha256Hex} from './password-auth.js';

const roles=['viewer','tenant','family'];
const fail=(error='FAMILY_DENIED',status=403)=>Response.json({error},{status});
const ok=data=>Response.json({success:true,...data});
const reference=/^[a-f0-9]{64}$/;
const addressOf=(value,id)=>value.addresses?.find(a=>!a.archivedAt&&String(a.id)===String(id));
const summary=g=>({id:g.id,addressId:g.addressId,role:g.role,name:g.name,expires:g.expires});

// Only the Worker constructs the actor and the internal action. A public
// reference locates the owner but is never sufficient to read their records.
export async function familyRequest(env,login,input,request){
  const ns=env.ACCOUNT_STORE,owner=ns.idFromName(login).toString();
  const local=(op,fields={})=>request(env,login,{action:'family',op,...fields});
  const {op,id,role,addressId}=input;
  if(['list','revoke','role','forget'].includes(op))return local(op,{id,role});
  if(op==='invite'){
    const token=createOpaqueToken();
    const result=await local(op,{addressId,role,digest:await sha256Hex(token)});
    return {...result,code:owner+'.'+token};
  }
  const {actor,joined}=await local('identity');
  let target,fields={id};
  if(op==='accept'){
    const parts=String(input.code||'').split('.');
    if(parts.length!==2||!parts.every(x=>reference.test(x))||parts[0]===owner)return {error:'FAMILY_INVALID'};
    target=parts[0];
    fields={digest:await sha256Hex(parts[1]),name:String(input.name||'').trim().slice(0,40)};
    if(!fields.name)return {error:'FAMILY_NAME'};
  }else if(['open','paid','leave','reading'].includes(op)){
    target=joined.find(item=>item.id===id)?.target;
    fields={id,revision:input.revision,record:input.record,meter:input.meter,reading:input.reading,month:input.month};
  }
  if(!target)return {error:'FAMILY_DENIED'};
  let stub;
  try{stub=ns.get(ns.idFromString(target));}catch{return {error:'FAMILY_INVALID'};}
  const response=await stub.fetch(new Request('https://account.internal',{method:'POST',
    body:JSON.stringify({action:'family-remote',op,actor,...fields})}));
  const data=await response.json();
  if(!response.ok)return {error:data.error};
  if(op==='accept')return local('remember',{actor,target,id:data.id,label:data.label});
  if(op==='leave')return local('forget',{id});
  return data;
}

function recordsOf(address,role){
  const rows=(address.records||[]).map(({id,month,total,paid,paymentStatus,paidAmount,wCur,hwCur,dCur,nCur,gCur})=>
    Object.fromEntries(Object.entries({id,month,total,paid,paymentStatus,paidAmount,wCur,hwCur,dCur,nCur,gCur})
      .filter(([,v])=>['number','string','boolean'].includes(typeof v))))
    .sort((a,b)=>String(b.month).localeCompare(String(a.month)));
  return role==='tenant'?rows.slice(0,1):rows;
}

// Runs inside the owner's serialized AccountStore. Payment writes return
// a patch for the normal revision, mirror and backup path in that same lock.
export async function familyAction(storage,state,b){
  if(!state?.value||state.deleted)return fail();
  const now=Date.now(),value=state.value;
  const f=await storage.get('family')||{actor:createOpaqueToken(),grants:[],joined:[],events:[]};
  f.grants=f.grants.filter(g=>(!g.expires||g.expires>now)&&addressOf(value,g.addressId));
  const save=async data=>{await storage.put('family',f);return ok(data);};
  const log=(g,type,detail={})=>{
    f.events=[{type,at:now,name:g.name,addressId:g.addressId,...detail},...f.events].slice(0,60);
  };
  if(b.action==='family'){
    switch(b.op){
      case 'identity':return save({actor:f.actor,joined:f.joined});
      case 'remember':
        if(f.actor!==b.actor)return fail();
        if(!f.joined.some(j=>j.id===b.id))f.joined.push({id:b.id,target:b.target,label:b.label});
        return save({});
      case 'forget':
        f.joined=f.joined.filter(j=>j.id!==b.id);return save({});
      case 'list':return ok({grants:f.grants.map(summary),events:f.events,joined:f.joined.map(({id,label})=>({id,label}))});
      case 'invite':{
        const address=addressOf(value,b.addressId);
        if(!address||!roles.includes(b.role))return fail('FAMILY_ADDRESS',400);
        if(f.grants.length>=30)return fail('FAMILY_LIMIT',400);
        const g={addressId:address.id,id:createOpaqueToken(16),role:b.role,digest:b.digest,expires:now+48*3600000,name:''};
        f.grants.push(g);return save({grant:summary(g)});
      }
      case 'role':
      case 'revoke':{
        const g=f.grants.find(item=>item.id===b.id);
        if(!g)return fail();
        if(b.op==='role'){
          if(!roles.includes(b.role)||!g.actor)return fail();
          g.role=b.role;log(g,'role',{role:g.role});
        }else{log(g,'revoke');f.grants=f.grants.filter(item=>item!==g);}
        return save({});
      }
      default:return fail();
    }
  }
  if(!b.actor||b.actor===f.actor)return fail();
  if(b.op==='accept'){
    const g=f.grants.find(item=>item.digest===b.digest);
    if(!g||g.actor&&g.actor!==b.actor)return fail();
    // A retry after a dropped response can repair this same account's index.
    if(!g.actor){
      if(f.grants.some(other=>other.actor===b.actor&&other.addressId===g.addressId))return fail('FAMILY_DUPLICATE');
      Object.assign(g,{actor:b.actor,name:b.name,expires:null});log(g,'accept');
    }
    return save({id:g.id,label:String(addressOf(value,g.addressId).name||'Дім').slice(0,100)});
  }
  const g=f.grants.find(item=>item.actor===b.actor&&item.id===b.id);
  if(!g)return fail();
  const address=addressOf(value,g.addressId);
  if(b.op==='leave'){
    log(g,'leave');f.grants=f.grants.filter(item=>item!==g);return save({});
  }
  if(b.op==='open')return ok({name:address.name,role:g.role,revision:state.revision,records:recordsOf(address,g.role)});
  if(g.role==='viewer')return fail();
  if(b.op==='reading'){
    if(!['wCur','hwCur','dCur','nCur','gCur'].includes(b.meter)||typeof b.month!=='string'||!/^20\d\d-(0[1-9]|1[0-2])$/.test(b.month)||
       !Number.isFinite(b.reading)||b.reading<0||b.reading>1e9)return fail('FAMILY_INVALID',400);
    log(g,'reading',{meter:b.meter,month:b.month,reading:b.reading});return save({});
  }
  if(b.op!=='paid'||g.role!=='family')return fail();
  const row=address.records?.find(r=>r.id===b.record);
  if(state.revision!==b.revision||!row||!(Number(row.total)>0)||row.paid||row.paymentStatus==='paid')return fail('CONFLICT',409);
  Object.assign(row,{paid:true,paymentStatus:'paid',paidAmount:Number(row.total)});
  log(g,'paid',{month:row.month,total:row.total});
  return {family:f,value};
}
