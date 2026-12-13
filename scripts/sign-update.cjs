'use strict';
// Run locally after build. Private signing key must stay outside both repositories and VPS.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..'),dist=path.join(root,'dist');
const {version,productName}=require('../package.json');
const config=require('../release-config.json');
const file=process.env.CODEX_RELEASE_PRIVATE_KEY;if(!file)throw Error('Set CODEX_RELEASE_PRIVATE_KEY to the offline Ed25519 key file.');
const privateKey=crypto.createPrivateKey(fs.readFileSync(file));
const publicKey=crypto.createPublicKey(privateKey).export({format:'pem',type:'spki'});
const keyId=Object.keys(config.updateFeed.keys).find(id=>config.updateFeed.keys[id]===publicKey);if(!keyId)throw Error('Signing key is not trusted by this app.');
const publishedAt=new Date().toISOString();
const releaseChannel=process.env.CODEX_RELEASE_CHANNEL==='beta'?'beta':'stable';
const releases=[];
for(const [platform,arch,name,label] of [['darwin','arm64','Codex-Dashboard-mac-arm64.zip','mac'],['win32','x64','Codex-Dashboard-windows-x64.zip','windows']]){
 const bytes=fs.readFileSync(path.join(dist,name));
 const manifest={artifactUrl:config.updateFeed.artifactOrigin+'/tai/releases/'+version+'/'+label+'.zip',arch,channel:releaseChannel,keyId,minimumClientVersion:'0.2.6',notes:process.env.CODEX_RELEASE_NOTES||productName+' '+version,platform,publishedAt,sha256:crypto.createHash('sha256').update(bytes).digest('hex'),sizeBytes:bytes.length,version};
 const signature=crypto.sign(null,Buffer.from('v2:release-manifest:'+JSON.stringify(manifest)),privateKey).toString('base64url');releases.push({manifest,signature});
}
fs.writeFileSync(path.join(dist,'updates.json'),JSON.stringify({enabled:true,releases},null,2)+'\n');
const files=[];
for(const name of ['Codex-Dashboard-mac-arm64.zip','Codex-Dashboard-windows-x64.zip','Codex-Dashboard-windows-x64.exe']){
 const p=path.join(dist,name);
 if(!fs.existsSync(p))continue;
 const bytes=fs.readFileSync(p);
 files.push({name,bytes:bytes.length,sha256:crypto.createHash('sha256').update(bytes).digest('hex')});
}
const downloadMeta={version,publishedAt,files};
const metaSig=crypto.sign(null,Buffer.from('v2:download-metadata:'+JSON.stringify(downloadMeta)),privateKey).toString('base64url');
fs.writeFileSync(path.join(dist,'release.json'),JSON.stringify({...downloadMeta,channel:releaseChannel,keyId,signature:metaSig},null,2)+'\n');
console.log('Signed',version,'('+releaseChannel+') for',releases.length,'platforms and',files.length,'download artifacts.');
