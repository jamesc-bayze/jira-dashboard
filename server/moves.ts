import {fieldMetadata,transitionValues} from '../shared/transition-fields';
import type {Connection,Mapping} from '../shared/contracts';
import {startsWorkOnMove} from '../shared/moves';
import {fetchBoard,issueSession} from './jira';
export async function availableMoves(config:Connection,key:string,sprintId:number,mappings:Mapping[]=[],readBoard=fetchBoard,session:(config:Connection,key:string)=>Promise<Pick<Awaited<ReturnType<typeof issueSession>>,'availableTransitions'|'transition'>>=issueSession,hasWorkspace:()=>Promise<boolean>=async()=>false){
 // Board reads and workspace discovery are independent read-only preflights.
 const [board,existingWorkspace]=await Promise.all([readBoard(config,sprintId),hasWorkspace()]);
 const issue=board.issues.find(i=>i.key===key);
 if(!issue)throw new Error('This issue is no longer assigned to you in this sprint. Refresh the board.');
 const jira=await session(config,key);
 const transitions=await jira.availableTransitions();
 // Recheck on both discovery and submission; moving existing work must not launch an agent again.
 const candidates=mappings.filter(m=>m.jiraProjectKey===issue.projectKey);
 const options=transitions.flatMap(t=>{
  const column=board.columns.find(c=>c.statusIds.includes(t.to.id));
  if(!column||column.statusIds.includes(issue.statusId))return [];
  const destinations=existingWorkspace?[]:candidates.filter(m=>startsWorkOnMove(t.to.id,m.startWorkStatusId,column,m.startWorkColumn));
  return [{id:t.id,name:t.name,statusId:t.to.id,column:column.name,
   development:destinations.length>0,existingWorkspace,
   ...(destinations.length?{destinations:destinations.map(m=>({projectId:m.paseoProjectId,name:m.name}))}:{}),
   fields:Object.entries(t.fields??{}).map(([id,f])=>fieldMetadata(id,f)),
   required:Object.entries(t.fields??{}).filter(([,f])=>f.required).map(([key,f])=>f.name??key)}];
 });
 return {jira,options,issue};
}
type MoveInput={transitionId:string;statusId:string;projectId?:string;jiraOnly?:boolean;fields?:Record<string,string>};
export function validateMove(input:MoveInput,options:Awaited<ReturnType<typeof availableMoves>>['options']){
 const target=options.find(o=>o.id===input.transitionId&&o.statusId===input.statusId);
 if(!target)throw new Error('This transition is no longer available. Refresh and choose again.');
 if(input.jiraOnly&&target.development)throw Error('The linked workspace has changed. Refresh and choose the move again.');
 if(target.destinations?.length){
  if(input.projectId&&!target.destinations.some(d=>d.projectId===input.projectId))throw Error('This destination is no longer available for this move. Refresh and choose again.');
  if(target.destinations.length>1&&!input.projectId)throw Error('Choose a Paseo project before moving this issue.');
 }
 const fields=transitionValues(target.fields??[],input.fields??{});
 return {target,fields};
}
export async function performMove(input:MoveInput,options:Awaited<ReturnType<typeof availableMoves>>['options'],transition:(id:string,fields?:Record<string,unknown>)=>Promise<unknown>,start:()=>Promise<{workspaceId:string;warning?:string}>){
 const {target,fields}=validateMove(input,options);
 await transition(target.id,fields);
 if(target.development){
  try{return await start();}
  catch(e){return {warning:'Jira status changed, but work could not start: '+(e instanceof Error?e.message:'Check Paseo and retry Start work.')};}
 }
 return {};
}
