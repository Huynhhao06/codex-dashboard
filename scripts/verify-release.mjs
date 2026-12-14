// Run with Node 22 after both desktop builds. Only temp paths receive test metadata and keys.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {execFileSync} from 'node:child_process';
import {createServer} from 'node:http';
import {createHash,generateKeyPairSync} from 'node:crypto';
import {mkdir,mkdtemp,copyFile,rm,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {existsSync} from 'node:fs';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {updateClient} from '../updates.cjs';
const serverRoot=[new URL('../../Web_Server/',import.meta.url),new URL('../../../proxy-token-server-private/',import.meta.url)].map(u=>fileURLToPath(u)).find(p=>existsSync(p));
const {publishRelease}=await import(pathToFileURL(join(serverRoot,'Quản_trị/publish-desktop-release.mjs')).href);
const {serveDesktopDownload}=await import(pathToFileURL(join(serverRoot,'Mã_Nguồn/may-chu/desktop-downloads.mjs')).href);
const {serveDesktopUpdates}=await import(pathToFileURL(join(serverRoot,'Mã_Nguồn/may-chu/desktop-updates.mjs')).href);

const app=dirname(dirname(fileURLToPath(import.meta.url)));
const pkg=JSON.parse(await readFile(join(app,'package.json')));
const {siteOrigin:origin}=JSON.parse(await readFile(join(app,'release-config.json')));
const tmp=await mkdtemp(join(tmpdir(),'Huynh Hảo phát hành thử '));
const fixture=join(tmp,'signer'),source=join(fixture,'dist'),root=join(tmp,'server');
const key=join(tmp,'temp.pem'),pub=join(tmp,'keys.json');
const {publicKey,privateKey}=generateKeyPairSync('ed25519');
const keys={test:publicKey.export({format:'pem',type:'spki'})};
const feed={keys,artifactOrigin:origin};
const env={DESKTOP_RELEASES_ROOT:root,DESKTOP_UPDATE_KEYS_PATH:pub};
const server=createServer(async(req,res)=>{
 const path=new URL(req.url,'http://localhost').pathname;
 if(await serveDesktopUpdates(req,res,path,env)||await serveDesktopDownload(req,res,path,env))return;
 res.writeHead(404).end();
});
try{
 await mkdir(join(fixture,'scripts'),{recursive:true});await mkdir(source);
 await writeFile(key,privateKey.export({format:'pem',type:'pkcs8'}),{mode:0o600});
 await writeFile(pub,JSON.stringify(keys));
 await writeFile(join(fixture,'release-config.json'),JSON.stringify({updateFeed:feed}));
 for(const name of ['scripts/sign-update.cjs','updates.cjs','package.json'])await copyFile(join(app,name),join(fixture,name));
 const names=['Codex-Dashboard-mac-arm64.zip','Codex-Dashboard-windows-x64.zip','Codex-Dashboard-windows-x64.exe'];
 for(const name of names)await copyFile(join(app,'dist',name),join(source,name));
 execFileSync(process.execPath,[join(fixture,'scripts/sign-update.cjs')],{cwd:fixture,windowsHide:true,timeout:120000,
  env:{...process.env,CODEX_RELEASE_PRIVATE_KEY:key,CODEX_RELEASE_CHANNEL:'stable',CODEX_RELEASE_NOTES:'Local release verification'}});
 await rm(key);
 const live=await publishRelease({root,source,keys});
 assert.equal(live.version,pkg.version);assert.equal(live.paused,false);
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 const base='http://127.0.0.1:'+server.address().port;
 const fetcher=(url,opts)=>{
  const parsed=new URL(url);
  assert.equal(parsed.origin,origin);
  assert.equal(opts.redirect,'error');
  return fetch(base+parsed.pathname+parsed.search,opts);
 };
 const receipt=await (await fetch(base+'/tai/release.json')).json();
 assert.equal(receipt.files.length,3);
 assert.equal(receipt.version,pkg.version);
 assert.equal(receipt.keyId,'test');
 const response=await fetch(base+'/tai/windows');
 assert.equal(response.status,200);
 const digest=createHash('sha256');
 for await(const chunk of response.body)digest.update(chunk);
 assert.equal(digest.digest('hex'),receipt.files.find(f=>f.name===names[2]).sha256);
 console.log('PASS trial publication with temporary Ed25519 key, stable metadata and full Windows EXE download');
 for(const [platform,arch] of [['darwin','arm64'],['win32','x64']]){
  const directory=join(tmp,'client-'+platform),target={version:'0.4.0',platform,arch,channel:'stable'};
  let prepared=false;
  const client=updateClient({origin,feed,fetcher,directory,target,
    prepareInstaller:async(file,m)=>{assert.equal(m.version,pkg.version);assert(file.endsWith('.zip'));prepared=true;},
    openInstaller:()=>{throw Error('No installation in a release trial');}});
  await client.check();
  assert.equal(prepared,true,client.lastError||client.status);
  assert.equal(client.ready,true);
  const persisted=JSON.parse(await readFile(join(directory,'pending.json')));
  assert.equal(persisted.result.manifest.version,pkg.version);
  assert.equal(persisted.result.manifest.platform,platform);
  const saved=updateClient({origin,feed,target,directory,fetcher:()=>{throw Error('unexpected network access while resuming');}});
  await saved.check();assert.equal(saved.ready,true);
  console.log('PASS',platform,arch,client.version,'signed manifest, ZIP digest, persisted pending state and offline resume');
 }
}finally{
 if(server.listening)await new Promise(done=>server.close(done));
 await rm(tmp,{force:true,recursive:true,maxRetries:3});
}

