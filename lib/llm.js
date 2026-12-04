/**
 * LLM 接入层
 *
 * 设计原则：
 *  1. 扩展不含任何账号体系 —— Key 存在本机 chrome.storage.local，请求直接从浏览器发出去，
 *     厂商是谁、额度多少全由你自己决定，所以**没有"次数限制"这回事**。
 *  2. OpenAI 兼容协议的厂商共用一套适配器，剩下的（Claude / Gemini）单独适配。
 *  3. 支持自定义端点（反代、内网网关、Ollama、vLLM 都行）。
 */
(function (global) {
  'use strict';
  const RAF = (global.RAF = global.RAF || {});

  const PROVIDERS = {
    deepseek: {
      id: 'deepseek', name: 'DeepSeek', adapter: 'openai',
      baseURL: 'https://api.deepseek.com/v1',
      models: ['deepseek-chat', 'deepseek-reasoner'],
      defaultModel: 'deepseek-chat',
      keyURL: 'https://platform.deepseek.com/api_keys',
      note: '便宜好用，JSON 输出稳定，推荐作为默认。',
    },
    kimi: {
      id: 'kimi', name: 'Kimi (月之暗面)', adapter: 'openai',
      baseURL: 'https://api.moonshot.cn/v1',
      models: ['moonshot-v1-8k', 'moonshot-v1-32k', 'moonshot-v1-128k'],
      defaultModel: 'moonshot-v1-8k',
      keyURL: 'https://platform.moonshot.cn/console/api-keys',
      note: '长上下文，表单很复杂时用。',
    },
    qwen: {
      id: 'qwen', name: '通义千问 (阿里)', adapter: 'openai',
      baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      models: ['qwen-plus', 'qwen-turbo', 'qwen-max', 'qwen-long'],
      defaultModel: 'qwen-plus',
      keyURL: 'https://bailian.console.aliyun.com/?tab=model#/api-key',
      note: '国产，中文标签理解不错。',
    },
    zhipu: {
      id: 'zhipu', name: '智谱 GLM', adapter: 'openai',
      baseURL: 'https://open.bigmodel.cn/api/paas/v4',
      models: ['glm-4-flash', 'glm-4-air', 'glm-4-plus'],
      defaultModel: 'glm-4-flash',
      keyURL: 'https://open.bigmodel.cn/usercenter/apikeys',
      note: 'glm-4-flash 免费额度够日常用。',
    },
    doubao: {
      id: 'doubao', name: '豆包 (火山方舟)', adapter: 'openai',
      baseURL: 'https://ark.cn-beijing.volces.com/api/v3',
      models: [], defaultModel: '', modelRequired: true,
      keyURL: 'https://console.volcengine.com/ark',
      note: '模型填「推理接入点 ID」(ep-xxxxxx) 或模型名。',
    },
    siliconflow: {
      id: 'siliconflow', name: '硅基流动', adapter: 'openai',
      baseURL: 'https://api.siliconflow.cn/v1',
      models: ['Qwen/Qwen2.5-7B-Instruct', 'deepseek-ai/DeepSeek-V3', 'THUDM/glm-4-9b-chat'],
      defaultModel: 'Qwen/Qwen2.5-7B-Instruct',
      keyURL: 'https://cloud.siliconflow.cn/account/ak',
      note: '聚合平台，可选模型多。',
    },
    openai: {
      id: 'openai', name: 'OpenAI', adapter: 'openai',
      baseURL: 'https://api.openai.com/v1',
      models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1'],
      defaultModel: 'gpt-4o-mini', allowCustomBase: true,
      keyURL: 'https://platform.openai.com/api-keys',
      note: '支持自定义 API 地址（反代 / Azure 兼容网关）。',
    },
    claude: {
      id: 'claude', name: 'Claude (Anthropic)', adapter: 'claude',
      baseURL: 'https://api.anthropic.com/v1',
      models: ['claude-3-5-haiku-latest', 'claude-sonnet-4-5', 'claude-3-7-sonnet-latest'],
      defaultModel: 'claude-3-5-haiku-latest',
      keyURL: 'https://console.anthropic.com/settings/keys',
      note: '注意：Anthropic 默认屏蔽浏览器直连，需自配代理网关。',
    },
    gemini: {
      id: 'gemini', name: 'Gemini (Google)', adapter: 'gemini',
      baseURL: 'https://generativelanguage.googleapis.com/v1beta',
      models: ['gemini-2.0-flash', 'gemini-2.5-flash', 'gemini-2.5-pro'],
      defaultModel: 'gemini-2.0-flash',
      keyURL: 'https://aistudio.google.com/apikey',
      note: '有免费额度，国内网络需自备代理。',
    },
    ollama: {
      id: 'ollama', name: '本地 Ollama', adapter: 'openai',
      baseURL: 'http://localhost:11434/v1',
      models: ['qwen2.5:7b', 'llama3.1:8b', 'gemma2:9b'],
      defaultModel: 'qwen2.5:7b', allowCustomBase: true, noKey: true,
      keyURL: 'https://ollama.com',
      note: '完全本地跑，不花一分钱也不外发数据。需先 ollama serve。',
    },
    custom: {
      id: 'custom', name: '自定义端点', adapter: 'openai',
      baseURL: '', models: [], defaultModel: '', modelRequired: true, allowCustomBase: true,
      keyURL: '',
      note: '任何 OpenAI 兼容接口：vLLM / OneAPI / 公司内网网关 / 代理商。',
    },
  };

  /* --------------------------- OpenAI 兼容 --------------------------- */

  async function callOpenAI(cfg, messages, opts = {}) {
    const base = (cfg.baseURL || '').replace(/\/+$/, '');
    const url = `${base}/chat/completions`;
    const body = {
      model: cfg.model,
      messages,
      temperature: opts.temperature ?? 0.1,
      max_tokens: opts.maxTokens ?? 4000,
      stream: false,
    };
    if (opts.json) body.response_format = { type: 'json_object' };

    const headers = { 'Content-Type': 'application/json' };
    if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;

    const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
    if (!res.ok) {
      const t = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status} ${res.statusText} ${t.slice(0, 300)}`);
    }
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content ?? '';
    return typeof text === 'string' ? text : JSON.stringify(text);
  }

  /* ------------------------------ Claude ------------------------------ */

  async function callClaude(cfg, messages, opts = {}) {
    const base = (cfg.baseURL || '').replace(/\/+$/, '');
    const url = `${base}/messages`;
    const sys = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
    const body = {
      model: cfg.model,
      max_tokens: opts.maxTokens ?? 4000,
      temperature: opts.temperature ?? 0.1,
      system: sys || undefined,
      messages: messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role, content: m.content })),
    };
    const headers = {
      'Content-Type': 'application/json',
      'x-api-key': cfg.apiKey || '',
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    };
    const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
    if (!res.ok) {
      const t = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status} ${res.statusText} ${t.slice(0, 300)}`);
    }
    const data = await res.json();
    const c = data?.content || [];
    return c.filter((x) => x.type === 'text').map((x) => x.text).join('');
  }

  /* ------------------------------ Gemini ------------------------------ */

  async function callGemini(cfg, messages, opts = {}) {
    const base = (cfg.baseURL || '').replace(/\/+$/, '');
    const model = cfg.model || 'gemini-2.0-flash';
    const url = `${base}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cfg.apiKey || '')}`;
    const sys = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
    const contents = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));

    const body = {
      systemInstruction: sys ? { parts: [{ text: sys }] } : undefined,
      contents,
      generationConfig: {
        temperature: opts.temperature ?? 0.1,
        maxOutputTokens: opts.maxTokens ?? 4000,
        responseMimeType: opts.json ? 'application/json' : undefined,
      },
    };
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) {
      const t = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status} ${res.statusText} ${t.slice(0, 300)}`);
    }
    const data = await res.json();
    return data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join('') || '';
  }

  const ADAPTERS = { openai: callOpenAI, claude: callClaude, gemini: callGemini };

  /** 统一入口 */
  async function chat(cfg, messages, opts = {}) {
    const p = PROVIDERS[cfg.provider] || PROVIDERS.custom;
    const adapter = ADAPTERS[cfg.adapter || p.adapter] || callOpenAI;
    const merged = {
      provider: cfg.provider,
      adapter: cfg.adapter || p.adapter,
      baseURL: cfg.baseURL || p.baseURL,
      model: cfg.model || p.defaultModel,
      apiKey: cfg.apiKey || '',
    };
    if (!merged.model) throw new Error('请先填写模型名称');
    if (!merged.baseURL) throw new Error('请先填写 API 地址');
    if (!merged.apiKey && !p.noKey) throw new Error('请先填写 API Key');
    return adapter(merged, messages, opts);
  }

  /** 从模型输出里抠出 JSON（模型偶尔爱裹 ```json 或加前后废话） */
  function extractJSON(text) {
    if (!text) return null;
    let s = String(text).trim();
    s = s.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
    const first = s.search(/[[{]/);
    if (first > 0) s = s.slice(first);
    try {
      return JSON.parse(s);
    } catch (_) {
      // 找最后一个 } 或 ] 截断再试
      for (const end of [s.lastIndexOf('}'), s.lastIndexOf(']')]) {
        if (end > 0) {
          try { return JSON.parse(s.slice(0, end + 1)); } catch (_) {}
        }
      }
      return null;
    }
  }

  RAF.llm = { PROVIDERS, chat, extractJSON };
})(typeof window !== 'undefined' ? window : self);
