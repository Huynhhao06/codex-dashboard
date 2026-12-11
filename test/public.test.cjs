const test=require('node:test');
const assert=require('node:assert/strict');
const {generateKeyPairSync,sign}=require('node:crypto');
const {verifyManifest}=require('../updates.cjs');

test('only a newer signed installer for this platform and pinned host is accepted',()=>{
 const {privateKey,publicKey}=generateKeyPairSync('ed25519');
 const feed={keys:{release:publicKey},artifactOrigin:'https://download.example'};
 const target={version:'1.0.0',platform:'darwin',arch:'arm64'};
 const m={artifactUrl:'https://download.example/app.pkg',arch:'arm64',channel:'stable',keyId:'release',minimumClientVersion:'1.0.0',notes:'',platform:'darwin',publishedAt:'2026-12-01',sha256:'a'.repeat(64),sizeBytes:100,version:'1.1.0'};
 const result={manifest:m,signature:sign(null,Buffer.from('v2:release-manifest:'+JSON.stringify(m)),privateKey).toString('base64url')};
 assert.equal(verifyManifest(result,feed,target),'.pkg');
 assert.throws(()=>verifyManifest(result,feed,{...target,version:'2.0.0'}));
 assert.throws(()=>verifyManifest(result,feed,{...target,platform:'win32'}));
 assert.throws(()=>verifyManifest({...result,manifest:{...m,artifactUrl:'https://other.example/app.pkg'}},feed,target));
 assert.throws(()=>verifyManifest({...result,manifest:{...m,command:'invalid'}},feed,target));
});
