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
    title:'Cổng kết nối nội bộ 127.0.0.1:8787 đang tắt',
    symptom:'Codex báo ECONNREFUSED 127.0.0.1:8787 hoặc không gửi được tin nhắn.',
    cause:'Tiến trình nền bị hệ điều hành tắt, phần mềm diệt virus chặn, hoặc vừa khởi động máy chưa kịp mở cổng.',
    fixSummary:'Khởi động lại tiến trình cổng 127.0.0.1:8787 và kiểm tra lại kết nối.',
    autoFixable:true,
    fixAction:'restart_proxy',
  },
  {
    code:'ERR-CONN-IPV6',
    group:'connection',
    groupLabel:'Kết nối',
    severity:'warning',
    title:'Lệch cổng kết nối IPv6 [::1]:8787',
    symptom:'Có lúc gửi được chat, có lúc báo lỗi kết nối ngẫu nhiên trên một số bản Codex.',
    cause:'Máy gọi qua địa chỉ localhost dạng IPv6 ([::1]) nhưng cầu nối nền mới chỉ mở nhánh IPv4.',
    fixSummary:'Làm mới lại tiến trình cổng 8787 để mở đồng thời cả IPv4 và IPv6.',
    autoFixable:true,
    fixAction:'restart_proxy',
  },
  {
    code:'ERR-NET-502',
    group:'connection',
    groupLabel:'Kết nối',
    severity:'error',
    title:'Lỗi 502 Bad Gateway sau khi gập máy hoặc đổi mạng Wi-Fi',
    symptom:'Codex hiện thông báo "unexpected status 502 Bad Gateway: Upstream request failed".',
    cause:'Sau khi máy tính thức dậy từ chế độ ngủ (Sleep) hoặc chuyển sang mạng Wi-Fi mới, kết nối mạng cũ bị kẹt.',
    fixSummary:'Xả sạch kết nối mạng cũ bị kẹt và khởi động lại cầu nối 127.0.0.1:8787.',
    autoFixable:true,
    fixAction:'restart_proxy',
  },
  {
    code:'ERR-ORIGIN-403',
    group:'connection',
    groupLabel:'Kết nối',
    severity:'error',
    title:'Lệch phiên đồng bộ giữa App và cổng nền (HTTP 403)',
    symptom:'Đã mở App nhưng trạng thái vẫn ở chế độ chờ hoặc chưa nhận gói token mới.',
    cause:'Tệp kết nối nền cũ trên máy chưa cập nhật theo tên miền máy chủ mới nhất.',
    fixSummary:'Tải lại bộ kết nối mới nhất từ máy chủ và đồng bộ lại phiên thiết bị.',
    autoFixable:true,
    fixAction:'restart_proxy',
  },
  {
    code:'ERR-SERVER-UNREACHABLE',
    group:'connection',
    groupLabel:'Kết nối',
    severity:'warning',
    title:'Chưa kết nối được tới máy chủ huynhhao.site',
    symptom:'Không kiểm tra được số dư mới hoặc không tải được bản cập nhật.',
    cause:'Mạng Internet bị ngắt, Wi-Fi yêu cầu đăng nhập trang chào (captive portal), hoặc DNS nhà mạng chặn tạm thời.',
    fixSummary:'Kiểm tra lại kết nối Internet / đổi DNS 1.1.1.1 hoặc 8.8.8.8 rồi bấm Quét & Tự sửa.',
    autoFixable:true,
    fixAction:'sync_balance',
  },
  {
    code:'ERR-CFG-UNSYNCED',
    group:'config',
    groupLabel:'Cấu hình Codex',
    severity:'error',
    title:'Cấu hình Codex (config.toml) chưa trỏ qua cổng bảo vệ',
    symptom:'Dùng Codex thấy thanh hạn mức 5 giờ / 1 tuần của ChatGPT bị tụt nhanh bất thường.',
    cause:'Tệp ~/.codex/config.toml (hoặc hồ sơ Orca) bị phần mềm khác ghi đè hoặc bị xoá mất dòng kết nối.',
    fixSummary:'Sao lưu tệp hiện tại và ghi lại cấu hình chuẩn cho toàn bộ hồ sơ Codex trên máy.',
    autoFixable:true,
    fixAction:'resync_config',
  },
  {
    code:'ERR-CFG-DEGRADED',
    group:'config',
    groupLabel:'Cấu hình Codex',
    severity:'error',
    title:'Đang tạm ngừng cung cấp token nhưng config.toml vẫn trỏ vào cổng 8787',
    symptom:'Đã tắt Proxy nhưng mở Codex lại báo không kết nối được mạng.',
    cause:'Tệp config.toml chưa được trả về mặc định khi tiến trình nền dừng đột ngột.',
    fixSummary:'Trả tệp config.toml về trạng thái kết nối trực tiếp OpenAI nguyên bản.',
    autoFixable:true,
    fixAction:'resync_config',
  },
  {
    code:'ERR-CFG-HTTPS',
    group:'config',
    groupLabel:'Cấu hình Codex',
    severity:'error',
    title:'Lỗi chatgpt_base_url làm ngắt Codex Mobile, Dot, @Browser hoặc báo lỗi HTTPS origin',
    symptom:'Codex báo "workspace backend must use an HTTPS origin", bản Mobile không tìm thấy máy, hoặc Dot / Apps MCP bị ngắt.',
    cause:'Dòng chatgpt_base_url trong tệp config.toml bị trỏ sai tên miền hoặc dùng http:// thay vì https://chatgpt.com/backend-api/.',
    fixSummary:'Tự động chuẩn hoá chatgpt_base_url về https://chatgpt.com/backend-api/ (vẫn giữ nguyên bảo vệ hạn mức qua cổng 8787).',
    autoFixable:true,
    fixAction:'resync_config',
  },
  {
    code:'ERR-BROWSER-PLUGIN',
    group:'config',
    groupLabel:'Cấu hình Codex',
    severity:'warning',
    title:'Đường dẫn plugin trình duyệt (@Browser / Chrome) trong config.toml bị cũ sau khi Codex cập nhật',
    symptom:'Gọi @Browser hoặc điều khiển trình duyệt trong Codex báo "Cannot find module .../browser/.../browser-service.mjs".',
    cause:'Tệp config.toml còn lưu đường dẫn phiên bản plugin trình duyệt cũ đã bị Codex xoá khi tự cập nhật.',
    fixSummary:'Tự động cập nhật NODE_REPL_TRUSTED_SERVICES khớp đúng phiên bản plugin trình duyệt hiện có trên máy.',
    autoFixable:true,
    fixAction:'auto_fix_all',
  },
  {
    code:'ERR-CFG-PROJECT',
    group:'config',
    groupLabel:'Cấu hình Codex',
    severity:'warning',
    title:'Thư mục dự án có cấu hình .codex/config.toml riêng đè lên cấu hình chung',
    symptom:'Các dự án khác dùng bình thường nhưng cứ mở riêng 1 thư mục dự án là bị lỗi hoặc tụt hạn mức.',
    cause:'Bên trong thư mục dự án đó có tệp .codex/config.toml riêng ghi đè nhà cung cấp mô hình.',
    fixSummary:'Tự động gỡ dòng ghi đè xung đột trong .codex/config.toml của dự án (có giữ bản sao lưu).',
    autoFixable:true,
    fixAction:'clean_project_overrides',
  },
  {
    code:'ERR-BACKEND-CHANGED',
    group:'config',
    groupLabel:'Cấu hình Codex',
    severity:'info',
    title:'Lỗi "ChatGPT backend changed; start a new thread"',
    symptom:'Gõ tiếp vào đoạn chat cũ thì Codex báo "ChatGPT backend changed; start a new thread before sending more content".',
    cause:'Đoạn chat đó được mở từ trước khi bạn bật hoặc đổi chế độ kết nối nên vẫn giữ phiên máy chủ cũ.',
    fixSummary:'Bấm nút dấu + (Trò chuyện mới / New thread) trong Codex Desktop để bắt đầu luồng mới.',
    autoFixable:false,
    fixAction:null,
  },
  {
    code:'ERR-AUTH-MISSING',
    group:'model',
    groupLabel:'Tài khoản & Mô hình',
    severity:'warning',
    title:'Chưa đăng nhập tài khoản ChatGPT trong Codex hoặc phiên đã hết hạn',
    symptom:'Codex báo 401 Unauthorized hoặc mục Tổng quan hiện "Chưa đăng nhập Codex".',
    cause:'Bạn chưa đăng nhập tài khoản ChatGPT vào ứng dụng Codex Desktop, hoặc phiên đăng nhập lâu ngày đã hết hạn.',
    fixSummary:'Mở ứng dụng Codex Desktop và đăng nhập lại tài khoản ChatGPT của bạn (App không thu mật khẩu).',
    autoFixable:false,
    fixAction:null,
  },
  {
    code:'ERR-MODEL-HIDDEN',
    group:'model',
    groupLabel:'Tài khoản & Mô hình',
    severity:'warning',
    title:'Không thấy mô hình GPT-6.3 Astra trong danh sách chọn của Codex',
    symptom:'Mở menu chọn model trong Codex Desktop chỉ thấy các model cũ, không thấy GPT-6.3 Astra.',
    cause:'Bộ nhớ đệm danh sách mô hình (models_cache.json) của Codex lưu bản cũ từ trước khi kết nối.',
    fixSummary:'Xoá bộ nhớ đệm model cũ và nạp lại danh sách mô hình mới nhất, sau đó tắt mở lại Codex Desktop.',
    autoFixable:true,
    fixAction:'refresh_models',
  },
  {
    code:'ERR-CTX-WINDOW',
    group:'model',
    groupLabel:'Tài khoản & Mô hình',
    severity:'info',
    title:'Đầy bộ nhớ cuộc trò chuyện ("ran out of room in the model\'s context window")',
    symptom:'Đoạn chat kéo dài nhiều giờ báo lỗi đầy context window và không trả lời tiếp được.',
    cause:'Tổng lượng chữ và tệp đính kèm trong cùng 1 cuộc hội thoại đã vượt giới hạn bộ nhớ tối đa của mô hình AI.',
    fixSummary:'Bấm dấu + mở Trò chuyện mới (New thread) trong Codex và chia nhỏ yêu cầu theo từng phần.',
    autoFixable:false,
    fixAction:null,
  },
  {
    code:'ERR-REASONING-CTX',
    group:'model',
    groupLabel:'Tài khoản & Mô hình',
    severity:'warning',
    title:'Lỗi tham số suy luận ("requires reasoning.context to be all_turns")',
    symptom:'Codex dừng trả lời kèm thông báo lỗi reasoning.context phải là all_turns.',
    cause:'Bản kết nối nền trên máy đã cũ so với định dạng suy luận mới của Codex.',
    fixSummary:'Đồng bộ lại bộ kết nối mới nhất trên cổng 8787 và tạo Trò chuyện mới.',
    autoFixable:true,
    fixAction:'restart_proxy',
  },
  {
    code:'ERR-AGENT-OVERLOAD',
    group:'model',
    groupLabel:'Tài khoản & Mô hình',
    severity:'warning',
    title:'Số tác nhân con Multi-Agent đặt vượt quá sức chịu tải RAM của máy',
    symptom:'Khi chạy tác vụ lớn gọi nhiều tác nhân cùng lúc, máy bị đơ, quạt kêu to hoặc tự ngắt task thứ 4–5.',
    cause:'Mỗi tác nhân con của Codex tiêu tốn thêm RAM và CPU trên máy tính; đặt số lượng quá cao làm tràn bộ nhớ.',
    fixSummary:'Đưa số tác nhân Multi-Agent về mức Tự động khuyên dùng theo đúng dung lượng RAM của máy.',
    autoFixable:true,
    fixAction:'tune_multi_agent',
  },
  {
    code:'ERR-PAY-SYNC',
    group:'billing',
    groupLabel:'Số dư & Thanh toán',
    severity:'warning',
    title:'Đã chuyển khoản mua token nhưng trên App chưa cộng số dư mới',
    symptom:'Quét mã VietQR chuyển khoản thành công trên web nhưng mở App vẫn thấy số dư cũ.',
    cause:'Phiên thiết bị trên máy chưa kịp làm mới lại với máy chủ, hoặc lúc mua dán nhầm mã TB-... của máy khác.',
    fixSummary:'Bấm Đồng bộ lại số dư để nhận ngay gói token mới mua; nếu vẫn bằng 0 hãy kiểm tra mã TB-... trên hoá đơn.',
    autoFixable:true,
    fixAction:'sync_balance',
  },
  {
    code:'ERR-TOKEN-EXHAUSTED',
    group:'billing',
    groupLabel:'Số dư & Thanh toán',
    severity:'warning',
    title:'Đã dùng hết số dư token (Lá chắn tự động chặn để bảo vệ hạn mức gốc)',
    symptom:'Codex dừng và thông báo gói dùng thử 500M hoặc số dư token đã hết (HTTP 403).',
    cause:'Hệ thống chủ động khoá luồng khi hết token để không âm thầm làm tụt thanh hạn mức ChatGPT gốc của bạn.',
    fixSummary:'Bấm "Mua token" để nạp thêm, hoặc bấm "Ngừng cung cấp token" nếu muốn quay về dùng trực tiếp ChatGPT gốc.',
    autoFixable:false,
    fixAction:null,
  },
  {
    code:'ERR-UPD-STUCK',
    group:'system',
    groupLabel:'Cài đặt & Hệ thống',
    severity:'warning',
    title:'Bản cập nhật tải dở bị kẹt hoặc trình duyệt / Windows cảnh báo khi cài',
    symptom:'Bấm cập nhật báo lỗi tệp tạm, hoặc Windows hiện bảng xanh SmartScreen khi mở bộ cài mới.',
    cause:'Mạng chập chờn làm hỏng tệp cập nhật tải dở; hoặc Windows cảnh báo mặc định với bộ cài mới phát hành (không phải virus).',
    fixSummary:'Dọn sạch thư mục đệm cập nhật bị kẹt và kiểm tra lại bản mới (với bảng Windows bấm More info → Run anyway).',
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

// Limit edits to simple root settings. Stop before tables and multiline strings.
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
    (line,prefix,quote)=>prefix+quote+base+quote));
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
    // Broken HTTPS settings do not change where openai_base_url routes requests.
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
    }catch{ /* Report any unresolved files to the caller. */ }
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
  appVersion='0.4.1',
}={}){
  const codexRoot=path.join(homeDir,'.codex');
  const checks=[];
  const actionsTaken=[];

  let snap=await proxy.inspect({force:true});
  const intentionallyOff=snap.autoConnect===false;

  // 1. Hardware Device ID check
  if(validDeviceCode(snap.deviceCode)){
    checks.push({
      id:'hardware_id',
      code:null,
      status:'ok',
      title:'Mã định danh thiết bị',
      detail:`Đã xác minh mã thiết bị ${snap.deviceCode}.`,
    });
  }else{
    checks.push({
      id:'hardware_id',
      code:'ERR-ORIGIN-403',
      status:'warning',
      title:'Mã định danh thiết bị',
      detail:'Chưa đọc được mã TB-... của máy. Hãy khởi động lại cổng kết nối để cấp lại.',
    });
  }

  // 2. HTTPS chatgpt_base_url & bundled browser plugin path check & auto-fix across primary + Orca homes
  const orcaHomes=await discoverOrcaHomes(homeDir,codexRoot);
  const allCodexDirs=[codexRoot,...orcaHomes];
  let fixedHttpsCount=0;
  let fixedBrowserPluginCount=0;
  for(const dir of allCodexDirs){
    const cfg=path.join(dir,'config.toml');
    const st=await safeLstat(cfg);
    if(!st?.isFile() || st.size>1048576 || !(await safeLstat(dir))?.isDirectory())continue;
    const txt=await fs.readFile(cfg,'utf8').catch(()=>null);
    let workingTxt=txt;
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
          title:'Địa chỉ HTTPS trong config.toml',
          detail:`Cần chuẩn hoá chatgpt_base_url về https://chatgpt.com/backend-api/ tại ${cfg}.`,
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
            title:'Đường dẫn plugin trình duyệt (@Browser)',
            detail:`Cần cập nhật NODE_REPL_TRUSTED_SERVICES trong ${cfg} theo phiên bản Codex mới.`,
          });
        }
      }
    }
  }
  if(fixedHttpsCount>0){
    actionsTaken.push(`Đã chuẩn hoá chatgpt_base_url về https://chatgpt.com/backend-api/ cho ${fixedHttpsCount} tệp config.toml.`);
    checks.push({
      id:'https_origin',
      code:'ERR-CFG-HTTPS',
      status:'auto_fixed',
      title:'Địa chỉ HTTPS trong config.toml',
      detail:`Đã tự động khôi phục kết nối chuẩn cho Codex Mobile, Dot và Apps MCP (${fixedHttpsCount} tệp).`,
    });
  }
  if(fixedBrowserPluginCount>0){
    actionsTaken.push(`Đã đồng bộ đường dẫn plugin trình duyệt (@Browser) cho ${fixedBrowserPluginCount} tệp config.toml.`);
    checks.push({
      id:'browser_plugin_path',
      code:'ERR-BROWSER-PLUGIN',
      status:'auto_fixed',
      title:'Đường dẫn plugin trình duyệt (@Browser)',
      detail:`Đã cập nhật NODE_REPL_TRUSTED_SERVICES khớp bản Codex hiện tại (${fixedBrowserPluginCount} tệp).`,
    });
  }

  // 3. Recent session error signals & project-level .codex/config.toml overrides
  const signals=await scanRecentSessionSignals(codexRoot,orcaHomes);
  if(signals.projectOverrides.length>0){
    const cleaned=autoFix && !intentionallyOff?await cleanProjectConfigOverrides(signals.projectOverrides):0;
    if(cleaned>0){
      actionsTaken.push(`Đã gỡ cấu hình ghi đè xung đột trong ${cleaned} thư mục dự án (.codex/config.toml).`);
      checks.push({
        id:'project_override',
        code:'ERR-CFG-PROJECT',
        status:'auto_fixed',
        title:'Cấu hình riêng trong thư mục dự án',
        detail:`Đã tự động dọn ${cleaned} tệp .codex/config.toml dự án bị ghi đè làm rò hạn mức.`,
      });
    }
    if(cleaned<signals.projectOverrides.length){
      checks.push({
        id:'project_override',
        code:'ERR-CFG-PROJECT',
        status:'warning',
        title:'Cấu hình riêng trong thư mục dự án',
        detail:`Phát hiện ${signals.projectOverrides.length-cleaned} dự án có tệp .codex/config.toml riêng đè lên cấu hình bảo vệ.`,
      });
    }
  }

  // 4. Loopback 127.0.0.1:8787 & [::1]:8787 + config.toml sync check
  let [v4Probe,v6Probe]=await probeLoopbacks(fetcher,port);

  if(intentionallyOff){
    const stillRouted=await anyRoutedConfig(allCodexDirs,port);
    if(stillRouted){
      if(autoFix){
        snap=await proxy.disconnect();
        if(await anyRoutedConfig(allCodexDirs,port))throw Error('Chưa khôi phục được cấu hình trực tiếp cho tất cả hồ sơ Codex.');
        actionsTaken.push('Đã trả config.toml về kết nối trực tiếp OpenAI do bạn đang chọn ngừng cung cấp token.');
        checks.push({
          id:'proxy_port',
          code:'ERR-CFG-DEGRADED',
          status:'auto_fixed',
          title:'Trạng thái ngừng cung cấp token',
          detail:'Đã tự động trả config.toml về mặc định để Codex không bị kẹt ở cổng 8787 đang tắt.',
        });
      }else{
        checks.push({
          id:'proxy_port',
          code:'ERR-CFG-DEGRADED',
          status:'action_needed',
          title:'Cấu hình Codex bị kẹt khi tắt Proxy',
          detail:'Cổng 8787 đang tắt nhưng config.toml vẫn trỏ vào 8787.',
        });
      }
    }else{
      checks.push({
        id:'proxy_port',
        code:null,
        status:'ok',
        title:'Trạng thái cung cấp token',
        detail:'Đang tạm ngừng cung cấp token theo lựa chọn của bạn (Codex nối thẳng OpenAI).',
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
            actionsTaken.push(`Đã làm mới cổng 127.0.0.1:${port} và đồng bộ lại ~/.codex/config.toml.`);
            checks.push({
              id:'proxy_port',
              code:reasonCode,
              status:'auto_fixed',
              title:`Cổng bảo vệ 127.0.0.1:${port} & config.toml`,
              detail:`Đã tự động khởi động lại cầu nối (${desiredTarget==='local'?'Proxy Local':'Proxy Server'}) và ghi lại config.toml chuẩn.`,
            });
          }else{
            checks.push({
              id:'proxy_port',
              code:reasonCode,
              status:'action_needed',
              title:`Cổng bảo vệ 127.0.0.1:${port}`,
              detail:snap.lastError||'Chưa bật lại được cổng 8787 tự động. Hãy kiểm tra phần mềm diệt virus hoặc tường lửa.',
            });
          }
        }catch(err){
          checks.push({
            id:'proxy_port',
            code:reasonCode,
            status:'action_needed',
            title:`Cổng bảo vệ 127.0.0.1:${port}`,
            detail:err?.message||'Không thể tự khởi động lại cổng 8787.',
          });
        }
      }else{
        checks.push({
          id:'proxy_port',
          code:reasonCode,
          status:'action_needed',
          title:`Cổng bảo vệ 127.0.0.1:${port} & config.toml`,
          detail:!v4Probe.ok?'Cổng 127.0.0.1:8787 chưa phản hồi.':(!snap.configSynced?'Tệp config.toml chưa đồng bộ với cổng bảo vệ.':'Phát hiện kẹt kết nối 502 trong phiên gần nhất.'),
        });
      }
    }else{
      checks.push({
        id:'proxy_port',
        code:null,
        status:'ok',
        title:`Cổng bảo vệ 127.0.0.1:${port} & config.toml`,
        detail:`Hoạt động tốt (${snap.proxyTarget==='local'?'Proxy Local':'Proxy Server'}${v6Probe.ok?' · IPv4 + IPv6':' · IPv4'}).`,
      });
    }
    if(v4Probe.ok && !v6Probe.ok){
      checks.push({
        id:'ipv6_loopback',
        code:'ERR-CONN-IPV6',
        status:'warning',
        title:`Nhánh IPv6 [::1]:${port}`,
        detail:'Nhánh IPv4 hoạt động bình thường; nhánh IPv6 chưa mở trên hệ thống này.',
      });
    }
  }

  // 5. ChatGPT Login (auth.json) & GPT-6.3 Astra model cache
  const authInfo=await inspectAuthJson(codexRoot);
  if(!authInfo.present || authInfo.expired){
    checks.push({
      id:'codex_auth',
      code:'ERR-AUTH-MISSING',
      status:'action_needed',
      title:'Phiên đăng nhập ChatGPT trong Codex',
      detail:authInfo.expired
        ? 'Phiên đăng nhập ChatGPT trong Codex đã hết hạn. Hãy mở Codex Desktop và đăng nhập lại.'
        : 'Chưa thấy tệp đăng nhập ~/.codex/auth.json. Hãy mở Codex Desktop để đăng nhập tài khoản ChatGPT.',
    });
  }else{
    checks.push({
      id:'codex_auth',
      code:null,
      status:'ok',
      title:'Phiên đăng nhập ChatGPT trong Codex',
      detail:'Đã đăng nhập hợp lệ trên máy (mật khẩu và tệp auth.json luôn giữ riêng trên máy bạn).',
    });
  }

  const modelCache=await inspectModelsCache(codexRoot);
  if((modelCache.corrupted || modelCache.missingAstra) && !intentionallyOff){
    if(autoFix && snap.daemonHealthy && v4Probe.ok && authInfo.present && !authInfo.expired && await refreshCodexModelsCache({codexRoot,port,fetcher})){
      actionsTaken.push('Đã làm mới bộ nhớ đệm danh sách mô hình (GPT-6.3 Astra).');
      checks.push({
        id:'models_cache',
        code:'ERR-MODEL-HIDDEN',
        status:'auto_fixed',
        title:'Danh sách mô hình (GPT-6.3 Astra)',
        detail:'Đã nạp lại danh sách mô hình có GPT-6.3 Astra. Hãy tắt/mở lại Codex Desktop nếu đang mở.',
      });
    }else{
      checks.push({
        id:'models_cache',
        code:'ERR-MODEL-HIDDEN',
        status:'warning',
        title:'Danh sách mô hình (GPT-6.3 Astra)',
        detail:'Bộ nhớ đệm models_cache.json đang giữ danh sách cũ thiếu GPT-6.3 Astra.',
      });
    }
  }else{
    checks.push({
      id:'models_cache',
      code:null,
      status:'ok',
      title:'Danh sách mô hình Codex',
      detail:'Bộ đệm mô hình sạch, sẵn sàng hiển thị các mô hình mới nhất.',
    });
  }

  // 6. Multi-Agent hardware ceiling check
  const ma=await proxy.getMultiAgentSettings();
  const specs=ma.recommended && ma.cpuCores && ma.ramGb?ma:detectMachineHardwareSpecs();
  const safeHardLimit=Math.max(8,Math.min(specs.ramGb*2,specs.recommended*2));
  if(ma.enabled && ma.mode==='custom' && ma.maxThreads>safeHardLimit){
    const tuned=autoFix?await proxy.setMultiAgentSettings({mode:'auto'}).catch(()=>null):null;
    if(tuned?.mode==='auto' && tuned.maxThreads===specs.recommended){
      snap={...snap,multiAgent:tuned};
      actionsTaken.push(`Đã cân chỉnh số tác nhân Multi-Agent từ ${ma.maxThreads} về mức khuyên dùng (${specs.recommended}) theo ${specs.ramGb} GB RAM.`);
      checks.push({
        id:'multi_agent',
        code:'ERR-AGENT-OVERLOAD',
        status:'auto_fixed',
        title:'Cân tải Đa tác nhân (Multi-Agent)',
        detail:`Đã tự hạ từ ${ma.maxThreads} xuống ${specs.recommended} tác nhân để tránh tràn ${specs.ramGb} GB RAM.`,
      });
    }else{
      checks.push({
        id:'multi_agent',
        code:'ERR-AGENT-OVERLOAD',
        status:'warning',
        title:'Cân tải Đa tác nhân (Multi-Agent)',
        detail:`Đang đặt ${ma.maxThreads} tác nhân, cao hơn mức an toàn cho máy ${specs.ramGb} GB RAM (khuyên dùng ${specs.recommended}).`,
      });
    }
  }else{
    checks.push({
      id:'multi_agent',
      code:null,
      status:'ok',
      title:'Đa tác nhân (Multi-Agent)',
      detail:ma.enabled?`Đang bật tối đa ${ma.maxThreads} tác nhân (phù hợp máy ${specs.cpuCores} nhân · ${specs.ramGb} GB RAM).`:'Đang tắt theo lựa chọn của bạn.',
    });
  }

  // 7. Server reachability & token entitlement check
  if(snap.proxyTarget!=='local'){
    const srvProbe=await probeUrlJson(fetcher,new URL('/health',origin).href,3500);
    if(!srvProbe.ok){
      checks.push({
        id:'server_reachability',
        code:'ERR-SERVER-UNREACHABLE',
        status:'warning',
        title:'Kết nối máy chủ huynhhao.site',
        detail:'Chưa kết nối được tới máy chủ huynhhao.site. Hãy kiểm tra mạng Wi-Fi hoặc DNS.',
      });
    }else if(!hasFreshBalance(snap)){
      checks.push({
        id:'token_balance',
        code:'ERR-PAY-SYNC',
        status:'warning',
        title:'Đồng bộ số dư token',
        detail:'Chưa xác nhận được số dư mới nhất từ máy chủ. Hãy kiểm tra kết nối và thử lại.',
      });
    }else{
      const exhausted=!snap.unlimited && snap.balance===0 && !intentionallyOff;
      if(exhausted){
        checks.push({
          id:'token_balance',
          code:'ERR-TOKEN-EXHAUSTED',
          status:'warning',
          title:'Số dư token & Lá chắn hạn mức',
          detail:'Số dư token hiện tại bằng 0. Lá chắn đang chặn đi thẳng để bảo vệ hạn mức ChatGPT gốc của bạn.',
        });
      }else{
        checks.push({
          id:'token_balance',
          code:null,
          status:'ok',
          title:'Đồng bộ máy chủ & Số dư token',
          detail:snap.unlimited
            ? 'Đã kết nối máy chủ huynhhao.site · Quyền sử dụng: Vô hạn.'
            : `Đã đồng bộ số dư mới nhất từ máy chủ (${Number.isSafeInteger(snap.balance)?snap.balance.toLocaleString('vi-VN'):'—'} token).`,
        });
      }
    }
  }else{
    checks.push({
      id:'token_balance',
      code:null,
      status:'ok',
      title:'Chế độ Proxy Local độc lập',
      detail:'Đang chạy trực tiếp qua bộ Proxy Local nội bộ trên máy Mac.',
    });
  }

  // 8. Stale update temp files + informational session tips
  if(userDataDir){
    const cleanedUpd=autoFix?await cleanStaleUpdateCache(userDataDir):0;
    if(cleanedUpd>0){
      actionsTaken.push(`Đã dọn ${cleanedUpd} tệp cập nhật tải dở trong bộ đệm.`);
      checks.push({
        id:'update_cache',
        code:'ERR-UPD-STUCK',
        status:'auto_fixed',
        title:'Bộ đệm cập nhật ứng dụng',
        detail:`Đã tự động xoá ${cleanedUpd} tệp tạm bị kẹt.`,
      });
    }
  }
  if(signals.sawBackendChanged){
    checks.push({
      id:'session_backend_changed',
      code:'ERR-BACKEND-CHANGED',
      status:'info',
      title:'Lưu ý luồng chat cũ trong Codex',
      detail:'Phát hiện luồng chat cũ từng báo "ChatGPT backend changed". Chỉ cần bấm dấu + mở Trò chuyện mới trong Codex.',
    });
  }
  if(signals.sawContextWindow){
    checks.push({
      id:'session_context_full',
      code:'ERR-CTX-WINDOW',
      status:'info',
      title:'Lưu ý luồng chat quá dài',
      detail:'Phát hiện 1 đoạn hội thoại gần đây bị đầy bộ nhớ ngữ cảnh. Hãy mở Trò chuyện mới cho công việc tiếp theo.',
    });
  }

  const fixedCount=checks.filter(c=>c.status==='auto_fixed').length;
  const issueCount=checks.filter(c=>c.status==='action_needed' || c.status==='warning').length;
  const okCount=checks.filter(c=>c.status==='ok').length;

  let reportCode='LOCAL-'+randomBytes(3).toString('hex').toUpperCase();
  let uploaded=false;
  if(uploadReport){
    try{
      // Keep local paths, login details, logs and raw exceptions on the device.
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

  let summaryText='';
  if(fixedCount>0 && issueCount===0){
    summaryText=`Đã tự động sửa xong ${fixedCount} lỗi trên máy! Tất cả ${okCount+fixedCount} hạng mục hiện đã hoạt động tốt.`;
  }else if(fixedCount>0 && issueCount>0){
    summaryText=`Đã tự động sửa ${fixedCount} lỗi; còn ${issueCount} mục cần bạn xem hướng dẫn bên dưới.`;
  }else if(issueCount===0){
    summaryText=`Toàn bộ ${okCount} hạng mục trên máy đều đang hoạt động ổn định, không phát hiện lỗi.`;
  }else{
    summaryText=`Phát hiện ${issueCount} mục cần kiểm tra bên dưới.`;
  }

  return {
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
      if(action==='restart_proxy')return {ok:false,message:'Bạn đã tạm ngừng cung cấp token. Hãy bật lại trước khi khởi động cổng.',snapshot:cur};
      const snap=await proxy.disconnect();
      const homes=[codexRoot,...await discoverOrcaHomes(homeDir,codexRoot)];
      if(await anyRoutedConfig(homes,port))return {ok:false,message:'Chưa khôi phục được cấu hình trực tiếp cho tất cả hồ sơ Codex.',snapshot:snap};
      return {ok:true,message:'Đã trả tệp config.toml về kết nối trực tiếp OpenAI nguyên bản.',snapshot:snap};
    }
    const target=await repairTarget(cur,isVerifiedAdmin);
    const snap=await proxy.setProxyTarget(target);
    if(!snap.daemonHealthy || !snap.configSynced || !(await probeLoopbacks(fetcher,port))[0].ok){
      return {ok:false,message:'Chưa xác nhận được trạng thái cổng và cấu hình Codex.',snapshot:snap};
    }
    return {
      ok:true,
      message:action==='restart_proxy'
        ? `Đã khởi động lại cổng 127.0.0.1:${port} và làm mới kết nối mạng.`
        : 'Đã ghi lại cấu hình ~/.codex/config.toml chuẩn.',
      snapshot:snap,
    };
  }
  if(action==='clean_project_overrides'){
    const signals=await scanRecentSessionSignals(codexRoot,await discoverOrcaHomes(homeDir,codexRoot));
    const cleaned=await cleanProjectConfigOverrides(signals.projectOverrides);
    if(cleaned<signals.projectOverrides.length)return {ok:false,message:'Chưa thể sao lưu và sửa hết tệp cấu hình dự án.',snapshot:await proxy.inspect()};
    return {
      ok:true,
      message:cleaned>0
        ? `Đã dọn sạch ${cleaned} tệp .codex/config.toml dự án bị xung đột.`
        : 'Không phát hiện tệp .codex/config.toml dự án nào gây xung đột.',
      snapshot:await proxy.inspect(),
    };
  }
  if(action==='refresh_models'){
    const snapshot=await proxy.inspect();
    const auth=await inspectAuthJson(codexRoot);
    const ok=snapshot.autoConnect!==false && snapshot.daemonHealthy===true && auth.present && !auth.expired &&
      (await probeLoopbacks(fetcher,port))[0].ok && await refreshCodexModelsCache({codexRoot,port,fetcher});
    return {ok,snapshot,message:ok?'Đã nạp lại danh sách mô hình mới có GPT-6.3 Astra.':'Chưa thể nạp GPT-6.3 Astra. Hãy kiểm tra kết nối và tài khoản Codex.'};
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
        ? 'Đã đồng bộ với máy chủ · Tài khoản đang có quyền Vô hạn.'
        : `Đã đồng bộ lại với máy chủ · Số dư hiện tại: ${snap.balance.toLocaleString('vi-VN')} token.`,
      snapshot:snap,
    };
  }
  if(action==='clean_update_cache'){
    const removed=await cleanStaleUpdateCache(userDataDir);
    return {
      ok:true,
      message:removed>0?`Đã xoá ${removed} tệp cập nhật tạm bị kẹt.`:'Bộ đệm cập nhật đã sạch, không có tệp lỗi.',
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
      message:'Đã đặt lại toàn bộ cài đặt về mặc định và trả config.toml về OpenAI nguyên bản. Số dư token của máy vẫn được giữ an toàn.',
      snapshot:snap,
    };
  }
  throw Error('Thao tác sửa lỗi không hợp lệ.');
}

async function readAdminAlgorithmConfig(){
  throw Error('Tính năng quản trị nội bộ không khả dụng trên bản công khai.');
}

async function writeAdminAlgorithmConfig(){
  throw Error('Tính năng quản trị nội bộ không khả dụng trên bản công khai.');
}

module.exports={
  ERROR_CATALOG,
  runDiagnosticAndAutoFix,
  runRepairAction,
  readAdminAlgorithmConfig,
  writeAdminAlgorithmConfig,
};
