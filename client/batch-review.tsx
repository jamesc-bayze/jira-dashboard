import {useId,useRef,useState} from 'react';
import {Platform,Pressable,Text,TextInput,View} from 'react-native';
import {useRpc} from '@getpaseo/plugin/client';
import {Icon} from '@getpaseo/plugin/client/ui';
import type {Board,Issue} from '../shared/contracts';
import {previewTransitions} from '../shared/moves';
import {normalizeValue,readEditFields} from '../shared/field-edits';
import {Action,type SettingsTheme} from './settings-ui';
import {ResponsiveSelect} from './responsive-select';
import {fieldStyle} from './design';
import {radii} from './radii';

export const batchLimit=20;
export function SelectableIssue({issue,checked,disabled,toggle,theme}:{issue:Issue;checked:boolean;disabled:boolean;toggle:()=>void;theme:SettingsTheme}){
 const c=theme.colors;
 return <Pressable testID="batch-issue-checkbox" accessibilityRole="checkbox" aria-checked={checked} accessibilityLabel={issue.key+' '+issue.summary} accessibilityState={{checked,disabled}} disabled={disabled} onPress={toggle}
  style={{flexDirection:'row',alignItems:'center',gap:10,padding:12,minHeight:44,borderRadius:radii.control,borderWidth:1,borderColor:checked?c.accent:c.border,backgroundColor:c.surface0,opacity:disabled?.6:1}}>
  <Icon name={checked?'SquareCheck':'Square'} size={18} color={checked?c.accent:c.foregroundMuted}/>
  <View style={{flex:1,gap:3}}><Text style={{color:c.foregroundMuted,fontSize:11}}>{issue.key}</Text><Text style={{color:c.foreground,fontSize:13}}>{issue.summary}</Text></View>
 </Pressable>;
}

type Row={key:string;state:'Ready'|'Needs input'|'Unavailable';detail:string;review?:string};
type Props={theme:SettingsTheme;keys:string[];visible:Issue[];board:Board;revision:string;refreshing:boolean};
export function BatchReview({theme,keys,visible,board,revision,refreshing}:Props){
 const c=theme.colors;
 const fields=useRpc(readEditFields),moves=useRpc(previewTransitions);
 const [action,setAction]=useState('label'),[label,setLabel]=useState(''),[column,setColumn]=useState('');
 const tabId=useId();
 const [confirmed,setConfirmed]=useState(false);
 const [rows,setRows]=useState<Row[]>(),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const lock=useRef(false);
 const ready=rows?.filter(row=>row.state==='Ready').length??0;
 function invalidate(){setRows(undefined);setMessage('');setConfirmed(false);}
 async function inspect(key:string):Promise<Row>{
  const issue=visible.find(i=>i.key===key);
  if(!issue)return {key,state:'Unavailable',detail:board.issues.some(i=>i.key===key)?'Hidden by current filters.':'No longer on this board.'};
  try{
   if(action==='label'){
    const result=await fields({key,revision}),field=result.fields.find(f=>f.id==='labels');
    if(!field)return {key,state:'Unavailable',detail:'Labels are not editable for this issue.'};
    const before=normalizeValue('labels',field.value),after=normalizeValue('labels',before+' '+label.trim());
    if(before===after)return {key,state:'Unavailable',detail:'Already labeled '+label.trim()+'.'};
    return {key,state:'Ready',detail:(before||'No labels')+' → '+after,review:field.review};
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
  if(lock.current)return;
  lock.current=true;setBusy(true);setMessage('');setConfirmed(false);
  try{
   const next:Row[]=[];
   for(let i=0;i<keys.length;i+=3)next.push(...await Promise.all(keys.slice(i,i+3).map(inspect)));
   const unchanged=JSON.stringify(next)===JSON.stringify(rows);
   setConfirmed(confirm&&unchanged);
   if(confirm)setMessage(unchanged?'Review confirmed for '+ready+' '+(ready===1?'issue':'issues')+'. Jira was not changed.':'The preview changed. Review the updated issues before confirming.');
   setRows(next);
  }finally{lock.current=false;setBusy(false);}
 }
 return <View style={{gap:8}}>
     <View accessibilityRole="tablist" accessibilityLabel="Bulk operation" style={{flexDirection:'row',borderBottomWidth:1,borderColor:c.border}}
      {...(Platform.OS==='web'?{onKeyDown:(event:React.KeyboardEvent<{querySelectorAll(selector:string):ArrayLike<{focus():void;click():void}>}>)=>{
       if(busy||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
       event.preventDefault();
       const tabs=event.currentTarget.querySelectorAll('[role="tab"]');
       const index=event.key==='Home'?0:event.key==='End'?tabs.length-1:action==='label'?1:0;
       tabs[index]?.focus();tabs[index]?.click();
      }}:{})}>
      {[{value:'label',label:'Add label'},{value:'move',label:'Move to column'}].map(option=><Pressable key={option.value}
       nativeID={tabId+option.value} accessibilityRole="tab" accessibilityLabel={option.label} aria-controls={tabId+'panel'}
       tabIndex={action===option.value?0:-1} aria-selected={action===option.value} accessibilityState={{selected:action===option.value,disabled:busy}} disabled={busy}
       onPress={()=>{if(action!==option.value){setAction(option.value);invalidate();}}}
       style={{paddingHorizontal:10,minHeight:40,justifyContent:'center',borderBottomWidth:2,borderBottomColor:action===option.value?c.accent:'transparent'}}>
       <Text style={{color:action===option.value?c.foreground:c.foregroundMuted,fontSize:13}}>{option.label}</Text></Pressable>)}
     </View>
     <View nativeID={tabId+'panel'} role="tabpanel" aria-labelledby={tabId+action} style={{gap:8}}>
     {action==='label'?<TextInput accessibilityLabel="Label to add" placeholder="Label to add" placeholderTextColor={c.foregroundMuted} editable={!busy} value={label} onChangeText={value=>{setLabel(value);invalidate();}} style={fieldStyle(theme)}/>:
      <ResponsiveSelect compact theme={theme} label="Destination column" value={column} selectedLabel={column||'Choose a column'} disabled={busy} options={board.columns.map(col=>({label:col.name,value:col.name}))} onValueChange={value=>{setColumn(value);invalidate();}}/>}
     {rows?<Text accessibilityLiveRegion="polite" style={{paddingTop:8,fontSize:12,color:c.foregroundMuted}}>{ready} ready · {rows.length-ready} excluded</Text>:null}
     {rows?.map(row=><View key={row.key} style={{paddingVertical:8,gap:4,borderTopWidth:1,borderColor:c.border}}>
      <View style={{flexDirection:'row',justifyContent:'space-between',gap:8}}><Text style={{fontSize:13,color:c.foreground}}>{row.key}</Text><Text style={{fontSize:12,color:row.state==='Ready'?c.statusSuccess:c.foregroundMuted}}>{row.state}</Text></View>
      <Text style={{fontSize:13,color:c.foregroundMuted}}>{row.detail}</Text></View>)}
     {message?<Text accessibilityLiveRegion="polite" style={{color:c.foreground}}>{message}</Text>:null}
    <View style={{flexDirection:'row',flexWrap:'wrap',justifyContent:'flex-end',gap:6}}>
     <Action theme={theme} label={busy?'Checking issues…':'Preview changes'} disabled={busy||refreshing||!keys.length||(action==='label'?!/^\S+$/.test(label.trim())||label.trim().length>255:!column)} primary={!rows} onPress={()=>void review(false)}/>
     {rows?<Action theme={theme} primary label={'Confirm review ('+ready+')'} disabled={!ready||busy||refreshing||confirmed} onPress={()=>void review(true)}/>:null}
    </View>
     </View>
  </View>;
}
