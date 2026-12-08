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
const releases=[];
for(const [platform,arch,name,label] of [['darwin','arm64','Codex-Dashboard-mac-arm64.zip','mac'],['win32','x64','Codex-Dashboard-windows-x64.zip','windows']]){
 const bytes=fs.readFileSync(path.join(dist,name));
 const manifest={artifactUrl:config.updateFeed.artifactOrigin+'/tai/releases/'+version+'/'+label+'.zip',arch,channel:'stable',keyId,minimumClientVersion:'0.2.6',notes:process.env.CODEX_RELEASE_NOTES||productName+' '+version,platform,publishedAt:new Date().toISOString(),sha256:crypto.createHash('sha256').update(bytes).digest('hex'),sizeBytes:bytes.length,version};
 const signature=crypto.sign(null,Buffer.from('v2:release-manifest:'+JSON.stringify(manifest)),privateKey).toString('base64url');releases.push({manifest,signature});
}
fs.writeFileSync(path.join(dist,'updates.json'),JSON.stringify({enabled:true,releases},null,2)+'\n');console.log('Signed',version,'for',releases.length,'platforms.');
