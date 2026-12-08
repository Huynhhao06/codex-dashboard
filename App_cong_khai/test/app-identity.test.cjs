const {test}=require('node:test');
const assert=require('node:assert/strict');
const {join}=require('node:path');
const {preserveAppIdentity,BUNDLE_ID}=require('../app-identity.cjs');
test('display-name changes retain existing encrypted storage and bundle identity',()=>{
 let internalName='Quản lí token Codex',userData;
 const app={setName:name=>{internalName=name;},getPath:name=>{assert.equal(name,'appData');return '/existing-app-data';},setPath:(name,value)=>{assert.equal(name,'userData');userData=value;}};
 preserveAppIdentity(app);
 assert.equal(internalName,'Codex Dashboard');assert.equal(userData,join('/existing-app-data','Codex Dashboard'));
 assert.equal(BUNDLE_ID,'site.huynhhao.codex.dashboard');
});
