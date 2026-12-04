# 简历自动填写助手

自动识别招聘网页的表单字段，一键把简历写进去。

- **无登录、无账号、无次数限制**
- 本地同义词匹配是主力，不联网、不限次、零延迟
- AI 只在本地没匹配上时兜底，用**你自己的 API Key**，请求从浏览器直连厂商
- 数据只存本机 `chrome.storage.local`，不上传任何服务器

---

## 获取

```bash
git clone https://github.com/gegu6705-lab/resume-auto-filler.git
```

不用 git 的话，在[仓库页](https://github.com/gegu6705-lab/resume-auto-filler)点 **Code → Download ZIP** 解压。

> 解压后会多一层目录，`chrome://extensions` 里要选**包含 `manifest.json` 的那一层**，不是外层。

## 安装

1. 打开 Chrome，地址栏输入 `chrome://extensions`
2. 右上角打开 **开发者模式**
3. 点 **加载已解压的扩展程序**，选择本目录（含 `manifest.json` 的那层）
4. 装好后点扩展图标 → **填写简历 / 设置**，先把简历数据录进去

> Edge 同理：`edge://extensions` → 开发人员模式 → 加载解压缩的扩展。

## 使用

1. 打开任意招聘网站的简历投递页
2. 页面右下角会出现悬浮面板（也可能自动弹出）
3. 点 **一键填写**，匹配上的字段会依次写入，写入后标绿
4. 标黄的点一下定位到那个字段，手动核对一下就行

### 三个按钮的区别

| 按钮 | 说明 |
|---|---|
| **重新扫描** | 重新扫一遍页面。招聘页很多是异步渲染的，字段没扫全就点这个 |
| **一键填写** | 执行写入。只填本地匹配上的字段 |
| **AI 补匹配** | 把本地没匹配上的字段丢给模型判断映射关系，**先点这个再点一键填写** |

## AI 配置（可选）

设置页 → **AI 设置** → 选服务商 → 填 API Key → **测试连通性** → **保存**。

| 服务商 | 说明 |
|---|---|
| DeepSeek | 便宜稳定，推荐默认 |
| 智谱 GLM | `glm-4-flash` 有免费额度 |
| 通义千问 / Kimi / 硅基流动 | 国产替代 |
| 豆包（火山方舟） | 模型名要填推理接入点 `ep-xxxxxx` |
| Gemini | 有免费额度，国内需代理 |
| OpenAI / Claude | 需要能访问的网络环境 |
| **本地 Ollama** | 完全离线，不花钱也不外发数据 |

**不配也完全能用。** 本地词典覆盖了绝大多数常见招聘表单字段（姓名、电话、邮箱、学历、院校、专业、起止时间、公司、职位、项目……），AI 只是用来兜底一些生僻的自研系统字段。

设置页还有 **粘贴简历自动识别**：把简历全文粘进去，自动整理成结构化数据（这一步需要 AI）。

## 迁移 / 备份

- **导出备份**：下载 JSON。**API Key 不会被导出**
- **导入 JSON**：新机器上导入即可，本机原来的 Key 保留

---

## 架构

```
manifest.json              MV3 清单
js/background.js           service worker：AI 调用代理（无账号、无配额、无中转服务器）
lib/
  schema.js                简历数据模型 + 字段同义词词典（11 模块 200+ 字段）
  util.js                  文本归一化、DOM 路径、日期格式化
  llm.js                   多厂商 LLM 适配（openai 兼容 / claude / gemini）
content/
  bridge.js                MAIN world 桥接，用于调页面自身的富文本实例
  scanner.js               表单扫描 + 标签提取 + 段落上下文消歧
  matcher.js               本地语义匹配打分引擎
  adapters.js              控件适配器（原生/自定义下拉、级联、日期、富文本）
  filler.js                填值编排 + 回读校验 + 高亮
  panel.js                 页面悬浮面板
  content.js               主控：消息路由、自动扫描、SPA 路由监听
popup/                     扩展弹窗
options/                   设置页（简历编辑 + AI 配置）
css/content.css            高亮样式 + 面板样式
test/                      测试套件
```

### 填充是怎么生效的

现代招聘页基本是 React / Vue 渲染的受控组件，直接 `el.value = x` 会被框架忽略。正确做法是走**原型上的原生 setter**：

```js
const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
setter.call(el, value);                                   // 绕过框架挂的实例 setter
el.dispatchEvent(new Event('input',  { bubbles: true })); // 通知框架
el.dispatchEvent(new Event('change', { bubbles: true }));
```

下拉、级联、日期选择器这类点不开就选不了的自定义控件，走"点击展开 → 等浮层 → 按文本匹配选项 → 点击"的流程。

---

## 测试

```bash
node test/validate.js      # 静态校验：manifest 与资源引用是否自洽
node test/match.test.js    # 匹配引擎单测：33 个真实表单标签，看命中率与误报
node test/e2e.test.js      # 端到端：真 Chrome + 真 content script + 仿真招聘表单
```

`test/e2e.test.js` 会把 `content/` 下的真实源码按 manifest 顺序注入一个真实 Chrome 页面执行，
只给 `chrome.storage` / `chrome.runtime` 打桩，然后断言 24 个控件是否都填对了。
（Chrome 137+ 已禁止命令行 `--load-extension`，所以用注入源码的方式跑，被测代码零改动。）

`test/fixture/form.html` 是仿真招聘表单，覆盖 7 种典型写法：
`label[for]`、React 受控组件、表格左邻单元格标签、表单项容器 + 前后兄弟、
原生下拉/单选/多行、Ant Design 风格点击型下拉、年月输入，外加搜索框/验证码/推荐码/协议勾选四类噪音项。

## 已知限制

- 只注入顶层文档（`all_frames: false`）。如果表单在 iframe 里，扫不到
- 富文本编辑器依赖注入 `bridge.js` 到 MAIN world，CKEditor 4/5、TinyMCE 支持较好；高度定制化的自研编辑器可能只能写进 DOM，页面内部状态不一定同步
- 城市/学校这类级联选择器需要简历里填的成分和目标选项文本对得上（比如简历写"广州"，选项是"广东省/广州市"，会按包含关系匹配）
