/**
 * 后台服务（Service Worker）
 *
 * 这里刻意没有做成"中转服务器"：
 *   - 没有账号体系、没有登录校验、没有次数统计上限
 *   - AI 请求由浏览器直接打到你填的那家厂商
 *   - 唯一做的事是拼 prompt + 解析返回
 *
 * 本地只记一个调用次数，纯粹给你自己看用量，不构成任何限制。
 */
// importScripts 的路径解析在不同 Chrome 版本上对 ".." 的处理有差异，两条路都试一次
try {
  importScripts('../lib/util.js', '../lib/schema.js', '../lib/llm.js');
} catch (e) {
  importScripts('/lib/util.js', '/lib/schema.js', '/lib/llm.js');
}

const RAF = self.RAF;

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get(['raf_settings'], (d) => {
    if (!d.raf_settings) {
      chrome.storage.local.set({
        raf_settings: { autoScan: true, autoShowPanel: true, fillDelay: 120, minFields: 3 },
      });
    }
  });
});

/* --------------------------- 提示词 --------------------------- */

const MATCH_SYSTEM = `你是一个网页招聘表单字段匹配引擎。
任务：把页面上的表单控件，映射到简历里的字段。

规则：
1. 只输出纯 JSON，格式固定为 {"mapping": {"简历字段路径": 控件下标}}。
2. 控件下标必须是输入里 fields[].i 的值，不能编造。
3. 一个控件最多出现一次；一个简历字段也最多用一次。
4. 只有把握时才映射。语义不明确、看起来是验证码/搜索框/协议勾选/附件上传的，一律跳过。
5. 中文标签要按中文语义理解，注意别名：手机号≈联系电话≈联系方式；邮箱≈电子邮箱≈E-mail；毕业院校≈学校≈就读院校。
6. 如果段落标题（section）提示了模块（教育/工作/项目/获奖），优先匹配该模块下的字段。
7. 日期类只映射日期类，不要拿日期控件去接文本字段。
8. 没有任何可映射项时，返回 {"mapping": {}}。`;

const COMPOSE_SYSTEM = `你是求职助手。根据给定的候选人简历信息，为网页上的一个问题写出合适的回答。
要求：
1. 只输出回答正文，不要解释、不要前缀、不要 Markdown 标题。
2. 中文，语气自然、具体，避免空话套话。
3. 严格基于简历事实，不要编造经历或数据。
4. 长度贴合问题：开放问答题 120-260 字；自我介绍 150-300 字；简短字段一句话。`;

/* ------------------------- 字段匹配 ------------------------- */

async function handleMatch(payload, url) {
  const cfg = await getAI();
  if (!cfg.ok) return { ok: false, error: cfg.error };

  const user = [
    `当前站点：${url || '未知'}`,
    ``,
    `【页面控件列表】(i 为下标)`,
    JSON.stringify(payload.fields),
    ``,
    `【简历字段列表】(k 为路径)`,
    JSON.stringify(payload.resumeKeys),
    ``,
    `请输出 {"mapping": {...}}`,
  ].join('\n');

  try {
    const text = await RAF.llm.chat(cfg, [
      { role: 'system', content: MATCH_SYSTEM },
      { role: 'user', content: user },
    ], { json: cfg.provider !== 'gemini' && cfg.provider !== 'claude', temperature: 0, maxTokens: 2000 });

    const parsed = RAF.llm.extractJSON(text);
    const mapping = (parsed && parsed.mapping) || {};
    bumpStat('match');
    return { ok: true, mapping, raw: String(text).slice(0, 500) };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  }
}

/* ------------------------- 开放题生成 ------------------------- */

async function handleCompose(payload) {
  const cfg = await getAI();
  if (!cfg.ok) return { ok: false, error: cfg.error };

  const user = [
    `【问题/字段标签】${payload.label}`,
    payload.context ? `【上下文】${payload.context}` : '',
    payload.maxLen ? `【字数限制】约 ${payload.maxLen} 字` : '',
    ``,
    `【候选人简历信息】`,
    payload.resumeText || '（暂无）',
  ].filter(Boolean).join('\n');

  try {
    const text = await RAF.llm.chat(cfg, [
      { role: 'system', content: COMPOSE_SYSTEM },
      { role: 'user', content: user },
    ], { temperature: 0.5, maxTokens: 1200 });
    bumpStat('compose');
    return { ok: true, text: String(text).trim() };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  }
}

/* ------------------------- 简历文本解析 ------------------------- */

const PARSE_SYSTEM = `你是简历结构化解析器。
把用户粘贴的简历原文，整理成指定 JSON 结构。
规则：
1. 只输出纯 JSON，不要任何解释文字。
2. 字段结构必须严格遵循给定的骨架，缺失的留空字符串 ""。
3. 日期统一用 "YYYY-MM" 或 "YYYY-MM-DD"。
4. 集合类模块（education/work/project/internship/award/certificate/language/family）用数组，按原文顺序排列。
5. 不要臆造内容，原文没有的就空着。`;

async function handleParseResume(payload) {
  const cfg = await getAI();
  if (!cfg.ok) return { ok: false, error: cfg.error };

  const skeleton = {};
  RAF.SCHEMA.MODULES.forEach((m) => {
    skeleton[m.key] = m.mode === 'collection'
      ? [RAF.SCHEMA.emptyEntry(m)]
      : RAF.SCHEMA.emptyEntry(m);
  });

  const user = [
    `【目标 JSON 骨架】`,
    JSON.stringify(skeleton),
    ``,
    `【简历原文】`,
    String(payload.text || '').slice(0, 12000),
    ``,
    `请输出填充后的 JSON。`,
  ].join('\n');

  try {
    const text = await RAF.llm.chat(cfg, [
      { role: 'system', content: PARSE_SYSTEM },
      { role: 'user', content: user },
    ], { json: cfg.provider !== 'gemini' && cfg.provider !== 'claude', temperature: 0, maxTokens: 6000 });
    const data = RAF.llm.extractJSON(text);
    if (!data || typeof data !== 'object') return { ok: false, error: '模型返回的不是合法 JSON' };
    bumpStat('parse');
    return { ok: true, data: normalizeResume(data) };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  }
}

/** 按 schema 补齐缺失模块/字段，避免后面取值时炸 */
function normalizeResume(data) {
  const out = RAF.SCHEMA.emptyResume();
  RAF.SCHEMA.MODULES.forEach((m) => {
    const src = data[m.key];
    if (m.mode === 'collection') {
      const arr = Array.isArray(src) ? src : src ? [src] : [];
      out[m.key] = arr.length
        ? arr.map((e) => {
            const o = RAF.SCHEMA.emptyEntry(m);
            m.fields.forEach((f) => { if (e && e[f.key] != null) o[f.key] = String(e[f.key]); });
            return o;
          })
        : [RAF.SCHEMA.emptyEntry(m)];
    } else {
      const o = RAF.SCHEMA.emptyEntry(m);
      const s = src && !Array.isArray(src) ? src : {};
      m.fields.forEach((f) => { if (s[f.key] != null) o[f.key] = String(s[f.key]); });
      out[m.key] = o;
    }
  });
  return out;
}

/* ------------------------- 连通性测试 ------------------------- */

async function handleTest(cfgOverride) {
  const cfg = cfgOverride || (await getAI());
  if (!cfg.ok) return { ok: false, error: cfg.error };
  try {
    const text = await RAF.llm.chat(cfg, [
      { role: 'system', content: '只回复一个字：好' },
      { role: 'user', content: 'ping' },
    ], { temperature: 0, maxTokens: 16 });
    return { ok: true, text: String(text).trim().slice(0, 80) };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  }
}

/* ------------------------- 配置与统计 ------------------------- */

function getAI() {
  return new Promise((resolve) => {
    chrome.storage.local.get(['raf_ai'], (d) => {
      const a = d.raf_ai || {};
      const p = (a.provider && RAF.llm.PROVIDERS[a.provider]) || RAF.llm.PROVIDERS.custom;
      if (!a.provider) return resolve({ ok: false, error: '还没选择服务商' });
      if (!a.apiKey && !p.noKey) return resolve({ ok: false, error: '还没填 API Key' });
      resolve({
        ok: true,
        provider: a.provider,
        adapter: p.adapter,
        baseURL: a.baseURL || p.baseURL,
        model: a.model || p.defaultModel,
        apiKey: a.apiKey || '',
      });
    });
  });
}

/** 纯本地计数，用于你自己看用量。没有任何拦截逻辑。 */
function bumpStat(kind) {
  chrome.storage.local.get(['raf_stats'], (d) => {
    const s = d.raf_stats || { match: 0, compose: 0, parse: 0, since: Date.now() };
    s[kind] = (s[kind] || 0) + 1;
    s.last = Date.now();
    chrome.storage.local.set({ raf_stats: s });
  });
}

/* ------------------------- 消息路由 ------------------------- */

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  const t = msg && msg.type;

  if (t === 'RAF_OPEN_OPTIONS') {
    chrome.runtime.openOptionsPage();
    sendResponse({ ok: true });
    return false;
  }
  if (t === 'RAF_LLM_MATCH') {
    handleMatch(msg.payload, msg.url).then(sendResponse);
    return true;
  }
  if (t === 'RAF_LLM_COMPOSE') {
    handleCompose(msg.payload).then(sendResponse);
    return true;
  }
  if (t === 'RAF_PARSE_RESUME') {
    handleParseResume(msg.payload).then(sendResponse);
    return true;
  }
  if (t === 'RAF_TEST_AI') {
    handleTest(msg.cfg).then(sendResponse);
    return true;
  }
  if (t === 'RAF_STATS') {
    chrome.storage.local.get(['raf_stats'], (d) => sendResponse({ ok: true, stats: d.raf_stats || {} }));
    return true;
  }
  return false;
});
