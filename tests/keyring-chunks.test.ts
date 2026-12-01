import test from 'node:test';
import assert from 'node:assert/strict';
import {chunkedEntry} from '../server/keyring-chunks';
import {keyringHelperEntry} from '../server/mcp-keyring-helper';
import type {KeyringEntry} from '../server/mcp-store';

// In-memory keyring that enforces a per-entry size limit, like Windows Credential Manager.
function memory(limit=1280){
 const values=new Map<string,string>();
 const make=(account:string):KeyringEntry=>({
  getPassword:()=>values.get(account)??null,
  setPassword:value=>{if(value.length>limit)throw new Error('platform limit');values.set(account,value);},
  deleteCredential:()=>values.delete(account),
 });
 return {values,make};
}
const long=(n:number,seed='a')=>Array.from({length:n},(_,i)=>String.fromCharCode(97+((i+seed.charCodeAt(0))%26))).join('');

test('a value that fits is stored in one entry, exactly as before',()=>{
 const {values,make}=memory();const entry=chunkedEntry(make,'acct');
 entry.setPassword('{"version":1}');
 assert.deepEqual([...values.keys()],['acct']);assert.equal(entry.getPassword(),'{"version":1}');
});

test('a value over the platform limit is split, read back intact, and deleted completely',()=>{
 const {values,make}=memory();const entry=chunkedEntry(make,'acct');const value=long(5000);
 entry.setPassword(value);
 assert.equal(values.size,6);assert.equal(entry.getPassword(),value);
 assert.equal(entry.deleteCredential(),true);assert.equal(values.size,0);assert.equal(entry.getPassword(),null);
});

test('rewriting with a shorter value removes the parts it no longer needs',()=>{
 const {values,make}=memory();const entry=chunkedEntry(make,'acct');
 entry.setPassword(long(5000));entry.setPassword(long(2000,'b'));
 assert.equal(values.size,3);assert.equal(entry.getPassword(),long(2000,'b'));
 entry.setPassword('short');assert.deepEqual([...values.keys()],['acct']);assert.equal(entry.getPassword(),'short');
});

test('a missing or altered part fails instead of returning a corrupt record',()=>{
 const {values,make}=memory();const entry=chunkedEntry(make,'acct');
 entry.setPassword(long(3000));
 values.set('acct#1',long(1200,'z'));assert.throws(()=>entry.getPassword(),/Inconsistent/);
 values.delete('acct#1');assert.throws(()=>entry.getPassword(),/Incomplete/);
});

test('a record saved before chunking existed is still read',()=>{
 const {values,make}=memory();values.set('acct','{"version":1,"legacy":true}');
 assert.equal(chunkedEntry(make,'acct').getPassword(),'{"version":1,"legacy":true}');
});

test('round-trips a long value through Windows Credential Manager',{skip:process.platform!=='win32'},()=>{
 const service='paseo-jira-dashboard.chunk-test';const account=`test-${process.pid}`;
 const entry=chunkedEntry(name=>keyringHelperEntry(service,name),account);const value=long(4000);
 try{entry.setPassword(value);assert.equal(entry.getPassword(),value);}
 finally{entry.deleteCredential();}
 assert.equal(entry.getPassword(),null);
});
