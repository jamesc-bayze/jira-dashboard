import {createHash} from 'node:crypto';
import type {KeyringEntry} from './mcp-store';

// Windows Credential Manager limits one credential blob to 2,560 bytes, and keyring stores the
// password as UTF-16, so a single entry holds at most 1,280 characters. An OAuth record with an
// Atlassian access token exceeds that. On Windows, store a long value across several entries:
// the base account holds a header, and `<account>#<n>` holds each part.
export const WINDOWS_CHUNK_CHARS=1200;
const HEADER=/^jira-dashboard-chunks:v1:([1-9]\d{0,2}):([a-f0-9]{64})$/;
const digest=(value:string)=>createHash('sha256').update(value,'utf8').digest('hex');

export function chunkedEntry(make:(account:string)=>KeyringEntry,account:string,chunkChars=WINDOWS_CHUNK_CHARS):KeyringEntry{
 const base=make(account);
 const part=(index:number)=>make(`${account}#${index}`);
 const header=():{count:number;hash:string}|undefined=>{
  const value=base.getPassword();const match=value===null?null:HEADER.exec(value);
  return match?{count:Number(match[1]),hash:match[2]!}:undefined;
 };
 const removeParts=(from:number,to:number)=>{for(let i=from;i<to;i++)part(i).deleteCredential();};
 return {
  getPassword(){
   const value=base.getPassword();if(value===null)return null;
   const match=HEADER.exec(value);if(!match)return value;
   let joined='';
   for(let i=0;i<Number(match[1]);i++){const piece=part(i).getPassword();if(piece===null)throw new Error('Incomplete chunked credential.');joined+=piece;}
   if(digest(joined)!==match[2])throw new Error('Inconsistent chunked credential.');
   return joined;
  },
  setPassword(value){
   const previous=header()?.count??0;
   if(value.length<=chunkChars){base.setPassword(value);removeParts(0,previous);return;}
   const pieces:string[]=[];for(let i=0;i<value.length;i+=chunkChars)pieces.push(value.slice(i,i+chunkChars));
   if(pieces.length>999)throw new Error('Credential too large.');
   pieces.forEach((piece,i)=>part(i).setPassword(piece));
   // The header is written last; a failure before it leaves a record that fails its hash check.
   base.setPassword(`jira-dashboard-chunks:v1:${pieces.length}:${digest(value)}`);
   removeParts(pieces.length,previous);
  },
  deleteCredential(){
   const count=header()?.count??0;
   removeParts(0,count);
   return base.deleteCredential();
  },
 };
}
