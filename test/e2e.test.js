/**
 * 端到端测试：真 Chrome + 真 content script 代码 + 仿真招聘表单
 *
 * 说明：Chrome 137+ 已禁止命令行 `--load-extension`（Chrome for Testing 除外，但下载太慢），
 * 所以这里改为把扩展的 content script 源文件按 manifest 声明的顺序注入真实页面执行，
 * 只对 chrome.storage / chrome.runtime 打桩。被验证的代码本身零改动 ——
 * 扫描、标签提取、匹配、填值、适配器、面板都是真的。
 *
 * manifest / SW 的接线由 test/validate.js 单独静态校验。
 *
 * 运行： node test/e2e.test.js
 */
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const ROOT = path.resolve(__dirname, '..');
const FIXTURE = path.join(__dirname, 'fixture');

// 端口随机取：固定端口在上一轮 Chrome 没退干净时会连到"旧的那个浏览器"，
// 表现为莫名其妙的 RAF is not defined。
const DPORT = 9300 + Math.floor(Math.random() * 600);
const SPORT = 8200 + Math.floor(Math.random() * 600);

/** 连根杀掉 Chrome 进程树，避免残留进程占着端口 */
function killTree(pid) {
  return new Promise((resolve) => {
    if (!pid) return resolve();
    const { execFile } = require('child_process');
    execFile('taskkill', ['/PID', String(pid), '/T', '/F'], () => resolve());
  });
}

// 与 manifest.json content_scripts 里的顺序保持一致
const SCRIPTS = [
  'lib/schema.js',
  'lib/util.js',
  'content/scanner.js',
  'content/matcher.js',
  'content/adapters.js',
  'content/filler.js',
  'content/panel.js',
  'content/content.js',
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
    { school: '湖南大学', major: '建筑学', degree: '本科', start_date: '2020-09', end_date: '2024-06', gpa: '3.6' },
  ],
  work: [
    { company: '广州市设计院', position: '建筑设计实习生', department: '方案所', start_date: '2023-07', end_date: '2023-10', description: '参与某中学改扩建方案。' },
  ],
  intention: {
    target_position: '建筑设计岗',
    preferred_city: '广州',
    target_industry: '建筑设计',
    expected_salary: '面议',
  },
};

/* ------------------------------ CDP ------------------------------ */
class CDP {
  constructor(wsUrl) { this.wsUrl = wsUrl; this.id = 0; this.pending = new Map(); this.listeners = new Map(); }
  connect() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.wsUrl);
      this.ws.onopen = () => resolve();
      this.ws.onerror = () => reject(new Error('ws error'));
      this.ws.onmessage = (ev) => {
        let msg; try { msg = JSON.parse(ev.data); } catch (_) { return; }
        if (msg.id && this.pending.has(msg.id)) {
          const p = this.pending.get(msg.id); this.pending.delete(msg.id);
          msg.error ? p.reject(new Error(JSON.stringify(msg.error))) : p.resolve(msg.result);
        } else if (msg.method && this.listeners.has(msg.method)) {
          this.listeners.get(msg.method).forEach((fn) => fn(msg.params));
        }
      };
    });
  }
  /** 订阅 CDP 事件，返回一次性 Promise */
  once(event) {
    return new Promise((resolve) => {
      const arr = this.listeners.get(event) || [];
      arr.push(resolve);
      this.listeners.set(event, arr);
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); reject(new Error('CDP timeout: ' + method)); } }, 60000);
    });
  }
  async eval(expression, awaitPromise = false) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise, userGesture: true });
    if (r.exceptionDetails) {
      const d = r.exceptionDetails;
      throw new Error((d.text || '') + ' :: ' + (d.exception && d.exception.description || ''));
    }
    return r.result && r.result.value;
  }
  close() { try { this.ws.close(); } catch (_) {} }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, { timeout = 20000, interval = 300, label = '' } = {}) {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > timeout) throw new Error('等待超时: ' + label);
    await sleep(interval);
  }
}

/* ------------------------------ 主流程 ------------------------------ */
(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'raf-e2e-'));
  let server, chrome, cdp;

  try {
    /* 1. 静态服务 */
    server = http.createServer((req, res) => {
      const rel = decodeURIComponent((req.url || '/').split('?')[0]).replace(/^\/+/, '') || 'form.html';
      const file = path.join(FIXTURE, rel);
      if (!file.startsWith(FIXTURE) || !fs.existsSync(file)) { res.writeHead(404); return res.end('404'); }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(fs.readFileSync(file));
    });
    await new Promise((r) => server.listen(SPORT, '127.0.0.1', r));

    /* 2. 起 Chrome */
    chrome = spawn(CHROME, [
      `--user-data-dir=${profile}`, `--remote-debugging-port=${DPORT}`,
      '--no-first-run', '--no-default-browser-check', '--disable-sync',
      '--disable-background-networking', '--disable-component-update',
      '--disable-session-crashed-bubble', '--disable-extensions',
      '--window-size=1280,900', 'about:blank',
    ], { stdio: 'ignore' });

    await waitFor(async () => {
      try { await (await fetch(`http://127.0.0.1:${DPORT}/json/version`)).json(); return true; } catch (_) { return false; }
    }, { timeout: 25000, label: 'Chrome 启动' });

    const t = await (await fetch(`http://127.0.0.1:${DPORT}/json/new?about:blank`, { method: 'PUT' })).json();
    cdp = new CDP(t.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');

    // 关键：自己导航并等 load 事件。
    // 若用 /json/new?url=xxx，先到的 about:blank 已经处于 complete，
    // 真实导航随后提交会替换掉 JS 执行上下文，导致脚本注入到废弃上下文里。
    const loaded = cdp.once('Page.loadEventFired');
    await cdp.send('Page.navigate', { url: `http://127.0.0.1:${SPORT}/form.html` });
    await loaded;
    await waitFor(
      () => cdp.eval('document.readyState === "complete" && location.pathname.endsWith("/form.html")'),
      { label: '页面加载' }
    );
    await sleep(300);
    console.log('页面已加载: 仿真招聘表单');

    /* 3. 打桩 chrome API */
    await cdp.eval(`(() => {
      const DATA = ${JSON.stringify({
        raf_resume: RESUME,
        raf_settings: { autoScan: true, autoShowPanel: true, fillDelay: 40, minFields: 3 },
        raf_ai: {},
      })};
      window.chrome = {
        storage: { local: {
          _d: JSON.parse(JSON.stringify(DATA)),
          get(keys, cb) {
            const out = {};
            (Array.isArray(keys) ? keys : [keys]).forEach(k => { out[k] = this._d[k]; });
            setTimeout(() => cb(out), 0);
          },
          set(obj, cb) { Object.assign(this._d, obj); cb && setTimeout(cb, 0); },
        } },
        runtime: {
          onMessage: { addListener() {} },
          sendMessage(msg, cb) { cb && cb({ ok: false, error: 'stub：未配置模型' }); },
          openOptionsPage() {},
          getURL(p) { return p; },
        },
      };
      return 'stubbed';
    })()`);
    console.log('chrome API 已打桩，简历数据已注入');

    /* 4. 按 manifest 顺序注入 content scripts（每步校验，出问题能立刻定位是哪个文件） */
    for (const f of SCRIPTS) {
      const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
      await cdp.eval(src + '\n//# sourceURL=raf/' + f);
      const exposed = await cdp.eval(`Object.keys(window.RAF || {}).join(',')`);
      console.log(`  ✓ ${f.padEnd(22)} RAF{${exposed}}`);
    }
    console.log('content scripts 注入完成：' + SCRIPTS.length + ' 个文件');

    /* 5. 等注入生效 */
    await waitFor(() => cdp.eval(`typeof RAF !== 'undefined' && !!RAF.scanner && !!RAF.matcher && !!RAF.filler`),
      { timeout: 10000, label: 'content scripts 生效' });
    await sleep(1200);
    const fields = await cdp.eval(`RAF.scanner.collect().map(f => ({ i: f.index, kind: f.kind, label: f.label, section: f.section, opts: f.options.length }))`);
    console.log(`\n扫到字段 ${fields.length} 个：`);
    fields.forEach((f) => console.log(`  [${String(f.i).padStart(2)}] ${f.kind.padEnd(14)} ${String(f.label || '(无标签)').padEnd(20)} ${f.section ? '段:' + f.section : ''}`));

    /* 6. 匹配 */
    const matches = await cdp.eval(`(() => {
      const r = RAF.matcher.match(RAF.scanner.collect(), chrome.storage.local._d.raf_resume);
      return r.map(x => ({ i: x.field.index, label: x.field.label, path: x.item.path, value: String(x.value), score: x.score, via: x.via }));
    })()`);
    console.log(`\n匹配上 ${matches.length} 个：`);
    matches.forEach((m) => console.log(`  [${String(m.i).padStart(2)}] ${String(m.label).padEnd(18)} -> ${m.path.padEnd(30)} score=${m.score} via=${m.via}`));

    /* 7. 执行填写 */
    console.log('\n开始填写…');
    const fillRes = await cdp.eval(`(async () => {
      const fields = RAF.scanner.collect();
      const r = RAF.matcher.match(fields, chrome.storage.local._d.raf_resume);
      const res = await RAF.filler.fillAll(r, { delay: 40 });
      return { total: res.length, ok: res.filter(x=>x.status==='filled').length, partial: res.filter(x=>x.status==='partial').length, fail: res.filter(x=>['error','empty'].includes(x.status)).length, rows: res };
    })()`, true);
    console.log(`填写完成：成功 ${fillRes.ok} / 存疑 ${fillRes.partial} / 失败 ${fillRes.fail}（共 ${fillRes.total}）`);
    const bad = fillRes.rows.filter((r) => r.status !== 'filled');
    if (bad.length) {
      console.log('非满分项：');
      bad.forEach((b) => console.log(`  · ${b.label} <- ${b.path} | 期望 "${b.value}" | 回读 "${b.got}" | ${b.status} ${b.reason || ''}`));
    }

    /* 8. 回读断言 */
    await sleep(400);
    const read = await cdp.eval(`(() => {
      const v = id => { const e = document.getElementById(id); return e ? e.value : null; };
      const byName = n => { const e = document.querySelector('[name="'+n+'"]'); return e ? e.value : null; };
      const radio = n => { const e = document.querySelector('input[name="'+n+'"]:checked'); return e ? e.value : ''; };
      return {
        name: v('f-name'), phone: v('f-phone'), email: v('f-email'), birth: v('f-birth'),
        wechat: v('f-wechat'), qq: v('f-qq'),
        table_school: byName('schoolName'), table_major: byName('majorName'),
        table_dept: byName('dept'), table_job: byName('jobTitle'),
        fi_company: byName('company'), fi_expectJob: byName('expectJob'),
        fi_expectCity: byName('expectCity'), fi_political: byName('political'),
        degree: v('f-degree'), gender: radio('gender'), intro: v('f-intro'),
        industrySelect: ((document.querySelector('#sel-city input') || {}).value || ''),
        enroll: v('f-enroll'), grad: v('f-grad'), gpa: v('f-gpa'),
        noise_search: v('f-search'), noise_captcha: v('f-captcha'),
        noise_ref: v('f-ref'), noise_agree: document.getElementById('f-agree').checked,
        directSetUsed: window.__rafDirectSet,
        marksOk: document.querySelectorAll('.raf-ok').length,
      };
    })()`);

    console.log('\n=== 页面回读 ===');
    console.log(JSON.stringify(read, null, 2));

    const EXP = {
      name: '张知行', phone: '13800138000', email: 'zhangzhixing@example.com',
      birth: '2002-05-18', wechat: 'zzx_2002', qq: '88776655',
      table_school: '华南理工大学', table_major: '建筑学',
      table_dept: '方案所', table_job: '建筑设计实习生',
      fi_company: '广州市设计院', fi_expectJob: '建筑设计岗',
      fi_expectCity: '广州', fi_political: '共青团员',
      degree: '硕士', gender: 'male',
      industrySelect: '建筑设计', enroll: '2024-09', grad: '2027-06', gpa: '3.8',
      noise_search: '', noise_captcha: '', noise_ref: '',
    };

    const fails = [];
    console.log('\n=== 断言 ===');
    Object.entries(EXP).forEach(([k, want]) => {
      const got = read[k];
      const ok = got === want;
      if (!ok) fails.push(`${k}: 期望 "${want}"，实际 "${got}"`);
      console.log(`${ok ? 'PASS' : 'FAIL'}  ${k.padEnd(16)} = ${JSON.stringify(got)}`);
    });

    const introOk = (read.intro || '').includes('建筑学硕士');
    console.log(`${introOk ? 'PASS' : 'FAIL'}  ${'intro'.padEnd(16)} = ${JSON.stringify((read.intro || '').slice(0, 24))}...`);
    if (!introOk) fails.push(`intro: 期望含"建筑学硕士"，实际"${read.intro}"`);

    const agreeOk = read.noise_agree === false;
    console.log(`${agreeOk ? 'PASS' : 'FAIL'}  ${'noise_agree'.padEnd(16)} = ${read.noise_agree}（不该被勾选）`);
    if (!agreeOk) fails.push('协议勾选框被误勾选');

    const directOk = read.directSetUsed === false;
    console.log(`${directOk ? 'PASS' : 'FAIL'}  ${'directSetUsed'.padEnd(16)} = ${read.directSetUsed}（false = 走了原生 setter，React 受控组件才认）`);
    if (!directOk) fails.push('走了直接赋值，React 受控组件会丢值');

    console.log(`\n高亮标记：绿 ${read.marksOk} 个`);

    console.log('\n=== 结果 ===');
    if (fails.length) {
      console.log(`失败 ${fails.length} 项：`);
      fails.forEach((f) => console.log('  ✗ ' + f));
      process.exitCode = 1;
    } else {
      console.log('全部通过 ✅');
    }
  } catch (e) {
    console.error('测试异常：', e.message);
    process.exitCode = 1;
  } finally {
    try { cdp && cdp.close(); } catch (_) {}
    if (chrome) { await killTree(chrome.pid); try { chrome.kill(); } catch (_) {} }
    try { server && server.close(); } catch (_) {}
    await sleep(800);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (_) {}
  }
})();
