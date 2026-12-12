#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_SECRET_ENV = join(
  homedir(),
  '.local',
  'share',
  'proxy-token-all-in-one-private',
  'release-signing',
  'authenticode.env'
);

function findOsslsigncode() {
  for (const cand of ['/opt/homebrew/bin/osslsigncode', '/usr/local/bin/osslsigncode', 'osslsigncode']) {
    try {
      execFileSync(cand, ['--version'], { stdio: 'ignore' });
      return cand;
    } catch {}
  }
  return null;
}

export function loadAuthenticodeConfig(env = process.env) {
  const merged = { ...env };
  const envFile = merged.AUTHENTICODE_ENV_FILE || DEFAULT_SECRET_ENV;
  if (existsSync(envFile)) {
    for (const ln of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
      const s = ln.trim();
      if (!s || s.startsWith('#') || !s.includes('=')) continue;
      const idx = s.indexOf('=');
      const k = s.slice(0, idx).trim();
      const v = s.slice(idx + 1).trim().replace(/^['"]|['"]$/g, '');
      if (!merged[k]) merged[k] = v;
    }
  }
  const pfxPath = merged.AUTHENTICODE_PFX_PATH || merged.WIN_CSC_LINK || '';
  const pfxPassword = merged.AUTHENTICODE_PFX_PASSWORD ?? merged.WIN_CSC_KEY_PASSWORD ?? '';
  const certPem = merged.AUTHENTICODE_CERT_PEM || '';
  const keyPem = merged.AUTHENTICODE_KEY_PEM || '';
  const customCmd = merged.AUTHENTICODE_SIGN_CMD || '';
  const timestampUrl = merged.AUTHENTICODE_TIMESTAMP_URL || 'http://timestamp.digicert.com';
  const appName = merged.AUTHENTICODE_APP_NAME || 'Quản lí token Codex';
  const appUrl = merged.AUTHENTICODE_APP_URL || 'https://codex.huynhhao.site';
  return { pfxPath, pfxPassword, certPem, keyPem, customCmd, timestampUrl, appName, appUrl };
}

export function hasEmbeddedAuthenticode(pePath) {
  const buf = readFileSync(pePath);
  if (buf.length < 0x100 || buf.subarray(0, 2).toString('ascii') !== 'MZ') return false;
  const peOff = buf.readUInt32LE(0x3c);
  if (peOff + 24 + 144 > buf.length || buf.subarray(peOff, peOff + 4).toString('ascii') !== 'PE\0\0') return false;
  const magic = buf.readUInt16LE(peOff + 24);
  const ddOff = peOff + 24 + (magic === 0x020b ? 112 : 96);
  const secVa = buf.readUInt32LE(ddOff + 4 * 8);
  const secSize = buf.readUInt32LE(ddOff + 4 * 8 + 4);
  return secVa > 0 && secSize > 0;
}

export function signWindowsExecutable(filePath, env = process.env) {
  const target = resolve(filePath);
  const cfg = loadAuthenticodeConfig(env);

  if (cfg.customCmd) {
    const r = spawnSync(cfg.customCmd, [target], { stdio: 'inherit', shell: true });
    if (r.status !== 0) throw new Error(`AUTHENTICODE_SIGN_CMD failed with exit code ${r.status}`);
    if (!hasEmbeddedAuthenticode(target)) throw new Error(`AUTHENTICODE_SIGN_CMD did not embed Security Directory in ${target}`);
    return { signed: true, mode: 'custom-cmd', target };
  }

  const hasPfx = Boolean(cfg.pfxPath && existsSync(cfg.pfxPath));
  const hasPem = Boolean(cfg.certPem && cfg.keyPem && existsSync(cfg.certPem) && existsSync(cfg.keyPem));
  if (!hasPfx && !hasPem) {
    return { signed: false, reason: 'no_certificate_configured', target };
  }

  const bin = findOsslsigncode();
  if (!bin) throw new Error('osslsigncode is required when Authenticode credentials are configured.');

  const outTmp = `${target}.signed-${process.pid}`;
  rmSync(outTmp, { force: true });
  const cleanEnv = { ...process.env };
  for (const k of ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'http_proxy', 'https_proxy', 'all_proxy', 'SSL_CERT_FILE', 'CURL_CA_BUNDLE']) {
    delete cleanEnv[k];
  }

  const args = ['sign'];
  if (hasPfx) {
    args.push('-pkcs12', resolve(cfg.pfxPath));
    if (cfg.pfxPassword) args.push('-pass', cfg.pfxPassword);
  } else {
    args.push('-certs', resolve(cfg.certPem), '-key', resolve(cfg.keyPem));
    if (cfg.pfxPassword) args.push('-pass', cfg.pfxPassword);
  }
  args.push('-h', 'sha256', '-n', cfg.appName, '-i', cfg.appUrl);
  if (cfg.timestampUrl && cfg.timestampUrl !== 'none') {
    args.push('-ts', cfg.timestampUrl);
  }
  args.push('-in', target, '-out', outTmp);

  try {
    execFileSync(bin, args, { stdio: 'pipe', env: cleanEnv });
    if (cfg.timestampUrl !== 'none') {
      execFileSync(bin, ['verify', '-in', outTmp], { stdio: 'pipe', env: cleanEnv });
    }
    renameSync(outTmp, target);
    return { signed: true, mode: hasPfx ? 'pkcs12' : 'pem', target };
  } finally {
    rmSync(outTmp, { force: true });
  }
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1] || '')) {
  const targets = process.argv.slice(2);
  if (!targets.length) {
    console.error('Usage: node scripts/authenticode-sign.mjs <exe1> [exe2 ...]');
    process.exit(2);
  }
  for (const t of targets) {
    const res = signWindowsExecutable(t);
    if (res.signed) console.log(`[Authenticode] Signed ${res.target} (${res.mode})`);
    else console.log(`[Authenticode] Skipped ${res.target} (${res.reason})`);
  }
}
