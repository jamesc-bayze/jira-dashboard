import {useEffect,useId,useRef,useState} from 'react';
import {Platform,Pressable,Text,TextInput,View} from 'react-native';
import {useRpc} from '@getpaseo/plugin/client';
import {Icon} from '@getpaseo/plugin/client/ui';
import type {Board,Issue} from '../shared/contracts';
import {previewTransitions} from '../shared/moves';
import {normalizeValue,readEditFields,queueBatchFields,type FieldChange} from '../shared/field-edits';
import {Action,type SettingsTheme} from './settings-ui';
import {ResponsiveSelect} from './responsive-select';
import {fieldStyle} from './design';
import {radii} from './radii';

import {operationId,useOperations} from './operations';
import {operationLabel,unresolvedOperation} from '../shared/operations';
import {DueDateInput} from './due-date-input';

export const batchLimit=20;
export function SelectableIssue({issue,checked,disabled,toggle,theme}:{issue:Issue;checked:boolean;disabled:boolean;toggle:(extend:boolean)=>void;theme:SettingsTheme}){
 const c=theme.colors;
 return <Pressable testID="batch-issue-checkbox" accessibilityRole="checkbox" aria-checked={checked} accessibilityLabel={issue.key+' '+issue.summary} accessibilityState={{checked,disabled}} disabled={disabled} onPress={event=>{
   const input=event.nativeEvent??event;
   toggle('shiftKey' in input&&input.shiftKey===true);
  }}
  style={{...(Platform.OS==='web'?{userSelect:'none'}:{}),flexDirection:'row',alignItems:'center',gap:10,padding:12,minHeight:44,borderRadius:radii.control,borderWidth:1,borderColor:checked?c.accent:c.border,backgroundColor:c.surface0,opacity:disabled?.6:1}}>
  <Icon name={checked?'SquareCheck':'Square'} size={18} color={checked?c.accent:c.foregroundMuted}/>
  <View style={{flex:1,gap:3}}><Text selectable={false} style={{color:c.foregroundMuted,fontSize:11}}>{issue.key}</Text><Text selectable={false} style={{color:c.foreground,fontSize:13}}>{issue.summary}</Text></View>
 </Pressable>;
}

type Row={key:string;state:'Ready'|'Needs input'|'Unavailable';detail:string;review?:string;change?:FieldChange};
type Props={theme:SettingsTheme;keys:string[];visible:Issue[];board:Board;revision:string;refreshing:boolean};
export function BatchReview({theme,keys,visible,board,revision,refreshing}:Props){
 const c=theme.colors;
 const fields=useRpc(readEditFields),moves=useRpc(previewTransitions);
 const [action,setAction]=useState('label'),[label,setLabel]=useState(''),[column,setColumn]=useState('');
 const submit=useRpc(queueBatchFields),operations=useOperations();
 const [edit,setEdit]=useState('add'),[date,setDate]=useState('');
 const [outcomes,setOutcomes]=useState<Record<string,{id?:string;error?:string}>>({});
 const [priority,setPriority]=useState('');
 const [priorityNames,setPriorityNames]=useState<string[]>([]);
 const active=useRef(true);
 useEffect(()=>{active.current=true;return ()=>{active.current=false;};},[]);
 const tabId=useId();
 const [confirmed,setConfirmed]=useState(false);
 const [rows,setRows]=useState<Row[]>(),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const lock=useRef(false);
 const ready=rows?.filter(row=>row.state==='Ready').length??0;
 function invalidate(){setOutcomes({});setRows(undefined);setMessage('');setConfirmed(false);}
 async function chooseEdit(value:string){
  setEdit(value);invalidate();
  if(value!=='priority')return;
  setBusy(true);setPriority('');setPriorityNames([]);
  try{
   const names=new Set<string>();
   const selected=keys.filter(key=>visible.some(issue=>issue.key===key));
   for(let i=0;i<selected.length&&active.current;i+=2){
    const results=await Promise.allSettled(selected.slice(i,i+2).map(key=>fields({key,revision})));
    for(const result of results)if(result.status==='fulfilled'){
     const choices=result.value.fields.find(field=>field.id==='priority')?.choices??[];
     for(const choice of choices)names.add(choice.label);
    }
   }
   setPriorityNames([...names].sort());
   if(!names.size)setMessage('No editable priorities found for the visible selection.');
  }finally{setBusy(false);}
 }
 async function inspect(key:string):Promise<Row>{
  const issue=visible.find(i=>i.key===key);
  if(!issue)return {key,state:'Unavailable',detail:board.issues.some(i=>i.key===key)?'Hidden by current filters.':'No longer on this board.'};
  try{
   if(action==='label'){
    if(operations.feed.receipts.some(r=>r.issueKey===key&&r.kind==='fields'&&unresolvedOperation(r)))return {key,state:'Unavailable',detail:'Resolve the unfinished field edit in Jira operations.'};
    const id=edit==='date'?'duedate':edit==='priority'?'priority':'labels';
    const result=await fields({key,revision}),field=result.fields.find(f=>f.id===id);
    if(!field)return {key,state:'Unavailable',detail:(id==='labels'?'Labels are':id==='priority'?'Priority is':'Due date is')+' not editable for this issue.'};
    if(id==='priority'){
     const matches=field.choices.filter(choice=>choice.label===priority);
     if(matches.length!==1)return {key,state:'Unavailable',detail:'Priority is unavailable or ambiguous for this issue.'};
     if(matches[0].value===field.value)return {key,state:'Unavailable',detail:'Already at the requested priority.'};
     return {key,state:'Ready',detail:(field.display||'No priority')+' → '+priority,change:{id,review:field.review,value:matches[0].value}};
    }
    const before=normalizeValue(id,field.value);
    const after=edit==='date'?date:edit==='remove'?before.split(' ').filter(item=>item!==label.trim()).join(' '):normalizeValue(id,before+' '+label.trim());
    if(before===after)return {key,state:'Unavailable',detail:'Already at the requested value.'};
    if(!after&&field.required)return {key,state:'Unavailable',detail:'This field is required.'};
    return {key,state:'Ready',detail:(before||(id==='labels'?'No labels':'No due date'))+' → '+(after||'No labels'),change:{id,review:field.review,value:after}};

   }
   const result=await moves({key,connectionRevision:revision,sprintId:board.selectedSprintId!});
   if(result.sourceStatusId!==issue.statusId)return {key,state:'Unavailable',detail:'Status changed in Jira. Refresh the board.'};
   const options=result.options.filter(option=>option.column===column);
   if(!options.length)return {key,state:'Unavailable',detail:'No available transition from '+issue.status+' to '+column+'.'};
   if(options.length>1)return {key,state:'Needs input',detail:'Choose a transition for this issue: '+options.map(o=>o.name).join(', ')+'.'};
   const option=options[0],change=issue.status+' → '+option.statusName;
   if(option.required.length)return {key,state:'Needs input',detail:change+' · Required: '+option.required.join(', ')};
   return {key,state:'Ready',detail:change+' · '+option.name,review:option.review};
  }catch(error){return {key,state:'Unavailable',detail:error instanceof Error?error.message:'Could not read this issue from Jira.'};}
 }
 async function review(confirm:boolean){
  if(lock.current||!board.selectedSprintId)return;
  lock.current=true;setBusy(true);setMessage('');setConfirmed(false);
  try{
   setOutcomes({});
   const next:Row[]=[];
   for(let i=0;i<keys.length;i+=2)next.push(...await Promise.all(keys.slice(i,i+2).map(inspect)));
   if(!active.current)return;
   const unchanged=JSON.stringify(next)===JSON.stringify(rows);
   setConfirmed(confirm&&unchanged);
   if(confirm&&unchanged&&action==='label'){
    const selected=next.flatMap(row=>row.change?[{key:row.key,change:row.change,operationId:operationId()}]:[]);
    const results=await submit({revision,batchId:operationId(),boardId:board.boardId,sprintId:board.selectedSprintId!,rows:selected});
    for(const result of results)if(result.operation)operations.record(result.operation);
    setOutcomes(Object.fromEntries(results.map(result=>[result.key,{id:result.operation?.id,error:result.error}])));
    operations.refresh();
    setMessage('Track each issue in Jira operations.');
   }else if(confirm)setMessage(unchanged?'Review confirmed for '+ready+' '+(ready===1?'issue':'issues')+'. Jira was not changed.':'The preview changed. Review the updated issues before confirming.');
   setRows(next);
  }catch(error){
   operations.refresh();
   setConfirmed(true);
   setMessage('Check Jira operations before previewing again. '+(error instanceof Error?error.message:'The host did not acknowledge the request.'));
  }finally{lock.current=false;setBusy(false);}
 }
 function rowStatus(row:Row){
  const outcome=outcomes[row.key];
  if(outcome?.error)return 'Unavailable';
  const receipt=operations.feed.receipts.find(r=>r.id===outcome?.id);
  return receipt?operationLabel(receipt):row.state;
 }
 const validDate=/^\d{4}-\d{2}-\d{2}$/.test(date)&&new Date(date+'T00:00:00Z').toJSON()?.slice(0,10)===date;
 const validEdit=edit==='priority'?!!priority:edit==='date'?validDate:/^\S+$/.test(label.trim())&&label.trim().length<=255;
 return <View style={{gap:8}}>
     <View accessibilityRole="tablist" accessibilityLabel="Bulk operation" style={{flexDirection:'row',borderBottomWidth:1,borderColor:c.border}}
      {...(Platform.OS==='web'?{onKeyDown:(event:React.KeyboardEvent<{querySelectorAll(selector:string):ArrayLike<{focus():void;click():void}>}>)=>{
       if(busy||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
       event.preventDefault();
       const tabs=event.currentTarget.querySelectorAll('[role="tab"]');
       const index=event.key==='Home'?0:event.key==='End'?tabs.length-1:action==='label'?1:0;
       tabs[index]?.focus();tabs[index]?.click();
      }}:{})}>
      {[{value:'label',label:'Edit fields'},{value:'move',label:'Move to column'}].map(option=><Pressable key={option.value}
       nativeID={tabId+option.value} accessibilityRole="tab" accessibilityLabel={option.label} aria-controls={tabId+'panel'}
       tabIndex={action===option.value?0:-1} aria-selected={action===option.value} accessibilityState={{selected:action===option.value,disabled:busy}} disabled={busy}
       onPress={()=>{if(action!==option.value){setAction(option.value);invalidate();}}}
       style={{paddingHorizontal:10,minHeight:40,justifyContent:'center',borderBottomWidth:2,borderBottomColor:action===option.value?c.accent:'transparent'}}>
       <Text style={{color:action===option.value?c.foreground:c.foregroundMuted,fontSize:13}}>{option.label}</Text></Pressable>)}
     </View>
     <View nativeID={tabId+'panel'} role="tabpanel" aria-labelledby={tabId+action} style={{gap:8}}>
     {action==='label'?<>
      <ResponsiveSelect compact theme={theme} label="Field change" value={edit} selectedLabel={{add:'Add label',remove:'Remove label',date:'Set due date',priority:'Change priority'}[edit]??''}
       options={[{value:'add',label:'Add label'},{value:'remove',label:'Remove label'},{value:'date',label:'Set due date'},{value:'priority',label:'Change priority'}]} disabled={busy} onValueChange={value=>void chooseEdit(value)}/>
      {edit==='priority'?<ResponsiveSelect compact theme={theme} label="Priority" value={priority} selectedLabel={priority||'Choose priority'} disabled={busy||!priorityNames.length} options={priorityNames.map(name=>({label:name,value:name}))} onValueChange={value=>{setPriority(value);invalidate();}}/>:edit==='date'?<DueDateInput theme={theme} value={date} disabled={busy} onChange={value=>{setDate(value);invalidate();}}/>:<TextInput accessibilityLabel={edit==='add'?'Label to add':'Label to remove'} placeholder={edit==='add'?'Label to add':'Label to remove'} placeholderTextColor={c.foregroundMuted} editable={!busy} value={label} onChangeText={value=>{setLabel(value);invalidate();}} style={fieldStyle(theme)}/>}</>:
      <ResponsiveSelect compact theme={theme} label="Destination column" value={column} selectedLabel={column||'Choose a column'} disabled={busy} options={board.columns.map(col=>({label:col.name,value:col.name}))} onValueChange={value=>{setColumn(value);invalidate();}}/>}
     {rows?<Text accessibilityLiveRegion="polite" style={{paddingTop:8,fontSize:12,color:c.foregroundMuted}}>{ready} ready · {rows.length-ready} excluded</Text>:null}
     {rows?.map(row=><View key={row.key} style={{paddingVertical:8,gap:4,borderTopWidth:1,borderColor:c.border}}>
      <View style={{flexDirection:'row',justifyContent:'space-between',gap:8}}><Text style={{fontSize:13,color:c.foreground}}>{row.key}</Text><Text style={{fontSize:12,color:row.state==='Ready'?c.statusSuccess:c.foregroundMuted}}>{rowStatus(row)}</Text></View>
      <Text style={{fontSize:13,color:c.foregroundMuted}}>{outcomes[row.key]?.error??row.detail}</Text></View>)}
     {message?<Text accessibilityLiveRegion="polite" style={{color:c.foreground}}>{message}</Text>:null}
    <View style={{flexDirection:'row',flexWrap:'wrap',justifyContent:'flex-end',gap:6}}>
     <Action theme={theme} label={busy?'Checking issues…':'Preview changes'} disabled={busy||refreshing||!keys.length||(action==='label'?!validEdit:!column)} primary={!rows} onPress={()=>void review(false)}/>
     {rows?<Action theme={theme} primary label={action==='label'?'Apply to '+ready+(ready===1?' issue':' issues'):'Confirm review ('+ready+')'} disabled={!ready||busy||refreshing||confirmed} onPress={()=>void review(true)}/>:null}
    </View>
     </View>
  </View>;
}
