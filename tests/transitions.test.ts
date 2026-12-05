import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {connectionSchema,type Board} from '../shared/contracts';
import {createOperations} from '../server/operations';
import {applyReviewedTransition,discoverTransitions,transitionReview} from '../server/transitions';

const scope={site:'https://example.atlassian.net',accountId:'user',revision:'1'};
const config=connectionSchema.parse({boardUrl:scope.site+'/boards/1'});
const issue={key:'TEST-1',statusId:'1'};
const board={issues:[issue],columns:[{name:'Review',statusIds:['2','3']}]} as Board;
const target={id:'21',name:'Review',to:{id:'2',name:'Validation ready',statusCategory:{key:'indeterminate'}},
 fields:{points:{name:'Points',required:true,schema:{type:'number'}}}};
function fixture(){
 const state={issue:{...issue},transitions:[structuredClone(target)],writes:0,timeout:false};
 const read=()=>discoverTransitions(config,issue.key,1,async()=>({...board,issues:[state.issue]} as Board),async()=>({
  availableTransitions:async()=>state.transitions,
  transition:async()=>{state.writes++;if(state.timeout)throw Error('timeout after acceptance');}
 }));
 return {state,read};
}
test('review pins issue, source, connection, sprint and transition metadata before dispatch',async()=>{
 for(const change of ['site','account','revision','sprint','required','choices','destination','source','unavailable','missing field','duplicate id','issue gone']){
  const {state,read}=fixture(),preview=await read(),option=preview.options[0];
  const current={...scope};
  const input={key:issue.key,operationId:randomUUID(),sourceStatusId:'1',transitionId:option.id,statusId:option.statusId,sprintId:1,fields:{points:'3'},review:transitionReview(scope,1,preview.issue,option)};
  switch(change){
   case 'site':current.site='https://other.atlassian.net';break;
   case 'account':current.accountId='other';break;
   case 'revision':current.revision='2';break;
   case 'sprint':input.sprintId=2;break;
   case 'required':state.transitions[0].fields.points.required=false;break;
   case 'choices':Object.assign(state.transitions[0].fields.points,{allowedValues:['3']});break;
   case 'destination':state.transitions[0].to.id='3';break;
   case 'source':state.issue.statusId='9';break;
   case 'unavailable':state.transitions=[];break;
   case 'missing field':input.fields.points=' ';break;
   case 'duplicate id':state.transitions.push(structuredClone(target));break;
   case 'issue gone':state.issue.key='OTHER-1';break;
  }
  const queue=createOperations({read:async()=>undefined,write:async()=>{}});
  try{
   const result=await applyReviewedTransition(queue,current,input,read,async()=>{});
   assert.equal(result.operation.state,'failed',change);assert.equal(result.operation.code,'preflight',change);
   assert.equal(state.writes,0,change);
  }finally{await queue.close();}
 }
});
test('same-name transitions preserve distinct destinations and an accepted timeout cannot be replayed',async()=>{
 const {state,read}=fixture();
 state.transitions.push({...structuredClone(target),id:'22',to:{...target.to,id:'3',name:'Validated'}});
 const preview=await read(),option=preview.options[1];
 assert.deepEqual(preview.options.map(o=>[o.id,o.statusName]),[['21','Validation ready'],['22','Validated']]);
 const input={key:issue.key,operationId:randomUUID(),sourceStatusId:'1',transitionId:'22',statusId:'3',sprintId:1,fields:{points:'0'},review:transitionReview(scope,1,preview.issue,option)};
 const queue=createOperations({read:async()=>undefined,write:async()=>{}});
 state.timeout=true;
 try{
  for(let i=0;i<2;i++)assert.equal((await applyReviewedTransition(queue,scope,input,read,async()=>{})).operation.state,'unknown');
  await assert.rejects(applyReviewedTransition(queue,scope,{...input,operationId:randomUUID()},read,async()=>{}),/unfinished/);
  assert.equal(state.writes,1);
 }finally{await queue.close();}
});
