/**
 * 在真实网页上跑扫描器 + 匹配器（只读，不写入任何内容）
 *
 * 用法： node test/scan-real.js <url> [更多 url...]
 *       node test/scan-real.js --file urls.txt
 *
 * 用途：验证 scanner 在真实 SPA / 真实组件库上的标签提取与控件识别效果。
 * 只做读取，不填写，不会对目标站点产生任何副作用。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const ROOT = path.resolve(__dirname, '..');
const DPORT = 9400 + Math.floor(Math.random() * 500);

const SCRIPTS = [
  'lib/schema.js', 'lib/util.js', 'content/scanner.js', 'content/matcher.js',
  'content/adapters.js', 'content/filler.js', 'content/panel.js', 'content/content.js',
];

const RESUME = {
  personal: {
    name: '张知行', gender: '男', birth_date: '2002-05-18',
    phone: '13800138000', email: 'zhangzhixing@example.com',
    wechat_id: 'zzx_2002', qq_id: '88776655',
    address: '广东省广州市天河区体育西路 100 号',
    highest_degree: '硕士', graduate_school: '华南理工大学',
    graduation_major: '建筑学', graduation_time: '2027-06',
    political_status: '共青团员', native_place: '湖南长沙',
    english_level: 'CET-6',
    self_introduction: '建筑学硕士，专注城市公共空间设计，参与过三个实际落地项目。',
  },
  education: [
    { school: '华南理工大学', major: '建筑学', degree: '硕士', start_date: '2024-09', end_date: '2027-06', gpa: '3.8' },
  ],
  work: [{ company: '广州市设计院', position: '建筑设计实习生', department: '方案所', start_date: '2023-07', end_date: '2023-10' }],
  intention: { target_position: '建筑设计岗', preferred_city: '广州', target_industry: '建筑设计' },
};

class CDP {
  constructor(wsUrl) { this.wsUrl = wsUrl; this.id = 0; this.pending = new Map(); this.listeners = new Map(); }
  connect() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.wsUrl);
      this.ws.onopen = () => resolve();
      this.ws.onerror = () => reject(new Error('ws error'));
      this.ws.onmessage = (ev) => {
        let m; try { m = JSON.parse(ev.data); } catch (_) { return; }
        if (m.id && this.pending.has(m.id)) {
          const p = this.pending.get(m.id); this.pending.delete(m.id);
          m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result);
        } else if (m.method && this.listeners.has(m.method)) {
          this.listeners.get(m.method).forEach((fn) => fn(m.params));
        }
      };
    });
  }
  once(event) { return new Promise((res) => { const a = this.listeners.get(event) || []; a.push(res); this.listeners.set(event, a); }); }
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((res, rej) => { this.pending.set(id, { resolve: res, reject: rej }); setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); rej(new Error('timeout ' + method)); } }, 60000); });
  }
  async eval(expression, awaitPromise = false) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise, userGesture: true });
    if (r.exceptionDetails) throw new Error((r.exceptionDetails.text || '') + ' :: ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || ''));
    return r.result && r.result.value;
  }
  close() { try { this.ws.close(); } catch (_) {} }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function killTree(pid) {
  return new Promise((resolve) => {
    if (!pid) return resolve();
    require('child_process').execFile('taskkill', ['/PID', String(pid), '/T', '/F'], () => resolve());
  });
}

async function scanUrl(cdp, url) {
  const loaded = cdp.once('Page.loadEventFired');
  await cdp.send('Page.navigate', { url });
  await Promise.race([loaded, sleep(30000)]);

  // SPA 渲染：轮询等字段数量稳定
  await sleep(2500);
  let prev = -1, stable = 0;
  for (let i = 0; i < 20; i++) {
    const n = await cdp.eval('document.querySelectorAll("input,select,textarea,[contenteditable=true]").length').catch(() => 0);
    if (n === prev) { stable++; if (stable >= 2 && n > 0) break; } else { stable = 0; }
    prev = n;
    await sleep(1200);
  }
  await sleep(1500);

  // 打桩 + 注入
  await cdp.eval(`(() => {
    const DATA = ${JSON.stringify({ raf_resume: RESUME, raf_settings: { autoScan: false }, raf_ai: {} })};
    window.chrome = { storage: { local: { _d: JSON.parse(JSON.stringify(DATA)),
      get(k, cb){ const o={}; (Array.isArray(k)?k:[k]).forEach(x=>o[x]=this._d[x]); setTimeout(()=>cb(o),0); },
      set(o, cb){ Object.assign(this._d,o); cb&&setTimeout(cb,0); } } },
      runtime: { onMessage:{addListener(){}}, sendMessage(m,cb){cb&&cb({ok:false,error:'stub'});}, openOptionsPage(){}, getURL(p){return p;} } };
  })()`);
  for (const f of SCRIPTS) {
    await cdp.eval(fs.readFileSync(path.join(ROOT, f), 'utf8') + '\n//# sourceURL=raf/' + f).catch(() => {});
  }
  await sleep(400);

  const out = await cdp.eval(`(() => {
    const RESUME = ${JSON.stringify(RESUME)};
    if (typeof RAF === 'undefined' || !RAF.scanner) return { error: 'RAF 未注入' };
    const fields = RAF.scanner.collect();
    const matches = RAF.matcher.match(fields, RESUME);
    const matchedIdx = new Set(matches.map(m => m.field.index));
    return {
      title: document.title,
      total: fields.length,
      fields: fields.map(f => ({
        i: f.index, kind: f.kind,
        label: f.label || '', ph: f.placeholder || '', name: f.name || '',
        section: f.section || '', opts: (f.options||[]).length,
        sel: f.selector || '',
      })),
      matches: matches.map(m => ({ i: m.field.index, label: m.field.label, path: m.item.path, score: m.score, via: m.via })),
      unmatched: fields.filter(f => !matchedIdx.has(f.index)).map(f => ({ i: f.index, kind: f.kind, label: f.label || f.placeholder || f.name || '(空)' })),
    };
  })()`);
  return out;
}

(async () => {
  const args = process.argv.slice(2);
  let urls = [];
  if (args[0] === '--file') {
    urls = fs.readFileSync(args[1], 'utf8').split('\n').map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));
  } else {
    urls = args;
  }
  if (!urls.length) { console.error('用法: node test/scan-real.js <url> [...]'); process.exit(1); }

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'raf-scan-'));
  let chrome, cdp;
  try {
    chrome = spawn(CHROME, [
      `--user-data-dir=${profile}`, `--remote-debugging-port=${DPORT}`,
      '--no-first-run', '--no-default-browser-check', '--disable-sync',
      '--disable-background-networking', '--disable-component-update',
      '--disable-extensions', '--window-size=1440,1000', 'about:blank',
    ], { stdio: 'ignore' });

    for (let i = 0; i < 60; i++) {
      try { await (await fetch(`http://127.0.0.1:${DPORT}/json/version`)).json(); break; } catch (_) { await sleep(500); }
    }
    const t = await (await fetch(`http://127.0.0.1:${DPORT}/json/new?about:blank`, { method: 'PUT' })).json();
    cdp = new CDP(t.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');

    for (const url of urls) {
      console.log('\n' + '='.repeat(72));
      console.log('URL:', url);
      console.log('='.repeat(72));
      try {
        const r = await scanUrl(cdp, url);
        if (r.error) { console.log('  ✗', r.error); continue; }
        console.log(`标题: ${r.title.slice(0, 60)}`);
        console.log(`扫到控件 ${r.total} 个，匹配上 ${r.matches.length} 个`);
        console.log('\n-- 识别到的字段 --');
        r.fields.forEach((f) => {
          const tag = f.label || (f.ph ? `ph:${f.ph}` : '') || (f.name ? `name:${f.name}` : '');
          console.log(`  [${String(f.i).padStart(2)}] ${f.kind.padEnd(14)} ${String(tag).slice(0, 30).padEnd(30)} ${f.section ? '§' + f.section.slice(0, 12) : ''}`);
          if (process.env.RAF_SHOW_SEL) console.log(`       sel: ${f.sel.slice(0, 120)}`);
        });
        console.log('\n-- 匹配上的 --');
        r.matches.forEach((m) => console.log(`  [${String(m.i).padStart(2)}] ${String(m.label).padEnd(20)} -> ${m.path} (${m.score}, ${m.via})`));
        if (r.unmatched.length) {
          console.log('\n-- 未匹配 --');
          r.unmatched.forEach((u) => console.log(`  [${String(u.i).padStart(2)}] ${u.kind.padEnd(14)} ${String(u.label).slice(0, 40)}`));
        }
      } catch (e) {
        console.log('  ✗ 失败:', e.message);
      }
    }
  } finally {
    if (chrome) await killTree(chrome.pid);
    if (cdp) cdp.close();
    await sleep(600);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (_) {}
  }
})();
