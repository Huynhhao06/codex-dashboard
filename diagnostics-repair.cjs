'use strict';
const {randomBytes}=require('node:crypto');
const fs=require('node:fs/promises');
const {existsSync}=require('node:fs');
const {setTimeout:delay}=require('node:timers/promises');
const path=require('node:path');
const os=require('node:os');
const {isValidChatgptBase,isConfigRoutedToLocalProxy,discoverOrcaHomes,detectMachineHardwareSpecs}=require('./proxy-connector.cjs');

const validDeviceCode=value=>typeof value==='string' && /^TB-[A-F0-9]{24}$/.test(value);

const ERROR_CATALOG=Object.freeze([
  {
    code:'ERR-CONN-8787',
    group:'connection',
    groupLabel:'Kết nối',
    severity:'error',
    title:'Dịch vụ kết nối nền trên máy đang tạm dừng',
    symptom:'Codex báo lỗi kết nối cục bộ hoặc không gửi được tin nhắn mới.',
    cause:'Tiến trình kết nối nền chưa kịp khởi động cùng hệ thống hoặc bị phần mềm bảo mật trên máy tạm dừng.',
    fixSummary:'Khởi động lại dịch vụ kết nối nền và đồng bộ lại trạng thái ứng dụng.',
    autoFixable:true,
    fixAction:'restart_proxy',
  },
  {
    code:'ERR-CONN-IPV6',
    group:'connection',
    groupLabel:'Kết nối',
    severity:'warning',
    title:'Kết nối mạng nội bộ IPv6 chưa đồng bộ',
    symptom:'Có lúc gửi được tin nhắn, có lúc báo lỗi kết nối gián đoạn trên một số thiết bị.',
    cause:'Hệ điều hành ưu tiên gọi qua giao thức IPv6 nhưng nhánh kết nối này chưa được làm mới đồng thời.',
    fixSummary:'Làm mới dịch vụ kết nối để đồng bộ đồng thời cả hai giao thức IPv4 và IPv6.',
    autoFixable:true,
    fixAction:'restart_proxy',
  },
  {
    code:'ERR-NET-502',
    group:'connection',
    groupLabel:'Kết nối',
    severity:'error',
    title:'Kết nối tạm gián đoạn sau khi máy ngủ hoặc đổi mạng Wi-Fi',
    symptom:'Codex hiện thông báo lỗi mạng tạm thời (502 Bad Gateway) khi gửi yêu cầu.',
    cause:'Sau khi mở máy từ chế độ nghỉ hoặc đổi mạng Wi-Fi, phiên kết nối cũ chưa kịp làm mới.',
    fixSummary:'Làm mới lại phiên mạng và khởi động lại dịch vụ kết nối nền.',
    autoFixable:true,
    fixAction:'restart_proxy',
  },
  {
    code:'ERR-ORIGIN-403',
    group:'connection',
    groupLabel:'Kết nối',
    severity:'error',
    title:'Phiên đồng bộ giữa ứng dụng và dịch vụ nền chưa khớp',
    symptom:'Đã mở ứng dụng nhưng trạng thái vẫn đang chờ đồng bộ hoặc chưa cập nhật số dư mới.',
    cause:'Tệp dịch vụ nền trên máy thuộc bản cũ chưa đồng bộ theo cấu hình máy chủ hiện tại.',
    fixSummary:'Tải lại bản dịch vụ mới nhất từ máy chủ và làm mới phiên thiết bị.',
    autoFixable:true,
    fixAction:'restart_proxy',
  },
  {
    code:'ERR-SERVER-UNREACHABLE',
    group:'connection',
    groupLabel:'Kết nối',
    severity:'warning',
    title:'Chưa kết nối được tới máy chủ dịch vụ',
    symptom:'Không kiểm tra được số dư mới hoặc chưa kiểm tra được bản cập nhật.',
    cause:'Mạng Internet đang gián đoạn, Wi-Fi yêu cầu đăng nhập trang chào, hoặc DNS nhà mạng phản hồi chậm.',
    fixSummary:'Kiểm tra lại kết nối Internet hoặc DNS rồi bấm Quét và gỡ lỗi.',
    autoFixable:true,
    fixAction:'sync_balance',
  },
  {
    code:'ERR-CFG-UNSYNCED',
    group:'config',
    groupLabel:'Cấu hình Codex',
    severity:'error',
    title:'Thiết lập kết nối của Codex chưa đồng bộ với ứng dụng',
    symptom:'Trạng thái hiển thị trên Codex chưa cập nhật theo tài khoản dịch vụ đang bật.',
    cause:'Tệp thiết lập của Codex bị ứng dụng khác thay đổi hoặc chưa hoàn tất bước đồng bộ.',
    fixSummary:'Sao lưu thiết lập hiện tại và đồng bộ lại cấu hình chuẩn cho các hồ sơ Codex trên máy.',
    autoFixable:true,
    fixAction:'resync_config',
  },
  {
    code:'ERR-CFG-DEGRADED',
    group:'config',
    groupLabel:'Cấu hình Codex',
    severity:'error',
    title:'Đang tắt cung cấp token nhưng Codex chưa chuyển về mặc định',
    symptom:'Đã chọn ngừng cung cấp token nhưng mở Codex vẫn báo chờ kết nối dịch vụ.',
    cause:'Thiết lập của Codex chưa kịp khôi phục về mặc định khi ứng dụng đóng đột ngột.',
    fixSummary:'Khôi phục thiết lập của Codex về trạng thái mặc định ban đầu.',
    autoFixable:true,
    fixAction:'resync_config',
  },
  {
    code:'ERR-CFG-HTTPS',
    group:'config',
    groupLabel:'Cấu hình Codex',
    severity:'error',
    title:'Địa chỉ đồng bộ tài khoản chưa đúng định dạng HTTPS chuẩn',
    symptom:'Bản Mobile chưa tìm thấy máy tính, trợ lý Dot tạm ngưng hoặc Codex báo lỗi định dạng HTTPS.',
    cause:'Địa chỉ dịch vụ phụ trợ trong thiết lập cũ chưa được cập nhật về địa chỉ HTTPS tiêu chuẩn.',
    fixSummary:'Tự động chuẩn hoá địa chỉ đồng bộ HTTPS cho Codex Mobile, Dot và tiện ích mở rộng.',
    autoFixable:true,
    fixAction:'resync_config',
  },
  {
    code:'ERR-BROWSER-PLUGIN',
    group:'config',
    groupLabel:'Cấu hình Codex',
    severity:'warning',
    title:'Tiện ích điều khiển trình duyệt (@Browser) chưa cập nhật theo bản Codex mới',
    symptom:'Khi dùng @Browser trong Codex xuất hiện thông báo không tìm thấy tệp tiện ích trình duyệt.',
    cause:'Sau khi Codex tự cập nhật phiên bản mới, đường dẫn tiện ích trình duyệt đi kèm chưa được làm mới.',
    fixSummary:'Tự động đồng bộ đường dẫn tiện ích trình duyệt khớp với bản Codex đang cài trên máy.',
    autoFixable:true,
    fixAction:'auto_fix_all',
  },
  {
    code:'ERR-CFG-PROJECT',
    group:'config',
    groupLabel:'Cấu hình Codex',
    severity:'warning',
    title:'Thư mục dự án có tệp cấu hình riêng gây xung đột kết nối',
    symptom:'Các thư mục khác hoạt động bình thường nhưng riêng một thư mục dự án bị lệch thiết lập.',
    cause:'Bên trong thư mục dự án đó có tệp thiết lập cục bộ ghi đè lên thiết lập chung của máy.',
    fixSummary:'Sao lưu tệp cũ và gỡ bỏ dòng thiết lập gây xung đột trong thư mục dự án.',
    autoFixable:true,
    fixAction:'clean_project_overrides',
  },
  {
    code:'ERR-BACKEND-CHANGED',
    group:'config',
    groupLabel:'Cấu hình Codex',
    severity:'info',
    title:'Đoạn hội thoại cũ cần mở phiên trò chuyện mới',
    symptom:'Nhắn tiếp vào đoạn hội thoại cũ thì Codex yêu cầu mở cuộc trò chuyện mới.',
    cause:'Đoạn hội thoại đó được tạo trước khi bạn thay đổi trạng thái kết nối nên còn lưu phiên cũ.',
    fixSummary:'Bấm nút dấu + (Trò chuyện mới) trong Codex để tiếp tục làm việc.',
    autoFixable:false,
    fixAction:null,
  },
  {
    code:'ERR-AUTH-MISSING',
    group:'model',
    groupLabel:'Tài khoản & Mô hình',
    severity:'warning',
    title:'Chưa đăng nhập tài khoản trong Codex hoặc phiên đã hết hạn',
    symptom:'Codex yêu cầu xác thực lại tài khoản hoặc mục Tổng quan báo chưa đăng nhập.',
    cause:'Ứng dụng Codex trên máy chưa đăng nhập tài khoản hoặc phiên đăng nhập lâu ngày đã hết hạn.',
    fixSummary:'Mở ứng dụng Codex và đăng nhập lại tài khoản của bạn.',
    autoFixable:false,
    fixAction:null,
  },
  {
    code:'ERR-MODEL-HIDDEN',
    group:'model',
    groupLabel:'Tài khoản & Mô hình',
    severity:'warning',
    title:'Danh sách mô hình chưa hiển thị bản GPT-6.3 Astra mới nhất',
    symptom:'Menu chọn mô hình trong Codex vẫn hiển thị danh sách cũ từ lần mở trước.',
    cause:'Bộ nhớ đệm danh sách mô hình trên máy chưa được làm mới sau khi kết nối.',
    fixSummary:'Làm mới bộ nhớ đệm mô hình trên máy, sau đó khởi động lại ứng dụng Codex.',
    autoFixable:true,
    fixAction:'refresh_models',
  },
  {
    code:'ERR-CTX-WINDOW',
    group:'model',
    groupLabel:'Tài khoản & Mô hình',
    severity:'info',
    title:'Cuộc trò chuyện đã đạt giới hạn độ dài ngữ cảnh',
    symptom:'Đoạn hội thoại kéo dài nhiều giờ báo đầy bộ nhớ ngữ cảnh và không nhận thêm tin nhắn.',
    cause:'Tổng dung lượng văn bản và tệp đính kèm trong một cuộc hội thoại đã chạm trần xử lý của mô hình.',
    fixSummary:'Bấm dấu + mở Trò chuyện mới trong Codex để tiếp tục công việc.',
    autoFixable:false,
    fixAction:null,
  },
  {
    code:'ERR-REASONING-CTX',
    group:'model',
    groupLabel:'Tài khoản & Mô hình',
    severity:'warning',
    title:'Định dạng tham số hội thoại cần được đồng bộ lại',
    symptom:'Codex báo cần đồng bộ lại ngữ cảnh suy luận khi gửi tin nhắn.',
    cause:'Phiên kết nối nền trên máy chưa cập nhật theo định dạng mới của ứng dụng Codex.',
    fixSummary:'Làm mới dịch vụ kết nối nền và bắt đầu cuộc trò chuyện mới.',
    autoFixable:true,
    fixAction:'restart_proxy',
  },
  {
    code:'ERR-AGENT-OVERLOAD',
    group:'model',
    groupLabel:'Tài khoản & Mô hình',
    severity:'warning',
    title:'Số tác nhân chạy song song đặt cao hơn dung lượng RAM khuyến nghị',
    symptom:'Khi mở nhiều tác nhân cùng lúc, máy chạy chậm hoặc tác vụ phụ tự dừng sớm.',
    cause:'Mỗi tác nhân chạy đồng thời sử dụng thêm bộ nhớ RAM và CPU của máy tính.',
    fixSummary:'Đưa giới hạn đa tác nhân về mức Tự động phù hợp với cấu hình phần cứng của máy.',
    autoFixable:true,
    fixAction:'tune_multi_agent',
  },
  {
    code:'ERR-PAY-SYNC',
    group:'billing',
    groupLabel:'Số dư & Thanh toán',
    severity:'warning',
    title:'Số dư token mới nạp đang chờ đồng bộ về máy',
    symptom:'Đã hoàn tất thanh toán trên trang web nhưng số dư hiển thị trên ứng dụng chưa cập nhật.',
    cause:'Ứng dụng trên máy chưa kịp làm mới phiên đồng bộ với máy chủ hoặc nhập sai mã thiết bị khi thanh toán.',
    fixSummary:'Đồng bộ lại số dư từ máy chủ và kiểm tra mã thiết bị TB-... trên biên nhận.',
    autoFixable:true,
    fixAction:'sync_balance',
  },
  {
    code:'ERR-TOKEN-EXHAUSTED',
    group:'billing',
    groupLabel:'Số dư & Thanh toán',
    severity:'warning',
    title:'Số dư token của thiết bị đã sử dụng hết',
    symptom:'Codex tạm dừng phản hồi và thông báo gói token hiện tại đã hết số dư.',
    cause:'Thiết bị đã sử dụng hết lượng token hiện có trong tài khoản dịch vụ.',
    fixSummary:'Bấm "Mua token" để nạp thêm hoặc chọn "Ngừng cung cấp token" trong mục Tài khoản.',
    autoFixable:false,
    fixAction:null,
  },
  {
    code:'ERR-UPD-STUCK',
    group:'system',
    groupLabel:'Cài đặt & Hệ thống',
    severity:'warning',
    title:'Tệp tải cập nhật tạm thời bị gián đoạn',
    symptom:'Quá trình tải bản cập nhật mới dừng giữa chừng khi mạng chập chờn.',
    cause:'Kết nối mạng không ổn định làm tệp tạm trong thư mục cập nhật chưa hoàn chỉnh.',
    fixSummary:'Dọn sạch tệp cập nhật tạm thời để ứng dụng tải lại gói cài đặt mới.',
    autoFixable:true,
    fixAction:'clean_update_cache',
  },
]);

async function safeLstat(target){
  try{
    const st=await fs.lstat(target);
    if(st.isSymbolicLink())return null;
    return st;
  }catch{
    return null;
  }
}

async function atomicWriteText(target,content,mode=0o600){
  const st=await fs.lstat(target).catch(()=>null);
  if(st?.isSymbolicLink())throw Error('Không ghi đè lên liên kết tượng trưng.');
  const tmp=`${target}.${randomBytes(6).toString('hex')}.tmp`;
  try{
    await fs.writeFile(tmp,content,{encoding:'utf8',mode,flag:'wx'});
    for(let attempt=0;;attempt++){
      try{await fs.rename(tmp,target);break;}
      catch(err){
        if(!['EPERM','EBUSY','EACCES'].includes(err.code) || attempt>=4)throw err;
        await delay(40*2**attempt);
      }
    }
  }finally{
    await fs.unlink(tmp).catch(()=>{});
  }
}

async function probeUrlJson(fetcher,url,timeoutMs=1800){
  try{
    const res=await fetcher(url,{
      method:'GET',
      redirect:'error',
      cache:'no-store',
      signal:AbortSignal.timeout(timeoutMs),
    });
    const data=await res.json().catch(()=>null);
    return {ok:res.ok && data?.ok===true,status:res.status,data};
  }catch(err){
    return {ok:false,status:0,error:err?.message||'unreachable',data:null};
  }
}

async function probeLoopbacks(fetcher,port){
  return Promise.all(['127.0.0.1','[::1]'].map(async host=>{
    const probe=await probeUrlJson(fetcher,`http://${host}:${port}/health`,1500);
    return {...probe,ok:probe.ok && ['huynhhao-server','bug-codex'].includes(probe.data?.service)};
  }));
}

async function repairTarget(snap,isVerifiedAdmin){
  if(snap.preferredTarget!=='local' || !snap.localProxyAvailable)return 'server';
  const authorized=typeof isVerifiedAdmin==='function'?await isVerifiedAdmin():snap.developerVerified;
  return authorized===true?'local':'server';
}

function hasFreshBalance(snap){
  return snap.balanceFresh!==false && (snap.unlimited===true || (Number.isSafeInteger(snap.balance) && snap.balance>=0));
}

async function inspectAuthJson(codexRoot){
  const authPath=path.join(codexRoot,'auth.json');
  const st=await safeLstat(authPath);
  if(!st?.isFile() || st.size<=2 || st.size>512*1024){
    return {present:false,expired:false};
  }
  try{
    const raw=JSON.parse(await fs.readFile(authPath,'utf8'));
    const token=raw?.tokens?.access_token || raw?.access_token || raw?.OPENAI_API_KEY || '';
    if(!token || typeof token!=='string')return {present:false,expired:false};
    const parts=token.split('.');
    if(parts.length===3){
      const payload=JSON.parse(Buffer.from(parts[1],'base64url').toString('utf8'));
      if(Number.isFinite(payload?.exp) && payload.exp*1000 < Date.now()-60000){
        return {present:true,expired:true};
      }
    }
    return {present:true,expired:false};
  }catch{
    return {present:false,expired:false};
  }
}

async function inspectModelsCache(codexRoot){
  try{
    const names=await fs.readdir(codexRoot);
    const cacheFiles=names.filter(n=>/^models_cache(?:\..+)?\.json$/.test(n));
    if(!cacheFiles.length)return {files:[],missingAstra:false,corrupted:false};
    let missingAstra=false,corrupted=false;
    for(const fname of cacheFiles){
      const fpath=path.join(codexRoot,fname);
      const st=await safeLstat(fpath);
      if(!st?.isFile() || st.size>8*1024*1024)continue;
      try{
        const parsed=JSON.parse(await fs.readFile(fpath,'utf8'));
        const slugs=Array.isArray(parsed?.models)?parsed.models.map(m=>String(m?.slug||'')).filter(Boolean):[];
        if(!slugs.some(s=>s.includes('6.3-astra'))){
          missingAstra=true;
        }
      }catch{
        corrupted=true;
      }
    }
    return {files:cacheFiles,missingAstra,corrupted};
  }catch{
    return {files:[],missingAstra:false,corrupted:false};
  }
}

function editRootSettings(text,edit){
  const start=text.search(/^[ \t]*\[|^[^\r\n]*(?:"{3}|'{3})/m);
  return start<0?edit(text):edit(text.slice(0,start))+text.slice(start);
}

function withoutOverrides(text){
  return editRootSettings(text,root=>root.replace(/^[ \t]*(?:model_provider|openai_base_url|chatgpt_base_url)[ \t]*=[ \t]*(?:"[^"\r\n]*"|'[^'\r\n]*')[ \t]*(?:#[^\r\n]*)?(?:\r?\n|$)/gm,''));
}

async function scanRecentSessionSignals(codexRoot,orcaHomes=[]){
  const sessionsRoot=path.join(codexRoot,'sessions');
  const out={
    projectOverrides:[],
    saw502:false,
    sawBackendChanged:false,
    sawContextWindow:false,
    sawReasoningContext:false,
  };
  const rootSt=await safeLstat(sessionsRoot);
  if(!rootSt?.isDirectory())return out;

  const candidateFiles=[];
  const cutoffMs=Date.now()-24*3600*1000;
  async function walk(dir,depth){
    if(depth>4 || candidateFiles.length>=24)return;
    let entries=[];
    try{entries=await fs.readdir(dir,{withFileTypes:true});}catch{return;}
    entries.sort((a,b)=>b.name.localeCompare(a.name));
    for(const entry of entries){
      if(entry.isSymbolicLink?.())continue;
      const full=path.join(dir,entry.name);
      if(entry.isDirectory()){
        await walk(full,depth+1);
      }else if(entry.isFile() && entry.name.endsWith('.jsonl')){
        const st=await safeLstat(full);
        if(st && st.mtimeMs>=cutoffMs){
          candidateFiles.push({full,mtimeMs:st.mtimeMs,size:st.size});
        }
      }
      if(candidateFiles.length>=16)break;
    }
  }
  await walk(sessionsRoot,0);
  candidateFiles.sort((a,b)=>b.mtimeMs-a.mtimeMs);

  const canonical=async dir=>{
    const absolute=await fs.realpath(dir).catch(()=>path.resolve(dir));
    return process.platform==='linux'?absolute:absolute.normalize('NFC').toLowerCase();
  };
  const checkedCwds=new Set(await Promise.all([codexRoot,...orcaHomes].map(canonical)));
  for(const item of candidateFiles.slice(0,8)){
    let fh=null;
    try{
      fh=await fs.open(item.full,'r');
      const headLen=Math.min(16384,item.size);
      if(headLen>0){
        const headBuf=Buffer.alloc(headLen);
        await fh.read(headBuf,0,headLen,0);
        const firstLine=headBuf.toString('utf8').split('\n')[0]||'';
        try{
          const meta=JSON.parse(firstLine);
          const cwd=meta?.payload?.cwd || meta?.cwd || null;
          if(meta.type==='session_meta' && typeof cwd==='string' && path.isAbsolute(cwd) && cwd.length<4096){
            const dir=path.join(cwd,'.codex');
            if((await safeLstat(cwd))?.isDirectory() && (await safeLstat(dir))?.isDirectory()){
              const key=await canonical(dir);
              const projCfg=path.join(dir,'config.toml');
              const st=await safeLstat(projCfg);
              if(!checkedCwds.has(key) && st?.isFile() && st.size<=262144){
                checkedCwds.add(key);
                const txt=await fs.readFile(projCfg,'utf8');
                if(withoutOverrides(txt)!==txt)out.projectOverrides.push(projCfg);
              }
            }
          }
        }catch{}
      }
      const tailLen=Math.min(65536,item.size);
      if(tailLen>0){
        const tailBuf=Buffer.alloc(tailLen);
        await fh.read(tailBuf,0,tailLen,Math.max(0,item.size-tailLen));
        const tailTxt=tailBuf.toString('utf8');
        if(/502 Bad Gateway:\s*Upstream request failed/i.test(tailTxt))out.saw502=true;
        if(/ChatGPT backend changed;\s*start a new thread/i.test(tailTxt))out.sawBackendChanged=true;
        if(/ran out of room in the model's context window/i.test(tailTxt))out.sawContextWindow=true;
        if(/requires\s+`?reasoning\.context`?\s+to be\s+`?all_turns`?/i.test(tailTxt))out.sawReasoningContext=true;
      }
    }catch{}
    finally{await fh?.close().catch(()=>{});}
  }
  return out;
}

function withHttpsBase(text){
  const base='https://chatgpt.com/backend-api/';
  return editRootSettings(text,root=>root.replace(/^([ \t]*["']?chatgpt_base_url["']?[ \t]*=[ \t]*)(["'])([^"'\r\n]*)\2/gm,
    (_line,prefix,quote)=>prefix+quote+base+quote));
}

async function healBundledBrowserPluginPaths(tomlText,codexDir){
  if(typeof tomlText!=='string' || !tomlText || !tomlText.includes('NODE_REPL_TRUSTED_SERVICES'))return tomlText;
  try{
    const browserCacheDir=path.join(codexDir,'plugins','cache','openai-bundled','browser');
    if(!(await safeLstat(browserCacheDir))?.isDirectory())return tomlText;
    const entries=await fs.readdir(browserCacheDir,{withFileTypes:true});
    const valid=[];
    for(const e of entries){
      if(!e.isDirectory() || e.isSymbolicLink?.())continue;
      const candidate=path.join(browserCacheDir,e.name,'scripts','browser-service.mjs');
      if((await safeLstat(candidate))?.isFile())valid.push({ver:e.name,file:candidate});
    }
    if(!valid.length)return tomlText;
    valid.sort((a,b)=>b.ver.localeCompare(a.ver,undefined,{numeric:true}));
    const best=valid[0];
    let healed=false;
    let out=tomlText.replace(/^([ \t]*NODE_REPL_TRUSTED_SERVICES[ \t]*=[ \t]*)(['"])([^\r\n]*)\2([ \t]*(?:#[^\r\n]*)?)$/m,(line,pfx,q,rawVal,sfx)=>{
      try{
        const jsonStr=q==="'"?rawVal:JSON.parse('"'+rawVal+'"');
        const parsed=JSON.parse(jsonStr);
        if(!parsed || typeof parsed!=='object' || typeof parsed.browser!=='string' || !parsed.browser.includes('browser-service.mjs'))return line;
        if(existsSync(parsed.browser))return line;
        parsed.browser=best.file;
        healed=true;
        const nextJson=JSON.stringify(parsed);
        const encoded=(q==="'" && !nextJson.includes("'"))?`'${nextJson}'`:JSON.stringify(nextJson);
        return pfx+encoded+sfx;
      }catch{return line;}
    });
    if(healed){
      out=out.replace(/^([ \t]*BROWSER_USE_CODEX_APP_VERSION[ \t]*=[ \t]*)(["'])([^"'\r\n]*)\2/m,(_m,pfx,q)=>`${pfx}${q}${best.ver}${q}`);
    }
    return out;
  }catch{return tomlText;}
}

async function anyRoutedConfig(dirs,port){
  for(const dir of dirs){
    const file=path.join(dir,'config.toml');
    const st=await safeLstat(file);
    if(!st?.isFile() || st.size>1048576)continue;
    const text=await fs.readFile(file,'utf8');
    if(isConfigRoutedToLocalProxy(withHttpsBase(text),port))return true;
  }
  return false;
}

async function cleanProjectConfigOverrides(projectConfigPaths){
  let cleaned=0;
  for(const cfgPath of projectConfigPaths){
    try{
      const st=await safeLstat(cfgPath);
      if(!st?.isFile() || st.size>262144 || !(await safeLstat(path.dirname(cfgPath)))?.isDirectory())continue;
      const cur=await fs.readFile(cfgPath,'utf8');
      const stripped=withoutOverrides(cur);
      if(stripped===cur)continue;
      const backup=cfgPath+'.huynhhao-fix.bak';
      const old=await fs.lstat(backup).catch(()=>null);
      if(old && !old.isFile())continue;
      if(!old || await fs.readFile(backup,'utf8')!==cur){
        const dest=old?backup+'.'+randomBytes(6).toString('hex'):backup;
        await fs.writeFile(dest,cur,{mode:0o600,flag:'wx'});
      }
      if(await fs.readFile(cfgPath,'utf8')!==cur)continue;
      await atomicWriteText(cfgPath,stripped);
      cleaned++;
    }catch{}
  }
  return cleaned;
}

async function refreshCodexModelsCache({codexRoot,port,fetcher=fetch}){
  let refreshed=0;
  let freshModels=null,freshEtag=null;
  try{
    const authSt=await safeLstat(path.join(codexRoot,'auth.json'));
    if(authSt?.isFile() && authSt.size<=512*1024){
      const authRaw=JSON.parse(await fs.readFile(path.join(codexRoot,'auth.json'),'utf8'));
      const tok=authRaw?.tokens?.access_token || authRaw?.access_token || authRaw?.OPENAI_API_KEY || '';
      const acctId=authRaw?.tokens?.account_id || authRaw?.account_id || '';
      if(tok){
        const res=await fetcher(`http://127.0.0.1:${port}/backend-api/codex/models?client_version=0.177.0`,{
          method:'GET',
          redirect:'error',
          cache:'no-store',
          headers:{
            Authorization:`Bearer ${tok}`,
            ...(acctId?{'ChatGPT-Account-Id':acctId}:{}),
          },
          signal:AbortSignal.timeout(5000),
        }).catch(()=>null);
        if(res?.ok){
          const body=await res.json().catch(()=>null);
          if(Array.isArray(body?.models) && body.models.some(m=>typeof m?.slug==='string' && m.slug.includes('6.3-astra'))){
            freshModels=body.models;
            freshEtag=res.headers?.get?.('etag')||null;
          }
        }
      }
    }
  }catch{}

  if(!freshModels)return false;
  try{
    const names=await fs.readdir(codexRoot);
    for(const fname of names){
      if(!/^models_cache(?:\..+)?\.json$/.test(fname))continue;
      const fpath=path.join(codexRoot,fname);
      const st=await safeLstat(fpath);
      if(!st?.isFile() || st.size>8*1024*1024)continue;
      let prev={};
      try{prev=JSON.parse(await fs.readFile(fpath,'utf8'))||{};}catch{}
      const nextDoc={
        ...prev,
        fetched_at:new Date().toISOString(),
        etag:freshEtag,
        client_version:prev.client_version||'0.177.0',
        models:freshModels,
      };
      await atomicWriteText(fpath,JSON.stringify(nextDoc,null,2)+'\n',0o600);
      refreshed++;
    }
    return refreshed>0;
  }catch{return false;}
}

async function cleanStaleUpdateCache(userDataDir){
  if(!userDataDir)return 0;
  const updatesDir=path.join(userDataDir,'updates');
  const st=await safeLstat(updatesDir);
  if(!st?.isDirectory())return 0;
  let removed=0;
  try{
    const entries=await fs.readdir(updatesDir);
    for(const name of entries){
      if(name.endsWith('.part') || name.endsWith('.tmp') || name.startsWith('stage-')){
        try{await fs.rm(path.join(updatesDir,name),{recursive:true,maxRetries:2});removed++;}catch{}
      }
    }
  }catch{}
  return removed;
}

async function runDiagnosticAndAutoFix({
  proxy,
  isVerifiedAdmin,
  origin='https://huynhhao.site',
  port=8787,
  homeDir=os.homedir(),
  userDataDir=null,
  fetcher=fetch,
  autoFix=true,
  uploadReport=false,
  appVersion='0.4.5',
}={}){
  const codexRoot=path.join(homeDir,'.codex');
  const checks=[];
  const actionsTaken=[];

  let snap=await proxy.inspect({force:true});
  const intentionallyOff=snap.autoConnect===false;

  if(validDeviceCode(snap.deviceCode)){
    checks.push({
      id:'hardware_id',
      code:null,
      status:'ok',
      title:'Định danh thiết bị',
      detail:`Đã xác minh mã thiết bị ${snap.deviceCode}.`,
    });
  }else{
    checks.push({
      id:'hardware_id',
      code:'ERR-ORIGIN-403',
      status:'warning',
      title:'Định danh thiết bị',
      detail:'Chưa đọc được mã định danh của máy. Hãy làm mới lại kết nối.',
    });
  }

  const orcaHomes=await discoverOrcaHomes(homeDir,codexRoot);
  const allCodexDirs=[codexRoot,...orcaHomes];
  let fixedHttpsCount=0;
  let fixedBrowserPluginCount=0;
  let fixedDuplicateTomlCount=0;
  for(const dir of allCodexDirs){
    const cfg=path.join(dir,'config.toml');
    const st=await safeLstat(cfg);
    if(!st?.isFile() || st.size>1048576 || !(await safeLstat(dir))?.isDirectory())continue;
    const txt=await fs.readFile(cfg,'utf8').catch(()=>null);
    let workingTxt=txt;
    if(workingTxt!==null && /^[ \t]*multi_agent_v2[ \t]*=/m.test(workingTxt) && /^[ \t]*\[features\.multi_agent_v2\][ \t]*(?:#.*)?$/m.test(workingTxt)){
      const deduped=workingTxt.replace(/^[ \t]*\[features\.multi_agent_v2\][ \t]*(?:#.*)?\r?\n[\s\S]*?(?=^[ \t]*\[(?![ \t]*\[)|(?![\s\S]))/gm,'').trim()+'\n';
      if(autoFix && await atomicWriteText(cfg,deduped).then(()=>true,()=>false)){
        fixedDuplicateTomlCount++;
        workingTxt=deduped;
      }
    }
    if(workingTxt===null || !isValidChatgptBase(workingTxt)){
      const fixed=workingTxt===null?null:withHttpsBase(workingTxt);
      if(autoFix && isValidChatgptBase(fixed) && await atomicWriteText(cfg,fixed).then(()=>true,()=>false)){
        fixedHttpsCount++;
        workingTxt=fixed;
      }else{
        checks.push({
          id:'https_origin',
          code:'ERR-CFG-HTTPS',
          status:'action_needed',
          title:'Địa chỉ đồng bộ HTTPS',
          detail:'Cần chuẩn hoá lại địa chỉ đồng bộ HTTPS cho Codex Mobile và tiện ích mở rộng.',
        });
      }
    }
    if(workingTxt!==null){
      const healedPluginTxt=await healBundledBrowserPluginPaths(workingTxt,dir);
      if(healedPluginTxt!==workingTxt){
        if(autoFix && await atomicWriteText(cfg,healedPluginTxt).then(()=>true,()=>false)){
          fixedBrowserPluginCount++;
        }else{
          checks.push({
            id:'browser_plugin_path',
            code:'ERR-BROWSER-PLUGIN',
            status:'action_needed',
            title:'Tiện ích trình duyệt (@Browser)',
            detail:'Cần đồng bộ lại đường dẫn tiện ích trình duyệt theo bản Codex mới.',
          });
        }
      }
    }
  }
  if(fixedDuplicateTomlCount>0){
    actionsTaken.push('Đã chuẩn hoá các mục thiết lập bị trùng trong tệp cấu hình Codex.');
    checks.push({
      id:'toml_duplicate_key',
      code:'ERR-CFG-UNSYNCED',
      status:'auto_fixed',
      title:'Cấu trúc tệp thiết lập Codex',
      detail:'Đã tự động làm sạch các mục cấu hình bị trùng khoá.',
    });
  }
  if(fixedHttpsCount>0){
    actionsTaken.push('Đã chuẩn hoá địa chỉ đồng bộ HTTPS cho Codex.');
    checks.push({
      id:'https_origin',
      code:'ERR-CFG-HTTPS',
      status:'auto_fixed',
      title:'Địa chỉ đồng bộ HTTPS',
      detail:'Đã tự động khôi phục kết nối chuẩn cho Codex Mobile, Dot và tiện ích mở rộng.',
    });
  }
  if(fixedBrowserPluginCount>0){
    actionsTaken.push('Đã đồng bộ tiện ích trình duyệt (@Browser).');
    checks.push({
      id:'browser_plugin_path',
      code:'ERR-BROWSER-PLUGIN',
      status:'auto_fixed',
      title:'Tiện ích trình duyệt (@Browser)',
      detail:'Đã đồng bộ đường dẫn tiện ích trình duyệt khớp bản Codex hiện tại.',
    });
  }

  const signals=await scanRecentSessionSignals(codexRoot,orcaHomes);
  if(signals.projectOverrides.length>0){
    const cleaned=autoFix && !intentionallyOff?await cleanProjectConfigOverrides(signals.projectOverrides):0;
    if(cleaned>0){
      actionsTaken.push(`Đã gỡ thiết lập xung đột trong ${cleaned} thư mục dự án.`);
      checks.push({
        id:'project_override',
        code:'ERR-CFG-PROJECT',
        status:'auto_fixed',
        title:'Thiết lập riêng trong thư mục dự án',
        detail:`Đã tự động đồng bộ lại ${cleaned} tệp thiết lập dự án bị xung đột.`,
      });
    }
    if(cleaned<signals.projectOverrides.length){
      checks.push({
        id:'project_override',
        code:'ERR-CFG-PROJECT',
        status:'warning',
        title:'Thiết lập riêng trong thư mục dự án',
        detail:`Phát hiện ${signals.projectOverrides.length-cleaned} dự án có thiết lập riêng gây xung đột kết nối.`,
      });
    }
  }

  let [v4Probe,v6Probe]=await probeLoopbacks(fetcher,port);

  if(intentionallyOff){
    const stillRouted=await anyRoutedConfig(allCodexDirs,port);
    if(stillRouted){
      if(autoFix){
        snap=await proxy.disconnect();
        if(await anyRoutedConfig(allCodexDirs,port))throw Error('Chưa khôi phục được thiết lập mặc định cho các hồ sơ Codex.');
        actionsTaken.push('Đã khôi phục kết nối mặc định theo lựa chọn tạm ngừng cung cấp token.');
        checks.push({
          id:'proxy_port',
          code:'ERR-CFG-DEGRADED',
          status:'auto_fixed',
          title:'Trạng thái ngừng cung cấp token',
          detail:'Đã tự động trả thiết lập về mặc định.',
        });
      }else{
        checks.push({
          id:'proxy_port',
          code:'ERR-CFG-DEGRADED',
          status:'action_needed',
          title:'Thiết lập kết nối khi tạm dừng dịch vụ',
          detail:'Dịch vụ đang tạm dừng nhưng thiết lập Codex chưa trở về mặc định.',
        });
      }
    }else{
      checks.push({
        id:'proxy_port',
        code:null,
        status:'ok',
        title:'Trạng thái cung cấp token',
        detail:'Đang tạm ngừng cung cấp token theo lựa chọn của bạn.',
      });
    }
  }else{
    const needsRestart=!v4Probe.ok || !snap.daemonHealthy || !snap.configSynced || signals.saw502 || signals.sawReasoningContext;
    if(needsRestart){
      const reasonCode=!v4Probe.ok || !snap.daemonHealthy?'ERR-CONN-8787':(!snap.configSynced?'ERR-CFG-UNSYNCED':(signals.saw502?'ERR-NET-502':'ERR-REASONING-CTX'));
      if(autoFix){
        try{
          const desiredTarget=await repairTarget(snap,isVerifiedAdmin);
          snap=await proxy.setProxyTarget(desiredTarget);
          [v4Probe,v6Probe]=await probeLoopbacks(fetcher,port);
          if(v4Probe.ok && snap.daemonHealthy && snap.configSynced){
            actionsTaken.push('Đã khởi động lại dịch vụ nền và đồng bộ lại thiết lập kết nối.');
            checks.push({
              id:'proxy_port',
              code:reasonCode,
              status:'auto_fixed',
              title:'Dịch vụ kết nối nền',
              detail:'Đã tự động làm mới kết nối và đồng bộ lại thiết lập Codex.',
            });
          }else{
            checks.push({
              id:'proxy_port',
              code:reasonCode,
              status:'action_needed',
              title:'Dịch vụ kết nối nền',
              detail:snap.lastError||'Chưa khởi động lại được dịch vụ kết nối. Vui lòng kiểm tra phần mềm bảo mật hoặc tường lửa.',
            });
          }
        }catch(err){
          checks.push({
            id:'proxy_port',
            code:reasonCode,
            status:'action_needed',
            title:'Dịch vụ kết nối nền',
            detail:err?.message||'Không thể tự khởi động lại dịch vụ kết nối.',
          });
        }
      }else{
        checks.push({
          id:'proxy_port',
          code:reasonCode,
          status:'action_needed',
          title:'Dịch vụ kết nối nền',
          detail:!v4Probe.ok?'Dịch vụ kết nối nền chưa phản hồi.':(!snap.configSynced?'Thiết lập Codex chưa đồng bộ với ứng dụng.':'Phát hiện gián đoạn mạng tạm thời trong phiên gần nhất.'),
        });
      }
    }else{
      checks.push({
        id:'proxy_port',
        code:null,
        status:'ok',
        title:'Dịch vụ kết nối nền',
        detail:'Đang hoạt động ổn định.',
      });
    }
    if(v4Probe.ok && !v6Probe.ok){
      checks.push({
        id:'ipv6_loopback',
        code:'ERR-CONN-IPV6',
        status:'warning',
        title:'Giao thức mạng nội bộ IPv6',
        detail:'Nhánh IPv4 hoạt động bình thường; nhánh IPv6 chưa kích hoạt trên hệ thống này.',
      });
    }
  }

  const authInfo=await inspectAuthJson(codexRoot);
  if(!authInfo.present || authInfo.expired){
    checks.push({
      id:'codex_auth',
      code:'ERR-AUTH-MISSING',
      status:'action_needed',
      title:'Phiên đăng nhập trong Codex',
      detail:authInfo.expired
        ? 'Phiên đăng nhập trong Codex đã hết hạn. Vui lòng mở Codex và đăng nhập lại.'
        : 'Chưa đăng nhập tài khoản trong ứng dụng Codex.',
    });
  }else{
    checks.push({
      id:'codex_auth',
      code:null,
      status:'ok',
      title:'Phiên đăng nhập trong Codex',
      detail:'Đã đăng nhập hợp lệ trên máy.',
    });
  }

  const modelCache=await inspectModelsCache(codexRoot);
  if((modelCache.corrupted || modelCache.missingAstra) && !intentionallyOff){
    if(autoFix && snap.daemonHealthy && v4Probe.ok && authInfo.present && !authInfo.expired && await refreshCodexModelsCache({codexRoot,port,fetcher})){
      actionsTaken.push('Đã làm mới danh sách mô hình (GPT-6.3 Astra).');
      checks.push({
        id:'models_cache',
        code:'ERR-MODEL-HIDDEN',
        status:'auto_fixed',
        title:'Danh sách mô hình (GPT-6.3 Astra)',
        detail:'Đã cập nhật danh sách mô hình mới nhất. Vui lòng khởi động lại Codex nếu đang mở.',
      });
    }else{
      checks.push({
        id:'models_cache',
        code:'ERR-MODEL-HIDDEN',
        status:'warning',
        title:'Danh sách mô hình (GPT-6.3 Astra)',
        detail:'Danh sách mô hình lưu đệm trên máy chưa có bản GPT-6.3 Astra mới nhất.',
      });
    }
  }else{
    checks.push({
      id:'models_cache',
      code:null,
      status:'ok',
      title:'Danh sách mô hình Codex',
      detail:'Sẵn sàng hiển thị các mô hình mới nhất.',
    });
  }

  const ma=await proxy.getMultiAgentSettings();
  const specs=ma.recommended && ma.cpuCores && ma.ramGb?ma:detectMachineHardwareSpecs();
  const safeHardLimit=Math.max(8,Math.min(specs.ramGb*2,specs.recommended*2));
  if(ma.enabled && ma.mode==='custom' && ma.maxThreads>safeHardLimit){
    const tuned=autoFix?await proxy.setMultiAgentSettings({mode:'auto'}).catch(()=>null):null;
    if(tuned?.mode==='auto' && tuned.maxThreads===specs.recommended){
      snap={...snap,multiAgent:tuned};
      actionsTaken.push(`Đã cân chỉnh số tác nhân về mức khuyên dùng (${specs.recommended}).`);
      checks.push({
        id:'multi_agent',
        code:'ERR-AGENT-OVERLOAD',
        status:'auto_fixed',
        title:'Cân tải Đa tác nhân (Multi-Agent)',
        detail:`Đã tự điều chỉnh về ${specs.recommended} tác nhân phù hợp dung lượng ${specs.ramGb} GB RAM.`,
      });
    }else{
      checks.push({
        id:'multi_agent',
        code:'ERR-AGENT-OVERLOAD',
        status:'warning',
        title:'Cân tải Đa tác nhân (Multi-Agent)',
        detail:`Đang đặt ${ma.maxThreads} tác nhân, cao hơn mức khuyến nghị cho máy ${specs.ramGb} GB RAM (${specs.recommended}).`,
      });
    }
  }else{
    checks.push({
      id:'multi_agent',
      code:null,
      status:'ok',
      title:'Đa tác nhân (Multi-Agent)',
      detail:ma.enabled?`Đang bật tối đa ${ma.maxThreads} tác nhân phù hợp cấu hình máy.`:'Đang tắt theo lựa chọn của bạn.',
    });
  }

  if(snap.proxyTarget!=='local'){
    const srvProbe=await probeUrlJson(fetcher,new URL('/health',origin).href,3500);
    if(!srvProbe.ok){
      checks.push({
        id:'server_reachability',
        code:'ERR-SERVER-UNREACHABLE',
        status:'warning',
        title:'Kết nối máy chủ dịch vụ',
        detail:'Chưa kết nối được tới máy chủ dịch vụ. Vui lòng kiểm tra mạng Internet hoặc DNS.',
      });
    }else if(!hasFreshBalance(snap)){
      checks.push({
        id:'token_balance',
        code:'ERR-PAY-SYNC',
        status:'warning',
        title:'Đồng bộ số dư token',
        detail:'Chưa xác nhận được số dư mới nhất từ máy chủ. Vui lòng thử lại sau ít giây.',
      });
    }else{
      const exhausted=!snap.unlimited && snap.balance===0 && !intentionallyOff;
      if(exhausted){
        checks.push({
          id:'token_balance',
          code:'ERR-TOKEN-EXHAUSTED',
          status:'warning',
          title:'Số dư token tài khoản',
          detail:'Số dư token hiện tại đã hết. Vui lòng nạp thêm token để tiếp tục sử dụng.',
        });
      }else{
        checks.push({
          id:'token_balance',
          code:null,
          status:'ok',
          title:'Đồng bộ máy chủ & Số dư token',
          detail:snap.unlimited
            ? 'Đã đồng bộ với máy chủ · Quyền sử dụng: Vô hạn.'
            : `Đã đồng bộ số dư mới nhất (${Number.isSafeInteger(snap.balance)?snap.balance.toLocaleString('vi-VN'):'—'} token).`,
        });
      }
    }
  }else{
    checks.push({
      id:'token_balance',
      code:null,
      status:'ok',
      title:'Chế độ kết nối nội bộ',
      detail:'Đang hoạt động ở chế độ nội bộ trên máy.',
    });
  }

  if(userDataDir){
    const cleanedUpd=autoFix?await cleanStaleUpdateCache(userDataDir):0;
    if(cleanedUpd>0){
      actionsTaken.push(`Đã dọn ${cleanedUpd} tệp cập nhật tạm.`);
      checks.push({
        id:'update_cache',
        code:'ERR-UPD-STUCK',
        status:'auto_fixed',
        title:'Bộ đệm cập nhật ứng dụng',
        detail:`Đã tự động xoá ${cleanedUpd} tệp cập nhật tạm bị gián đoạn.`,
      });
    }
  }
  if(signals.sawBackendChanged){
    checks.push({
      id:'session_backend_changed',
      code:'ERR-BACKEND-CHANGED',
      status:'info',
      title:'Lưu ý đoạn hội thoại cũ',
      detail:'Nếu đoạn hội thoại cũ yêu cầu làm mới phiên, hãy bấm dấu + mở Trò chuyện mới trong Codex.',
    });
  }
  if(signals.sawContextWindow){
    checks.push({
      id:'session_context_full',
      code:'ERR-CTX-WINDOW',
      status:'info',
      title:'Lưu ý hội thoại dài',
      detail:'Một đoạn hội thoại gần đây đã đầy bộ nhớ ngữ cảnh. Hãy mở Trò chuyện mới cho yêu cầu tiếp theo.',
    });
  }

  const fixedCount=checks.filter(c=>c.status==='auto_fixed').length;
  const issueCount=checks.filter(c=>c.status==='action_needed' || c.status==='warning').length;
  const okCount=checks.filter(c=>c.status==='ok').length;

  let reportCode='LOCAL-'+randomBytes(3).toString('hex').toUpperCase();
  let uploaded=false;
  if(uploadReport){
    try{
      const severity={action_needed:'CRITICAL',warning:'WARNING',auto_fixed:'OK',info:'INFO'};
      const payload={
        generatedAt:new Date().toISOString(),
        appVersion,
        device:{
          deviceCode:validDeviceCode(snap.deviceCode)?snap.deviceCode:null,
          platform:process.platform,
          arch:process.arch,
          osRelease:os.release(),
        },
        checks:checks.map(({id,code,status})=>({id,code,status})),
        autoFindings:checks.filter(c=>c.code).map(({code,status,title})=>({
          code,severity:severity[status],detail:title,
        })),
      };
      const res=await fetcher(new URL('/api/device/diagnostic',origin),{
        method:'POST',
        redirect:'error',
        cache:'no-store',
        headers:{Origin:origin,'Content-Type':'application/json'},
        body:JSON.stringify(payload),
        signal:AbortSignal.timeout(8000),
      });
      if(res.ok){
        const out=await res.json().catch(()=>null);
        if(out?.ok===true && typeof out.reportCode==='string' && /^CD-[A-Z0-9]{4,12}$/.test(out.reportCode)){
          reportCode=out.reportCode;
          uploaded=true;
        }
      }
    }catch{}
  }

  const firstPending=checks.find(c=>c.status==='action_needed' || c.status==='warning');
  let summaryText='';
  if(fixedCount>0 && issueCount===0){
    summaryText='Đã tự động quét và khắc phục xong sự cố kết nối. Mọi dịch vụ hiện hoạt động ổn định.';
  }else if(fixedCount>0 && issueCount>0){
    summaryText=firstPending?.detail || 'Đã tự động đồng bộ kết nối. Vui lòng khởi động lại Codex nếu vẫn gặp thông báo cũ.';
  }else if(issueCount===0){
    summaryText='Kết nối và dịch vụ ứng dụng đang hoạt động ổn định, không phát hiện lỗi.';
  }else{
    summaryText=firstPending?.detail || 'Vui lòng kiểm tra lại kết nối mạng hoặc trạng thái đăng nhập trong Codex.';
  }

  return {
    ok:issueCount===0,
    checkedAt:new Date().toISOString(),
    reportCode,
    uploaded,
    okCount,
    fixedCount,
    issueCount,
    summaryText,
    actionsTaken,
    checks,
    snapshot:snap,
  };
}

async function runRepairAction(action,{
  proxy,
  isVerifiedAdmin,
  origin='https://huynhhao.site',
  port=8787,
  homeDir=os.homedir(),
  userDataDir=null,
  fetcher=fetch,
  resetUiPreferences=null,
  resetUpdateChannel=null,
}={}){
  const codexRoot=path.join(homeDir,'.codex');
  if(action==='auto_fix_all'){
    return runDiagnosticAndAutoFix({proxy,isVerifiedAdmin,origin,port,homeDir,userDataDir,fetcher,autoFix:true});
  }
  if(action==='restart_proxy' || action==='resync_config'){
    const cur=await proxy.inspect();
    if(cur.autoConnect===false){
      if(action==='restart_proxy')return {ok:false,message:'Bạn đang chọn tạm ngừng cung cấp token. Hãy bật lại trước khi làm mới kết nối.',snapshot:cur};
      const snap=await proxy.disconnect();
      const homes=[codexRoot,...await discoverOrcaHomes(homeDir,codexRoot)];
      if(await anyRoutedConfig(homes,port))return {ok:false,message:'Chưa khôi phục được thiết lập mặc định cho tất cả hồ sơ Codex.',snapshot:snap};
      return {ok:true,message:'Đã khôi phục thiết lập kết nối mặc định của Codex.',snapshot:snap};
    }
    const target=await repairTarget(cur,isVerifiedAdmin);
    const snap=await proxy.setProxyTarget(target);
    if(!snap.daemonHealthy || !snap.configSynced || !(await probeLoopbacks(fetcher,port))[0].ok){
      return {ok:false,message:'Chưa xác nhận được trạng thái kết nối và thiết lập Codex.',snapshot:snap};
    }
    return {
      ok:true,
      message:action==='restart_proxy'
        ? 'Đã khởi động lại dịch vụ nền và làm mới kết nối mạng.'
        : 'Đã đồng bộ lại thiết lập kết nối chuẩn cho Codex.',
      snapshot:snap,
    };
  }
  if(action==='clean_project_overrides'){
    const signals=await scanRecentSessionSignals(codexRoot,await discoverOrcaHomes(homeDir,codexRoot));
    const cleaned=await cleanProjectConfigOverrides(signals.projectOverrides);
    if(cleaned<signals.projectOverrides.length)return {ok:false,message:'Chưa thể sao lưu và đồng bộ hết tệp thiết lập dự án.',snapshot:await proxy.inspect()};
    return {
      ok:true,
      message:cleaned>0
        ? `Đã đồng bộ lại ${cleaned} thư mục dự án bị xung đột thiết lập.`
        : 'Không phát hiện thư mục dự án nào gây xung đột thiết lập.',
      snapshot:await proxy.inspect(),
    };
  }
  if(action==='refresh_models'){
    const snapshot=await proxy.inspect();
    const auth=await inspectAuthJson(codexRoot);
    const ok=snapshot.autoConnect!==false && snapshot.daemonHealthy===true && auth.present && !auth.expired &&
      (await probeLoopbacks(fetcher,port))[0].ok && await refreshCodexModelsCache({codexRoot,port,fetcher});
    return {ok,snapshot,message:ok?'Đã cập nhật danh sách mô hình mới có GPT-6.3 Astra.':'Chưa thể cập nhật danh sách mô hình. Hãy kiểm tra kết nối và đăng nhập Codex.'};
  }
  if(action==='tune_multi_agent'){
    const tuned=await proxy.setMultiAgentSettings({mode:'auto'});
    const snapshot=await proxy.inspect();
    const ok=tuned?.mode==='auto' && tuned.maxThreads===tuned.recommended;
    return {ok,snapshot,message:ok?`Đã đưa Đa tác nhân về mức khuyên dùng (${tuned.maxThreads} tác nhân).`:'Chưa thể cân chỉnh Đa tác nhân.'};
  }
  if(action==='sync_balance'){
    const snap=await proxy.inspect({force:true});
    if(!hasFreshBalance(snap))return {ok:false,code:'ERR-PAY-SYNC',message:'Chưa lấy được số dư mới nhất từ máy chủ. Hãy kiểm tra kết nối và thử lại.',snapshot:snap};
    return {
      ok:true,
      message:snap.unlimited
        ? 'Đã đồng bộ với máy chủ · Quyền sử dụng: Vô hạn.'
        : `Đã đồng bộ số dư · Hiện có: ${snap.balance.toLocaleString('vi-VN')} token.`,
      snapshot:snap,
    };
  }
  if(action==='clean_update_cache'){
    const removed=await cleanStaleUpdateCache(userDataDir);
    return {
      ok:true,
      message:removed>0?`Đã dọn ${removed} tệp cập nhật tạm.`:'Bộ đệm cập nhật đã sạch.',
      snapshot:await proxy.inspect(),
    };
  }
  if(action==='factory_reset'){
    await cleanStaleUpdateCache(userDataDir);
    if(typeof resetUiPreferences==='function')await resetUiPreferences();
    if(typeof resetUpdateChannel==='function')await resetUpdateChannel();
    await proxy.resetLocalSettings();
    const snap=await proxy.inspect({force:true});
    return {
      ok:true,
      message:'Đã khôi phục cài đặt mặc định của ứng dụng. Số dư token của máy vẫn được giữ an toàn.',
      snapshot:snap,
    };
  }
  throw Error('Thao tác không hợp lệ.');
}

async function readAdminAlgorithmConfig(){
  throw Error('Chức năng này không khả dụng trên bản công khai.');
}

async function writeAdminAlgorithmConfig(){
  throw Error('Chức năng này không khả dụng trên bản công khai.');
}

module.exports={
  ERROR_CATALOG,
  runDiagnosticAndAutoFix,
  runRepairAction,
  readAdminAlgorithmConfig,
  writeAdminAlgorithmConfig,
};
