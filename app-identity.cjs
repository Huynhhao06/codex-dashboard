'use strict';
const {join}=require('node:path');

const STORAGE_NAME='Codex Dashboard';
const BUNDLE_ID='site.huynhhao.codex.dashboard';
function preserveAppIdentity(app){
 app.setName(STORAGE_NAME);
 app.setPath('userData',join(app.getPath('appData'),STORAGE_NAME));
}
module.exports={preserveAppIdentity,STORAGE_NAME,BUNDLE_ID};
