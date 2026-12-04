/**
 * 扩展静态校验：不启浏览器，检查 manifest 与资源引用是否自洽。
 * 运行： node test/validate.js
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const problems = [];
const warnings = [];
const ok = [];

function must(rel, label) {
  const p = path.join(ROOT, rel);
  if (!fs.existsSync(p)) problems.push(`缺少文件：${rel}${label ? ' (' + label + ')' : ''}`);
  else ok.push(rel);
  return p;
}

/* 1. manifest 合法性 */
const mPath = path.join(ROOT, 'manifest.json');
let m;
try {
  m = JSON.parse(fs.readFileSync(mPath, 'utf8'));
  ok.push('manifest.json 解析正常');
} catch (e) {
  problems.push('manifest.json 不是合法 JSON：' + e.message);
  process.exit(1);
}

if (m.manifest_version !== 3) problems.push('manifest_version 必须是 3');
if (m.default_locale && !fs.existsSync(path.join(ROOT, '_locales', m.default_locale))) {
  problems.push(`声明了 default_locale="${m.default_locale}" 但没有 _locales/${m.default_locale}/messages.json —— 扩展会加载失败`);
}

/* 2. 图标 */
Object.entries(m.icons || {}).forEach(([, f]) => must(f, 'icons'));

/* 3. background */
if (!m.background || !m.background.service_worker) problems.push('缺少 background.service_worker');
else {
  const swPath = must(m.background.service_worker, 'service worker');
  // 校验 importScripts 引用的文件（相对于 service worker 所在目录）
  const src = fs.readFileSync(swPath, 'utf8');
  const blocks = src.match(/importScripts\(([^)]*)\)/g) || [];
  const seen = new Set();
  blocks.forEach((b) => {
    (b.match(/['"]([^'"]+)['"]/g) || []).forEach((lit) => {
      const rel = lit.slice(1, -1);
      if (seen.has(rel)) return;
      seen.add(rel);
      const target = rel.startsWith('/')
        ? path.join(ROOT, rel)
        : path.join(path.dirname(swPath), rel);
      if (!fs.existsSync(target)) {
        warnings.push(`importScripts 目标待确认（另一条路径分支）：${rel}`);
      }
    });
  });
}

/* 4. content_scripts */
const BARE_GLOBAL = ['lib/util.js', 'lib/schema.js', 'content/scanner.js', 'content/matcher.js',
  'content/adapters.js', 'content/filler.js', 'content/panel.js', 'content/content.js'];
const ORDER = { 'lib/util.js': 0, 'lib/schema.js': 0, 'content/scanner.js': 1, 'content/matcher.js': 2,
  'content/adapters.js': 2, 'content/filler.js': 3, 'content/panel.js': 4, 'content/content.js': 5 };

(m.content_scripts || []).forEach((cs, i) => {
  (cs.js || []).forEach((f) => must(f, `content_scripts[${i}]`));
  (cs.css || []).forEach((f) => must(f, `content_scripts[${i}] css`));
  if (cs.world === 'MAIN' && (cs.run_at !== 'document_start' && cs.run_at !== 'document_end')) {
    warnings.push(`content_scripts[${i}] 是 MAIN world，建议 run_at=document_start`);
  }
  // 同一组内的加载顺序
  const js = cs.js || [];
  if (js.includes('content/content.js')) {
    const idx = js.map((f) => ORDER[f]).filter((n) => n !== undefined);
    for (let k = 1; k < idx.length; k++) {
      if (idx[k] < idx[k - 1]) {
        problems.push(`content_scripts[${i}] 加载顺序有误：${js.join(' -> ')}（依赖必须先加载）`);
      }
    }
    BARE_GLOBAL.forEach((f) => {
      if (!js.includes(f)) warnings.push(`content_scripts[${i}] 里缺少 ${f}`);
    });
  }
});

/* 5. web_accessible_resources */
(m.web_accessible_resources || []).forEach((war) => {
  (war.resources || []).forEach((r) => {
    if (r.includes('*')) return;
    must(r, 'web_accessible_resources');
  });
});

/* 6. HTML 里引用的脚本 / 样式 */
function walkHtml(dir) {
  fs.readdirSync(dir, { withFileTypes: true }).forEach((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (['node_modules', '.git', '.tools'].includes(e.name)) return;
      walkHtml(full);
    } else if (e.name.endsWith('.html')) {
      const html = fs.readFileSync(full, 'utf8');
      const refs = [
        ...html.matchAll(/<script[^>]+src=["']([^"']+)["']/g),
        ...html.matchAll(/<link[^>]+href=["']([^"']+)["']/g),
      ];
      refs.forEach((mm) => {
        const ref = mm[1];
        if (/^(https?:)?\/\//.test(ref)) return;
        const target = path.resolve(path.dirname(full), ref);
        if (!fs.existsSync(target)) {
          problems.push(`${path.relative(ROOT, full)} 引用了不存在的资源：${ref}`);
        }
      });
    }
  });
}
walkHtml(path.join(ROOT, 'popup'));
walkHtml(path.join(ROOT, 'options'));

/* 7. 危险项检查 */
const mStr = fs.readFileSync(mPath, 'utf8');
if (/"<all_urls>"/.test(mStr) && !/host_permissions/.test(mStr)) {
  problems.push('<all_urls> 应放在 host_permissions');
}
if (/content_security_policy/.test(mStr) && /unsafe-eval/.test(mStr)) {
  problems.push('CSP 里出现 unsafe-eval，商店会拒审');
}

/* 输出 */
console.log('=== 扩展静态校验 ===');
console.log(`检查通过的文件引用：${ok.length} 个`);
if (warnings.length) {
  console.log(`\n提示 (${warnings.length})：`);
  warnings.forEach((w) => console.log('  · ' + w));
}
if (problems.length) {
  console.log(`\n错误 (${problems.length})：`);
  problems.forEach((p) => console.log('  ✗ ' + p));
  process.exitCode = 1;
} else {
  console.log('\n没有发现问题 ✅');
}
