/**
 * 弹窗控制
 * 只做三件事：扫描当前页、一键填写、跳转到设置。
 */
const $ = (id) => document.getElementById(id);

function tip(msg, kind = '') {
  const t = $('tip');
  t.textContent = msg;
  t.className = 'tip ' + kind;
  t.classList.remove('hidden');
}

async function withTab(fn) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !/^https?:/.test(tab.url || '')) {
    tip('当前页面不是普通网页，无法注入。', 'warn');
    return null;
  }
  try {
    return await chrome.tabs.sendMessage(tab.id, fn);
  } catch (e) {
    tip('页面脚本还没就绪，刷新一下再试。', 'warn');
    return null;
  }
}

async function refresh() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  $('site').textContent = tab ? (tab.url || '').replace(/^https?:\/\//, '').slice(0, 40) : '—';

  const st = await withTab({ type: 'RAF_STATUS' }).catch(() => null);
  if (st) {
    $('s-fields').textContent = st.fields || 0;
    $('s-match').textContent = st.matches || 0;
  }

  const d = await new Promise((r) => chrome.storage.local.get(['raf_resume', 'raf_ai', 'raf_stats'], r));
  const items = RAF.SCHEMA.flatten(d.raf_resume || {});
  const total = RAF.SCHEMA.MODULES.reduce(
    (n, m) => n + m.fields.length * (m.mode === 'collection' ? 1 : 1), 0
  );
  const pct = Math.min(100, Math.round((items.length / total) * 100));
  $('completeness').textContent = `${items.length}/${total} 项 · ${pct}%`;
  $('bar').style.width = pct + '%';

  const ai = d.raf_ai || {};
  const p = ai.provider && RAF.llm?.PROVIDERS?.[ai.provider];
  $('ai-provider').textContent = ai.provider ? (p ? p.name : ai.provider) : '未配置';
  const s = d.raf_stats || {};
  $('ai-count').textContent = (s.match || 0) + (s.compose || 0) + (s.parse || 0);

  if (!items.length) tip('还没录入简历，点下方按钮先填数据。', 'warn');
}

$('btn-scan').onclick = async () => {
  const r = await withTab({ type: 'RAF_SCAN', show: false });
  if (!r) return;
  $('s-fields').textContent = r.fields;
  $('s-match').textContent = r.matches;
  if (r.needResume) tip('检测到表单，但简历是空的 —— 先去录入。', 'warn');
  else if (!r.fields) tip('这个页面没扫到表单控件。滚动一下让表单渲染出来再试。', 'warn');
  else tip(`扫到 ${r.fields} 个字段，匹配上 ${r.matches} 个。`, 'ok');
};

$('btn-fill').onclick = async () => {
  const r = await withTab({ type: 'RAF_FILL' });
  if (!r) return;
  $('s-fill').textContent = r.filled || 0;
  $('s-match').textContent = r.total || 0;
  if (!r.total) tip('没有可填的字段，先点「扫描表单」。', 'warn');
  else if (r.failed) tip(`已填 ${r.filled} 项，${r.partial} 项存疑，${r.failed} 项失败。点开页面面板逐项核对。`, 'warn');
  else tip(`已填写 ${r.filled} 项。`, 'ok');
};

$('btn-ai').onclick = async () => {
  const r = await withTab({ type: 'RAF_AI_MATCH' });
  if (!r) return;
  if (r.needKey) tip('没配置 AI。去设置页填你自己的 API Key —— 用自己的 Key 就没有次数限制。', 'warn');
  else if (r.error) tip('AI 调用失败：' + r.error, 'err');
  else if (r.added) tip(`AI 补匹配了 ${r.added} 个字段，点「一键填写」写入。`, 'ok');
  else tip('AI 也没找到更多可映射字段。', '');
};

$('btn-panel').onclick = () => withTab({ type: 'RAF_TOGGLE' });
$('btn-options').onclick = () => chrome.runtime.openOptionsPage();

refresh();
