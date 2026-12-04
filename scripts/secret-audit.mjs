// Read-only pre-commit audit. Reports paths/categories, never matching values.
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,lstatSync,existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
const temp=mkdtempSync(join(tmpdir(),'jira-secret-audit-'));
const findings=[];
try{
 const gitDir=existsSync(join(root,'.git'))?join(root,'.git'):join(temp,'.git');
 if(!existsSync(join(root,'.git')))execFileSync('git',['init','--quiet',temp]);
 const git=args=>execFileSync('git',[`--git-dir=${gitDir}`,`--work-tree=${root}`,...args],{encoding:'utf8'});
 const files=[...new Set(git(['ls-files','--cached','--others','--exclude-standard','-z']).split('\0').filter(Boolean))];
 let secrets=[];
 const env=join(root,'.local/jira.env');
 if(existsSync(env)){
  const text=readFileSync(env,'utf8');
  const token=text.match(/^JIRA_API_TOKEN\s*=\s*(.+)$/m)?.[1]?.trim().replace(/^['"]|['"]$/g,'');
  const email=text.match(/^JIRA_EMAIL\s*=\s*(.+)$/m)?.[1]?.trim().replace(/^['"]|['"]$/g,'');
  if(token&&token.length>12)secrets=[token,...(email?[Buffer.from(`${email}:${token}`).toString('base64')]:[])];
 }
 const patterns=[['private key',/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],['Atlassian token',/ATATT3x[A-Za-z0-9_=-]{20,}/],['GitHub token',/gh[pousr]_[A-Za-z0-9]{30,}/],['AWS access key',/AKIA[0-9A-Z]{16}/],['literal credential',/(?:api[_-]?token|client[_-]?secret|password|authorization)\s*[:=]\s*['"][A-Za-z0-9_+\/=.-]{32,}['"]/i]];
 for(const file of files){
  const path=join(root,file);if(!existsSync(path))continue;
  if(lstatSync(path).isSymbolicLink()){findings.push([file,'symlink requires review']);continue;}
  const data=readFileSync(path);const text=data.toString('utf8');
  // Exact digests of visually reviewed public media; replacements require review again.
  const reviewedMedia={"assets/move-pending.png": "0d08b8c2c2e5950ae75444b4f0e2208cac54edb7fb2c1f26fa33bf893ba45a27", "assets/mapping-labels.png": "a6ba59d18b2054b6b5c36250c4582a4357ca9d249b0a3683ced68a2130c22161", "assets/project-chooser.png": "573c5377b7cb31eb55bbfb0a552da26fee2dc1129897779c81fbe69963498b68", "assets/mappings.png": "93536f8298942a7f16f149fb09fcd3196a744644b3f325df662130b8224bac31", "assets/icon.png": "2c809a274cf8d89f5587f97f60b3e4f0315bd52ccadae777c9856d066e50e677", "assets/dashboard.png": "20dd25f8d301629e28ffd1a5343c5647d69177b62ca620d95b063d48a15bfa7e", "assets/details.png": "3318b609bff6f5484d104c268878178c4794d9c09446a5bf7d7cb5cbd9c25539", "assets/settings.png": "d851e07a39f2fd7cbbcebd6fbcf3a68c0bdd88405fae3ea9a375c7e81508f3f3", "assets/mobile.png": "e1e2b579a53ba09a3214f9e5bf97614c8d0efa0d83e583097d05834397e2c504", "assets/appearance.png": "4c96fcc5e651d1ac117ca1a23d2bb7585a8b2a30bd155250778c33f4fe4e5495", "assets/filters.png": "6c3b57fd8a484c36f2e76cd96a5ce734d1768251974e89ad3cda08acf412c7be", "assets/boards.png": "5c2f11a732dc35687f55a146ed12aecb51e114d42a332bde286060285268774d", "assets/empty-selection.png": "8923bef1058a340c0e1172d91803c8d392ad7bb7486a294c3a721514855c9084", "assets/transitions.png": "94d6cb68cff8c7521e3290d90f081153fddd11659120bb0893fe3fde4a25ec87", "assets/agent-states.png": "3d7ceb3410dcdefb3e01f43fcd3c8f77e0f860cf23591021ce5ceccda45357aa"};
  if(reviewedMedia[file]===createHash('sha256').update(data).digest('hex'))continue;
  if(/(?:^|\/)\.local\/|(?:^|\/)jira\.env$|\.(?:png|jpe?g|webp|zip|pdf|tgz)$/i.test(file))findings.push([file,'private artifact or binary requires review']);
  if(secrets.some(secret=>text.includes(secret)))findings.push([file,'matches local Jira credential']);
  for(const [label,pattern] of patterns)if(pattern.test(text))findings.push([file,label]);
 }
 console.log(`Scanned ${files.length} Git candidate files (tracked files included even if ignored).`);
 for(const [path,kind] of findings)console.log(`${path}: ${kind}`);
 console.log(findings.length?`${findings.length} finding(s) require review.`:'No credential-pattern or private-artifact findings.');
 console.log('Point-in-time heuristic scan; not a guarantee. Review staged changes before committing.');
 process.exitCode=findings.length?1:0;
}finally{rmSync(temp,{recursive:true,force:true});}
