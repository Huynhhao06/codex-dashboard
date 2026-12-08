'use strict';
const {createHash,createPrivateKey,createPublicKey,randomBytes}=require('node:crypto');
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const fs=require('node:fs/promises');
const {existsSync}=require('node:fs');
const path=require('node:path');
const os=require('node:os');

const execFileAsync=promisify(execFile);
const NODE_VERSION='v22.23.5';
const NODE_DIGESTS=Object.freeze({
  'darwin-arm64':'e7131995759b61a0170b646010d2ad35a5d37b4cb0d471f3e8317eac6f742f3d',
  'darwin-x64':'c53383238206b9ae4db23c5d8a63645e2e753bec8ab51a49cc81939aa64e9422',
  'win32-arm64':'c2eaa48231229b966bfef21554df203221862a9fc94ec2a6908aad5eaa6c0ba0',
  'win32-x64':'247e9693d316da9857e44990e5e11709f596f18112251b8026ec6eed80bdf38a',
});
const KEY_PATTERN=/^(?:(?:ck|pk|lk)_[0-9a-f]{64}|[A-Za-z0-9._-]{8,160})$/;
// Local prefilter only. The server verifies the enrolled signer and fresh challenge.
const DEVELOPER_DISPLAY_CODE_DIGEST='c2767f5f65ce158db89ab13e3e22b7a891268bca391c385b66c1667ca12ead61';
const sha256=buf=>createHash('sha256').update(buf).digest('hex');

function deriveDeviceCodeFromUuid(platformName,rawUuid){
  const uuid=typeof rawUuid==='string'?rawUuid.trim().replace(/^\{|\}$/g,'').toLowerCase():'';
  if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(uuid))return null;
  const hardware=sha256(`codex-official:${platformName}:${uuid}`);
  return 'TB-'+sha256(`portal-device-display/v1:${hardware}`).slice(0,24).toUpperCase();
}

function isAllowedOrigin(origin){
  try{
    const u=new URL(origin);
    if(u.protocol==='https:')return true;
    return u.protocol==='http:' && u.hostname==='127.0.0.1' && /^\d+$/.test(u.port);
  }catch{return false;}
}

async function readDeveloperDisplay(origin,port,deviceCode,fetcher){
  try{
    const endpoint=new URL('/api/device/developer-status',origin);
    if(endpoint.protocol!=='https:' || endpoint.origin!==origin)return false;
    const local=await fetcher(`http://127.0.0.1:${port}/local/identity`,{
      headers:{Origin:origin},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000),
    });
    if(!local.ok)return false;
    const proof=await local.json();
    if(proof?.ok!==true || proof.deviceCode!==deviceCode || !/^[a-f0-9]{64}$/.test(proof.hardware))return false;
    const derivedCode='TB-'+sha256('portal-device-display/v1:'+proof.hardware).slice(0,24).toUpperCase();
    if(derivedCode!==deviceCode || !/^04[a-f0-9]{128}$/.test(proof.pub) ||
       !/^[a-f0-9]{64}$/.test(proof.nonce) || !/^[a-f0-9]{128}$/.test(proof.signature))return false;
    const {hardware,pub,nonce,signature}=proof;
    const response=await fetcher(endpoint,{
      method:'POST',headers:{'Content-Type':'application/json',Origin:origin},
      body:JSON.stringify({hardware,pub,nonce,signature}),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000),
    });
    if(!response.ok)return false;
    const result=await response.json();
    return result?.deviceCode===deviceCode && result.developer===true && result.unlimited===true;
  }catch{
    return false;
  }
}

function cleanEnv(homeDir){
  const env={...process.env};
  delete env.NODE_OPTIONS;
  delete env.NODE_TLS_REJECT_UNAUTHORIZED;
  delete env.SSLKEYLOGFILE;
  if(homeDir){
    env.HOME=homeDir;
    if(process.platform==='win32')env.USERPROFILE=homeDir;
  }
  return env;
}

async function assertNotSymlink(target){
  try{
    const st=await fs.lstat(target);
    if(st.isSymbolicLink())throw Error('Đường dẫn cấu hình không được là liên kết tượng trưng.');
    return st;
  }catch(e){
    if(e.code==='ENOENT')return null;
    throw e;
  }
}

async function atomicWrite(target,data,mode=0o600){
  await assertNotSymlink(target);
  const tmp=`${target}.${randomBytes(8).toString('hex')}.tmp`;
  try{
    await fs.writeFile(tmp,data,{flag:'wx',mode});
    await fs.rename(tmp,target);
  }finally{
    await fs.unlink(tmp).catch(()=>{});
  }
}

function isConfigRoutedToLocalProxy(tomlText,port){
  if(typeof tomlText!=='string' || !tomlText)return false;
  const hasProvider=/^[ \t]*model_provider[ \t]*=[ \t]*"bug-codex"/m.test(tomlText);
  const hasBase=new RegExp(`^[ \\t]*openai_base_url[ \\t]*=[ \\t]*"http://127\\.0\\.0\\.1:${port}/backend-api/codex"`,'m').test(tomlText);
  return hasProvider && hasBase;
}

function extractPortalCookie(setCookieHeader){
  if(!setCookieHeader)return null;
  const list=Array.isArray(setCookieHeader)?setCookieHeader:[setCookieHeader];
  for(const item of list){
    if(typeof item!=='string')continue;
    const pair=item.split(';')[0].trim();
    if(pair.startsWith('__Host-portal=') && pair.length>'__Host-portal='.length)return pair;
  }
  return null;
}

function proxyConnector({
  origin,
  stateDir,
  storage,
  homeDir=os.homedir(),
  fetcher=fetch,
  exec=execFileAsync,
  platform=process.platform,
  arch=process.arch,
  port=8787,
  nodeBinOverride=null,
  readMachineUuid=null,
}){
  const proxyRoot=path.join(homeDir,'.bug-codex');
  const codexRoot=path.join(homeDir,'.codex');
  const connectorFile=path.join(proxyRoot,'connector.mjs');
  const signingKeyFile=path.join(proxyRoot,'signing-key-v2');
  const licenseFile=path.join(proxyRoot,'license');
  const webSessionFile=path.join(proxyRoot,'web-session.json');
  const configTomlFile=path.join(codexRoot,'config.toml');
  const vaultFile=path.join(stateDir,'proxy-vault.enc');
  const isWin=platform==='win32';
  const nodeFileName=isWin?`node-${NODE_VERSION}-${arch}.exe`:`node-${NODE_VERSION}-${arch}`;
  const bundledNodeFile=path.join(proxyRoot,nodeFileName);

  let connectPromise=null,settingUp=false,lastError='',retiring=false;
  let accountCache={at:0,data:null};
  let deviceStatusCache={at:0,data:null,syncedLicenseId:null};
  let cachedHardwareDeviceCode=null;
  let vaultChain=Promise.resolve();

  async function readHardwareDeviceCode(){
    if(cachedHardwareDeviceCode)return cachedHardwareDeviceCode;
    try{
      if(typeof readMachineUuid==='function'){
        const code=deriveDeviceCodeFromUuid(platform,await readMachineUuid());
        if(code)cachedHardwareDeviceCode=code;
        return cachedHardwareDeviceCode;
      }
      if(platform==='win32'){
        const sysRoot=process.env.SystemRoot||'C:\\Windows';
        const regExe=path.join(sysRoot,'System32','reg.exe');
        try{
          const {stdout}=await execFileAsync(regExe,['query','HKLM\\SOFTWARE\\Microsoft\\Cryptography','/v','MachineGuid','/reg:64'],{timeout:4000,windowsHide:true});
          const m=(stdout||'').match(/MachineGuid\s+REG_SZ\s+\{?([0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12})\}?/i);
          const code=deriveDeviceCodeFromUuid('win32',m?.[1]);
          if(code)return cachedHardwareDeviceCode=code;
        }catch{}
        const psExe=path.join(sysRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
        const {stdout}=await execFileAsync(psExe,['-NoProfile','-NonInteractive','-Command',"(Get-ItemProperty -LiteralPath 'HKLM:\\SOFTWARE\\Microsoft\\Cryptography' -Name MachineGuid).MachineGuid"],{timeout:6000,windowsHide:true});
        const code=deriveDeviceCodeFromUuid('win32',stdout);
        if(code)cachedHardwareDeviceCode=code;
        return cachedHardwareDeviceCode;
      }
      if(platform==='darwin'){
        const {stdout}=await execFileAsync('/usr/sbin/ioreg',['-rd1','-c','IOPlatformExpertDevice'],{timeout:4000});
        const uuid=(stdout||'').match(/"IOPlatformUUID"\s*=\s*"([^"]+)"/)?.[1];
        const code=deriveDeviceCodeFromUuid('darwin',uuid);
        if(code)cachedHardwareDeviceCode=code;
        return cachedHardwareDeviceCode;
      }
      if(platform==='linux'){
        for(const p of ['/etc/machine-id','/var/lib/dbus/machine-id']){
          try{
            const raw=(await fs.readFile(p,'utf8')).trim().toLowerCase().replace(/-/g,'');
            if(/^[a-f0-9]{32}$/.test(raw)){
              const uuid=`${raw.slice(0,8)}-${raw.slice(8,12)}-${raw.slice(12,16)}-${raw.slice(16,20)}-${raw.slice(20,32)}`;
              const code=deriveDeviceCodeFromUuid('linux',uuid);
              if(code)return cachedHardwareDeviceCode=code;
            }
          }catch{}
        }
      }
    }catch{}
    return null;
  }

  async function loadVault(){
    try{
      if(!await storage.isEncryptionAvailable())return {autoConnect:true};
      const st=await assertNotSymlink(vaultFile);
      if(!st || !st.isFile() || st.size>65536)return {autoConnect:true};
      const parsed=JSON.parse(await storage.decryptString(await fs.readFile(vaultFile)));
      return parsed && typeof parsed==='object'?{autoConnect:true,...parsed}:{autoConnect:true};
    }catch{
      return {autoConnect:true};
    }
  }

  function saveVault(patch){
    const run=async()=>{
      if(retiring)return;
      if(!await storage.isEncryptionAvailable())return;
      const current=await loadVault();
      const next={...current,...patch};
      await fs.mkdir(stateDir,{recursive:true,mode:0o700});
      const enc=await storage.encryptString(JSON.stringify(next));
      await atomicWrite(vaultFile,enc,0o600);
      return next;
    };
    const nextOp=vaultChain.then(run,run);
    vaultChain=nextOp.catch(()=>{});
    return nextOp;
  }

  async function backupDiskStateToVault(extraPatch={}){
    if(retiring)return;
    await assertNotSymlink(proxyRoot);
    const patch={...extraPatch};
    try{
      const st=await assertNotSymlink(signingKeyFile);
      if(st?.isFile() && st.size>0 && st.size<=4096){
        const buf=await fs.readFile(signingKeyFile);
        if(!isWin){
          const priv=createPrivateKey({key:buf,format:'der',type:'pkcs8'});
          if(priv.asymmetricKeyType==='ec')patch.signingKeyBase64=buf.toString('base64');
        }else{
          patch.signingKeyBase64=buf.toString('base64');
        }
      }
    }catch{}
    try{
      const st=await assertNotSymlink(webSessionFile);
      if(st?.isFile() && st.size>0 && st.size<=4096){
        const raw=await fs.readFile(webSessionFile,'utf8');
        const ws=JSON.parse(raw);
        if(ws && typeof ws==='object')patch.webSessionJson=raw;
      }
    }catch{}
    try{
      const st=await assertNotSymlink(licenseFile);
      if(st?.isFile() && st.size>0 && st.size<=256){
        const lk=(await fs.readFile(licenseFile,'utf8')).trim();
        if(KEY_PATTERN.test(lk))patch.licenseKey=lk;
      }
    }catch{}
    return saveVault(patch);
  }

  async function restoreVaultStateToDisk(){
    const vault=await loadVault();
    await assertNotSymlink(proxyRoot);
    await fs.mkdir(proxyRoot,{recursive:true,mode:0o700});
    if(typeof vault.signingKeyBase64==='string' && vault.signingKeyBase64 && !existsSync(signingKeyFile)){
      try{
        const buf=Buffer.from(vault.signingKeyBase64,'base64');
        if(buf.length>0 && buf.length<=4096){
          if(!isWin)createPublicKey(createPrivateKey({key:buf,format:'der',type:'pkcs8'}));
          await atomicWrite(signingKeyFile,buf,0o600);
        }
      }catch{}
    }
    if(typeof vault.licenseKey==='string' && KEY_PATTERN.test(vault.licenseKey) && !existsSync(licenseFile)){
      try{await atomicWrite(licenseFile,vault.licenseKey,0o600);}catch{}
    }
    if(typeof vault.webSessionJson==='string' && vault.webSessionJson && !existsSync(webSessionFile)){
      try{
        JSON.parse(vault.webSessionJson);
        await atomicWrite(webSessionFile,vault.webSessionJson,0o600);
      }catch{}
    }
    return vault;
  }

  async function probeHealth(){
    try{
      const res=await fetcher(`http://127.0.0.1:${port}/health`,{
        method:'GET',
        redirect:'error',
        cache:'no-store',
        signal:AbortSignal.timeout(1200),
      });
      if(!res.ok)return null;
      const data=await res.json();
      if(data?.ok!==true || data?.service!=='bug-codex')return null;
      return {
        ok:true,
        mode:data.mode==='proxy'?'proxy':'passthrough',
        linked:Boolean(data.linked),
        deviceCode:/^TB-[A-F0-9]{24}$/.test(data.deviceCode||'')?data.deviceCode:null,
      };
    }catch{
      return null;
    }
  }

  async function readConfigSynced(){
    try{
      const st=await assertNotSymlink(configTomlFile);
      if(!st?.isFile() || st.size>1048576)return false;
      const txt=await fs.readFile(configTomlFile,'utf8');
      return isConfigRoutedToLocalProxy(txt,port);
    }catch{
      return false;
    }
  }

  async function ensureNodeBinary(){
    if(nodeBinOverride)return nodeBinOverride;
    const st=await assertNotSymlink(bundledNodeFile);
    if(st?.isFile() && st.size>1024*1024)return bundledNodeFile;

    const platformKey=`${platform}-${arch}`;
    const expectedSha=NODE_DIGESTS[platformKey];
    if(!expectedSha)throw Error(`Chưa hỗ trợ tự tải runtime trên nền tảng ${platformKey}.`);

    await fs.mkdir(proxyRoot,{recursive:true,mode:0o700});
    const tmpDir=await fs.mkdtemp(path.join(proxyRoot,'node-dl-'));
    try{
      if(isWin){
        const url=`https://nodejs.org/dist/${NODE_VERSION}/win-${arch}/node.exe`;
        const res=await fetcher(url,{redirect:'follow',signal:AbortSignal.timeout(180000)});
        if(!res.ok)throw Error(`Không tải được Node runtime (HTTP ${res.status}).`);
        const buf=Buffer.from(await res.arrayBuffer());
        if(sha256(buf)!==expectedSha)throw Error('Mã kiểm tra SHA-256 của Node runtime không khớp.');
        await atomicWrite(bundledNodeFile,buf,0o700);
      }else{
        const distName=`node-${NODE_VERSION}-darwin-${arch}`;
        const url=`https://nodejs.org/dist/${NODE_VERSION}/${distName}.tar.gz`;
        const res=await fetcher(url,{redirect:'follow',signal:AbortSignal.timeout(180000)});
        if(!res.ok)throw Error(`Không tải được Node runtime (HTTP ${res.status}).`);
        const tgzBuf=Buffer.from(await res.arrayBuffer());
        if(sha256(tgzBuf)!==expectedSha)throw Error('Mã kiểm tra SHA-256 của Node runtime không khớp.');
        const tgzPath=path.join(tmpDir,'node.tar.gz');
        await fs.writeFile(tgzPath,tgzBuf,{mode:0o600});
        const extractedPath=path.join(tmpDir,'node-bin');
        await exec('/usr/bin/tar',['-xzf',tgzPath,'-C',tmpDir,`${distName}/bin/node`],{timeout:60000});
        await fs.chmod(path.join(tmpDir,distName,'bin','node'),0o700);
        await assertNotSymlink(bundledNodeFile);
        await fs.rename(path.join(tmpDir,distName,'bin','node'),bundledNodeFile);
        void extractedPath;
      }
      return bundledNodeFile;
    }finally{
      await fs.rm(tmpDir,{recursive:true,force:true}).catch(()=>{});
    }
  }

  async function ensureVerifiedConnector(){
    if(!isAllowedOrigin(origin))throw Error('Địa chỉ máy chủ Proxy không hợp lệ.');
    const bootRes=await fetcher(new URL('/api/download/bootstrap',origin),{
      method:'GET',
      redirect:'error',
      cache:'no-store',
      signal:AbortSignal.timeout(12000),
    });
    if(!bootRes.ok)throw Error(`Máy chủ chưa cung cấp gói tự nối Proxy (HTTP ${bootRes.status}).`);
    const meta=await bootRes.json();
    if(!meta?.ok || typeof meta.connectorSha256!=='string' || !/^[0-9a-f]{64}$/.test(meta.connectorSha256)){
      throw Error('Thông tin xác minh connector từ máy chủ không hợp lệ.');
    }

    await assertNotSymlink(proxyRoot);
    await fs.mkdir(proxyRoot,{recursive:true,mode:0o700});
    try{
      const st=await assertNotSymlink(connectorFile);
      if(st?.isFile() && st.size>0 && st.size<4*1024*1024){
        const cur=await fs.readFile(connectorFile);
        if(sha256(cur)===meta.connectorSha256)return connectorFile;
      }
    }catch{}

    const dlPath=typeof meta.connectorPath==='string' && meta.connectorPath.startsWith('/downloads/')
      ? meta.connectorPath
      : '/downloads/connector.mjs';
    const dlRes=await fetcher(new URL(dlPath,origin),{
      method:'GET',
      redirect:'error',
      cache:'no-store',
      signal:AbortSignal.timeout(25000),
    });
    if(!dlRes.ok)throw Error(`Không tải được connector (HTTP ${dlRes.status}).`);
    const codeBuf=Buffer.from(await dlRes.arrayBuffer());
    if(sha256(codeBuf)!==meta.connectorSha256){
      throw Error('Chữ ký SHA-256 của connector không khớp với máy chủ.');
    }
    await atomicWrite(connectorFile,codeBuf,0o600);
    return connectorFile;
  }

  async function fetchServerAccountSummary(portalCookie,force=false){
    if(!portalCookie || !isAllowedOrigin(origin))return null;
    if(!force && accountCache.data && Date.now()-accountCache.at<15000)return accountCache.data;
    try{
      const res=await fetcher(new URL('/api/me',origin),{
        method:'GET',
        redirect:'error',
        cache:'no-store',
        headers:{Cookie:portalCookie},
        signal:AbortSignal.timeout(5000),
      });
      if(res.status===401 || res.status===403){
        accountCache={at:0,data:null};
        return null;
      }
      if(!res.ok)return accountCache.data;
      const data=await res.json();
      if(!data?.account)return null;
      const w=data.deviceWallet||data.account;
      const summary={
        deviceCode:w.deviceCode||data.account.deviceCode||null,
        available:Number.isSafeInteger(w.available)?w.available:null,
        used:Number.isSafeInteger(w.used)&&w.used>=0?w.used:null,
        deviceUsed:Number.isSafeInteger(w.deviceUsed)&&w.deviceUsed>=0?w.deviceUsed:(Number.isSafeInteger(w.used)&&w.used>=0?w.used:null),
        deviceSince:Number.isSafeInteger(w.deviceSince)&&w.deviceSince>0?w.deviceSince:null,
        quota:Number.isSafeInteger(w.quota)&&w.quota>=0?w.quota:null,
        pending:Number.isSafeInteger(data.account.pending)&&data.account.pending>=0?data.account.pending:null,
        unlimited:w.unlimited===true||(w.quota===null&&Object.hasOwn(w,'quota')),
        state:w.state||data.account.state||'active',
        role:w.role||data.account.role||'licensed',
        days:data.account.days??null,
        remainingSeconds:data.account.remainingSeconds??null,
        deviceVerified:Boolean(data.deviceVerified),
      };
      accountCache={at:Date.now(),data:summary};
      return summary;
    }catch{
      return accountCache.data;
    }
  }

  async function tryAutoSyncWebLink(vault){
    if(!isAllowedOrigin(origin))return false;
    const cookie=vault?.portalCookie;
    const savedKey=vault?.licenseKey;
    if(!cookie && !savedKey)return false;
    try{
      const identRes=await fetcher(`http://127.0.0.1:${port}/local/identity`,{
        method:'GET',
        redirect:'error',
        headers:{Origin:origin},
        signal:AbortSignal.timeout(5000),
      });
      if(!identRes.ok)return false;
      const ident=await identRes.json();
      if(!ident?.ok || !ident.hardware || !ident.pub || !ident.nonce || !ident.signature)return false;

      if(cookie){
        const linkRes=await fetcher(new URL('/api/device/web-link',origin),{
          method:'POST',
          redirect:'error',
          headers:{Origin:origin,'Content-Type':'application/json',Cookie:cookie},
          body:JSON.stringify({hardware:ident.hardware,pub:ident.pub,nonce:ident.nonce,signature:ident.signature}),
          signal:AbortSignal.timeout(10000),
        });
        if(linkRes.ok){
          const link=await linkRes.json();
          if(link?.sameDevice && link.deviceToken){
            await fetcher(`http://127.0.0.1:${port}/local/sync-session`,{
              method:'POST',
              redirect:'error',
              headers:{Origin:origin,'Content-Type':'application/json'},
              body:JSON.stringify({active:true,token:link.deviceToken}),
              signal:AbortSignal.timeout(5000),
            });
            await backupDiskStateToVault();
            return true;
          }
        }
      }

      if(savedKey && KEY_PATTERN.test(savedKey)){
        const freshIdentRes=await fetcher(`http://127.0.0.1:${port}/local/identity`,{
          method:'GET',
          redirect:'error',
          headers:{Origin:origin},
          signal:AbortSignal.timeout(5000),
        });
        if(!freshIdentRes.ok)return false;
        const freshIdent=await freshIdentRes.json();
        if(!freshIdent?.ok)return false;
        const sessRes=await fetcher(new URL('/api/session',origin),{
          method:'POST',
          redirect:'error',
          headers:{Origin:origin,'Content-Type':'application/json'},
          body:JSON.stringify({
            mode:'member',
            key:savedKey,
            device:{hardware:freshIdent.hardware,pub:freshIdent.pub,nonce:freshIdent.nonce,signature:freshIdent.signature},
          }),
          signal:AbortSignal.timeout(10000),
        });
        if(sessRes.ok){
          const newCookie=extractPortalCookie(
            typeof sessRes.headers.getSetCookie==='function'?sessRes.headers.getSetCookie():sessRes.headers.get('set-cookie'),
          );
          const sessJson=await sessRes.json().catch(()=>({}));
          if(sessJson?.device?.sameDevice && sessJson.device.deviceToken){
            await fetcher(`http://127.0.0.1:${port}/local/sync-session`,{
              method:'POST',
              redirect:'error',
              headers:{Origin:origin,'Content-Type':'application/json'},
              body:JSON.stringify({active:true,token:sessJson.device.deviceToken}),
              signal:AbortSignal.timeout(5000),
            });
          }
          await backupDiskStateToVault(newCookie?{portalCookie:newCookie}:{});
          return true;
        }
      }
    }catch{}
    return false;
  }

  async function syncDeviceEntitlement({currentMode=null,vault=null,force=false}={}){
    if(!isAllowedOrigin(origin))return null;
    if(!force && deviceStatusCache.data && Date.now()-deviceStatusCache.at<4000 && !(deviceStatusCache.data.registered && currentMode && currentMode!=='proxy'))return deviceStatusCache.data;
    try{
      const identRes=await fetcher(`http://127.0.0.1:${port}/local/identity`,{
        method:'GET',
        redirect:'error',
        cache:'no-store',
        headers:{Origin:origin},
        signal:AbortSignal.timeout(5000),
      });
      if(!identRes.ok)return deviceStatusCache.data;
      const ident=await identRes.json();
      if(!ident?.ok || !ident.hardware || !ident.pub || !ident.nonce || !ident.signature)return deviceStatusCache.data;

      const stRes=await fetcher(new URL('/api/device/status',origin),{
        method:'POST',
        redirect:'error',
        cache:'no-store',
        headers:{Origin:origin,'Content-Type':'application/json'},
        body:JSON.stringify({
          hardware:ident.hardware,
          pub:ident.pub,
          nonce:ident.nonce,
          signature:ident.signature,
        }),
        signal:AbortSignal.timeout(8000),
      });
      if(!stRes.ok)return deviceStatusCache.data;
      const statusOut=await stRes.json();
      if(!statusOut?.ok)return deviceStatusCache.data;

      const newCookie=extractPortalCookie(
        typeof stRes.headers?.getSetCookie==='function'?stRes.headers.getSetCookie():stRes.headers?.get?.('set-cookie'),
      );
      let modeChanged=false;
      if(statusOut.registered && statusOut.deviceToken){
        if(currentMode!=='proxy' || deviceStatusCache.syncedLicenseId!==statusOut.licenseId){
          const syncRes=await fetcher(`http://127.0.0.1:${port}/local/sync-session`,{
            method:'POST',
            redirect:'error',
            headers:{Origin:origin,'Content-Type':'application/json'},
            body:JSON.stringify({active:true,token:statusOut.deviceToken}),
            signal:AbortSignal.timeout(5000),
          });
          if(syncRes.ok){
            deviceStatusCache.syncedLicenseId=statusOut.licenseId||null;
            modeChanged=true;
          }
        }
        if(newCookie && newCookie!==vault?.portalCookie){
          await backupDiskStateToVault({portalCookie:newCookie});
        }else if(modeChanged){
          await backupDiskStateToVault();
        }
      }else if(statusOut.registered===false && statusOut.role==='free'){
        deviceStatusCache.syncedLicenseId=null;
        if(vault?.portalCookie){
          accountCache={at:0,data:null};
          await saveVault({portalCookie:null}).catch(()=>{});
        }
        if(currentMode==='proxy' && !vault?.licenseKey){
          const syncRes=await fetcher(`http://127.0.0.1:${port}/local/sync-session`,{
            method:'POST',
            redirect:'error',
            headers:{Origin:origin,'Content-Type':'application/json'},
            body:JSON.stringify({active:false}),
            signal:AbortSignal.timeout(5000),
          }).catch(()=>null);
          if(syncRes?.ok)modeChanged=true;
        }
      }
      deviceStatusCache={
        at:Date.now(),
        data:{...statusOut,modeChanged},
        syncedLicenseId:deviceStatusCache.syncedLicenseId,
      };
      return deviceStatusCache.data;
    }catch{
      return deviceStatusCache.data;
    }
  }

  async function inspect(){
    const [initialHealth,configSynced,initialVault]=await Promise.all([
      probeHealth(),
      readConfigSynced(),
      loadVault(),
    ]);
    let health=initialHealth;
    let vault=initialVault;
    const installed=existsSync(connectorFile);
    if(installed && !vault.signingKeyBase64)void backupDiskStateToVault().catch(()=>{});

    let ds=null;
    if(health?.ok){
      ds=await syncDeviceEntitlement({currentMode:health.mode,vault});
      if(ds?.modeChanged){
        const [refreshedHealth,refreshedVault]=await Promise.all([probeHealth(),loadVault()]);
        if(refreshedHealth)health=refreshedHealth;
        vault=refreshedVault;
      }
    }

    let state='disconnected';
    if(settingUp)state='connecting';
    else if(health?.ok && configSynced)state=health.mode==='proxy'?'active':'standby';
    else if(health?.ok && !configSynced)state='unsynced';
    else if(!health?.ok && configSynced)state='degraded';

    const [serverAccount,pinnedDevVerified]=await Promise.all([
      vault.portalCookie?fetchServerAccountSummary(vault.portalCookie):null,
      health?.deviceCode && sha256(health.deviceCode)===DEVELOPER_DISPLAY_CODE_DIGEST
        ? readDeveloperDisplay(origin,port,health.deviceCode,fetcher) : false,
    ]);
    const hasDs=Boolean(ds?.ok);
    const developerVerified=pinnedDevVerified===true;
    const sourceRole=hasDs?ds.role:serverAccount?.role;
    const legacyDeveloper=sourceRole==='developer';
    const resolvedDeviceCode=health?.deviceCode || ds?.deviceCode || serverAccount?.deviceCode || await readHardwareDeviceCode();

    return {
      state,
      autoConnect:vault.autoConnect!==false,
      installed,
      daemonHealthy:Boolean(health?.ok),
      mode:health?.mode||null,
      linked:Boolean(health?.linked || (hasDs?ds.registered:serverAccount?.deviceVerified)),
      configSynced,
      port,
      deviceCode:resolvedDeviceCode,
      balance:developerVerified?null:(hasDs?(ds.unlimited?null:(Number.isSafeInteger(ds.available)?ds.available:0)):(serverAccount?.available ?? null)),
      developerVerified,
      unlimited:developerVerified || (!legacyDeveloper && (hasDs?ds.unlimited===true:serverAccount?.unlimited===true)),
      used:hasDs?(ds.used??null):(serverAccount?.used??null),
      deviceUsed:hasDs?(Number.isSafeInteger(ds.deviceUsed)?ds.deviceUsed:(ds.used??null)):(serverAccount?.deviceUsed??serverAccount?.used??null),
      deviceSinceMs:hasDs && Number.isSafeInteger(ds.deviceSince) && ds.deviceSince>0?ds.deviceSince*1000:(Number.isSafeInteger(serverAccount?.deviceSince)&&serverAccount.deviceSince>0?serverAccount.deviceSince*1000:null),
      quota:developerVerified?null:(hasDs?(ds.quota??null):(serverAccount?.quota??null)),
      reserved:serverAccount?.pending??null,
      accountRole:developerVerified?'developer':(legacyDeveloper?'licensed':sourceRole||null),
      accountState:hasDs?(ds.state||'active'):(serverAccount?.state || null),
      remainingSeconds:hasDs?(ds.remainingSeconds??null):(serverAccount?.remainingSeconds ?? null),
      lastError:lastError||null,
    };
  }

  async function connect({automatic=false}={}){
    if(retiring)throw Error('Đang gỡ ứng dụng.');
    if(connectPromise)return connectPromise;
    connectPromise=(async()=>{
      const vault=await loadVault();
      if(automatic && vault.autoConnect===false)return inspect();
      if(!automatic)await saveVault({autoConnect:true});

      const currentHealth=await probeHealth();
      const currentSynced=await readConfigSynced();
      if(automatic && currentHealth?.ok && currentSynced){
        if(currentHealth.mode!=='proxy' || !vault.portalCookie)await tryAutoSyncWebLink(vault);
        await backupDiskStateToVault();
        return inspect();
      }

      settingUp=true;
      lastError='';
      try{
        await assertNotSymlink(codexRoot);
        const restoredVault=await restoreVaultStateToDisk();
        const [nodeBin,verifiedConnector]=await Promise.all([
          ensureNodeBinary(),
          ensureVerifiedConnector(),
        ]);
        await exec(nodeBin,[verifiedConnector,'--sync','--skip-cli-download','--port',String(port)],{
          timeout:45000,
          windowsHide:true,
          env:cleanEnv(homeDir),
        });
        const latestVault=await backupDiskStateToVault({autoConnect:true}) || restoredVault;
        const postHealth=await probeHealth();
        if(postHealth?.ok && (postHealth.mode!=='proxy' || !latestVault?.portalCookie)){
          await tryAutoSyncWebLink(latestVault);
        }
      }catch(err){
        lastError=err?.message||'Không thể thiết lập Proxy tự động.';
        if(!automatic)throw err;
      }finally{
        settingUp=false;
      }
      return inspect();
    })().finally(()=>{connectPromise=null;});
    return connectPromise;
  }

  async function disconnect(){
    if(connectPromise)await connectPromise.catch(()=>{});
    settingUp=true;
    lastError='';
    try{
      await backupDiskStateToVault({autoConnect:false});
      if(existsSync(connectorFile)){
        const nodeBin=nodeBinOverride || (existsSync(bundledNodeFile)?bundledNodeFile:null);
        if(nodeBin){
          await exec(nodeBin,[connectorFile,'--unsync'],{
            timeout:20000,
            windowsHide:true,
            env:cleanEnv(homeDir),
          });
        }
      }
      if(platform==='darwin'){
        const plist=path.join(homeDir,'Library','LaunchAgents','com.bug-codex.connector.plist');
        if(existsSync(plist)){
          try{await exec('/bin/launchctl',['bootout',`gui/${process.getuid()}`,plist],{timeout:5000});}catch{}
          await fs.unlink(plist).catch(()=>{});
        }
      }
    }catch(err){
      lastError=err?.message||'Không thể tắt Proxy.';
      throw err;
    }finally{
      settingUp=false;
    }
    return inspect();
  }

  async function activateKey(rawInput){
    const key=typeof rawInput==='string'?rawInput.trim():'';
    if(!KEY_PATTERN.test(key) || key.startsWith('dg_')){
      throw Error('Mã dịch vụ không hợp lệ.');
    }
    await connect({automatic:false});
    const identRes=await fetcher(`http://127.0.0.1:${port}/local/identity`,{
      method:'GET',
      redirect:'error',
      headers:{Origin:origin},
      signal:AbortSignal.timeout(6000),
    });
    if(!identRes.ok)throw Error('Chưa đọc được chữ ký thiết bị từ tiến trình Proxy cục bộ.');
    const ident=await identRes.json();
    if(!ident?.ok || !ident.hardware || !ident.pub || !ident.nonce || !ident.signature){
      throw Error('Bằng chứng thiết bị không hợp lệ.');
    }

    const sessRes=await fetcher(new URL('/api/session',origin),{
      method:'POST',
      redirect:'error',
      headers:{Origin:origin,'Content-Type':'application/json'},
      body:JSON.stringify({
        mode:'member',
        key,
        device:{hardware:ident.hardware,pub:ident.pub,nonce:ident.nonce,signature:ident.signature},
      }),
      signal:AbortSignal.timeout(12000),
    });
    const sessData=await sessRes.json().catch(()=>({}));
    if(!sessRes.ok){
      throw Error(sessData?.error||`Máy chủ từ chối mã dịch vụ (HTTP ${sessRes.status}).`);
    }

    const portalCookie=extractPortalCookie(
      typeof sessRes.headers.getSetCookie==='function'?sessRes.headers.getSetCookie():sessRes.headers.get('set-cookie'),
    );
    await atomicWrite(licenseFile,key,0o600);
    if(sessData?.device?.sameDevice && sessData.device.deviceToken){
      await fetcher(`http://127.0.0.1:${port}/local/sync-session`,{
        method:'POST',
        redirect:'error',
        headers:{Origin:origin,'Content-Type':'application/json'},
        body:JSON.stringify({active:true,token:sessData.device.deviceToken}),
        signal:AbortSignal.timeout(6000),
      });
    }
    accountCache={at:0,data:null};
    deviceStatusCache={at:0,data:null,syncedLicenseId:null};
    await backupDiskStateToVault({
      autoConnect:true,
      licenseKey:key,
      ...(portalCookie?{portalCookie}:{}),
    });
    return inspect();
  }

  async function journalSession(){
    if(!isAllowedOrigin(origin))return null;
    let {portalCookie}=await loadVault();
    if(!portalCookie){
      const h=await probeHealth();
      if(h?.ok){
        await syncDeviceEntitlement({currentMode:h.mode,force:true}).catch(()=>null);
        portalCookie=(await loadVault()).portalCookie;
      }
    }
    if(!portalCookie)return null;
    let activeCookie=portalCookie;
    const get=async(path,allowRefresh=true)=>{
      const res=await fetcher(new URL(path,origin),{headers:{Cookie:activeCookie},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});
      if(res.status===401 || res.status===403){
        accountCache={at:0,data:null};
        deviceStatusCache={at:0,data:null,syncedLicenseId:deviceStatusCache.syncedLicenseId};
        await saveVault({portalCookie:null}).catch(()=>{});
        if(allowRefresh){
          const h=await probeHealth();
          if(h?.ok){
            await syncDeviceEntitlement({currentMode:h.mode,force:true}).catch(()=>null);
            const refreshed=(await loadVault()).portalCookie;
            if(refreshed && refreshed!==activeCookie){
              activeCookie=refreshed;
              return get(path,false);
            }
          }
        }
      }
      if(!res.ok)throw Error('Không đọc được nhật ký Dashboard (HTTP '+res.status+').');
      return res.json();
    };
    let member;
    try{member=await get('/api/me');}catch{return null;}
    if(!member?.account?.id)return null;
    const source=member.sources?.[0]?.id || 'cloud';
    const scopeKey=member.deviceWallet?.deviceCode || member.account.deviceCode || member.account.id;
    return {
      source,scope:JSON.stringify([scopeKey,source.startsWith('share-')?'share':source]),
      overview:params=>get('/api/overview?'+params),
      response:(id,rowSource)=>get('/api/journal/response?'+new URLSearchParams({source:rowSource||source,request:id}))
    };
  }

  return {
    journalSession,
    inspect,
    connect,
    disconnect,
    activateKey,
    async prepareUninstall(){retiring=true;if(connectPromise)await connectPromise.catch(()=>{});await vaultChain;},
    cancelUninstall(){retiring=false;},
  };
}

module.exports={proxyConnector,isConfigRoutedToLocalProxy,readDeveloperDisplay,deriveDeviceCodeFromUuid};
