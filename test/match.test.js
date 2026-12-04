/**
 * 匹配引擎离线测试
 * 用一组仿真招聘表单标签（参考 51job / 智联 / Moka / 北森 的常见写法）验证命中率。
 * 运行： node test/match.test.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const ctx = { console, setTimeout, clearTimeout };
ctx.window = ctx;
ctx.self = ctx;
ctx.globalThis = ctx;
vm.createContext(ctx);

['lib/util.js', 'lib/schema.js', 'content/matcher.js'].forEach((f) => {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
});

const { SCHEMA, matcher } = ctx.window.RAF;

/* ------------------------- 一份测试简历 ------------------------- */
const resume = SCHEMA.emptyResume();
Object.assign(resume.personal, {
  name: '张知行',
  gender: '男',
  birth_date: '2002-05-18',
  phone: '13800138000',
  email: 'zhangzhixing@example.com',
  wechat_id: 'zzx_2002',
  address: '广东省广州市天河区',
  highest_degree: '硕士',
  graduate_school: '华南理工大学',
  graduation_major: '建筑学',
  graduation_time: '2027-06',
  political_status: '共青团员',
  native_place: '湖南长沙',
  self_introduction: '建筑学硕士，专注城市公共空间设计，参与过三个实际落地项目。',
  english_level: 'CET-6',
});

resume.education = [
  { school: '华南理工大学', major: '建筑学', degree: '硕士', start_date: '2024-09', end_date: '2027-06', gpa: '3.8' },
  { school: '湖南大学', major: '建筑学', degree: '本科', start_date: '2020-09', end_date: '2024-06', gpa: '3.6' },
];

resume.work = [
  {
    company: '广州市设计院', position: '建筑设计实习生', department: '方案所',
    start_date: '2023-07', end_date: '2023-10',
    description: '参与某中学改扩建方案，负责总平面与立面深化，图纸通过甲方评审。',
  },
];

resume.project = [
  { name: '城中村微更新研究', role: '负责人', start_date: '2024-03', end_date: '2025-01', description: '基于实地调研提出微更新策略。' },
];

resume.intention = { target_position: '建筑设计岗', preferred_city: '广州', expected_salary: '面议' };

/* ------------------------- 仿真表单 ------------------------- */
function F(index, kind, label, extra = {}) {
  return Object.assign({
    index, kind, label, placeholder: '', name: '', id: '', section: '', options: [], target: {}, el: {},
  }, extra);
}

const fields = [
  // —— 基本信息 ——
  F(0, 'text', '姓名*', { section: '个人信息', name: 'name' }),
  F(1, 'radio', '性别', { section: '个人信息', options: ['男', '女'] }),
  F(2, 'datepicker', '出生日期', { section: '个人信息' }),
  F(3, 'text', '联系电话', { section: '个人信息', name: 'mobile' }),
  F(4, 'text', '电子邮箱', { section: '个人信息', inputType: 'email' }),
  F(5, 'text', '微信', { section: '个人信息' }),
  F(6, 'text', '现居住地址', { section: '个人信息' }),
  F(7, 'select', '最高学历', { section: '个人信息', options: ['本科', '硕士', '博士'] }),
  F(8, 'text', '政治面貌', { section: '个人信息' }),
  F(9, 'text', '籍贯', { section: '个人信息' }),

  // —— 教育背景（两条）——
  F(10, 'text', '毕业院校', { section: '教育背景' }),
  F(11, 'text', '所学专业', { section: '教育背景' }),
  F(12, 'select', '学历', { section: '教育背景', options: ['本科', '硕士', '博士'] }),
  F(13, 'month', '入学时间', { section: '教育背景' }),
  F(14, 'month', '毕业时间', { section: '教育背景' }),
  F(15, 'text', 'GPA', { section: '教育背景', placeholder: '平均绩点' }),

  F(16, 'text', '学校名称', { section: '教育背景' }),
  F(17, 'text', '专业名称', { section: '教育背景' }),
  F(18, 'month', '开始时间', { section: '教育背景' }),
  F(19, 'month', '结束时间', { section: '教育背景' }),

  // —— 实习/工作 ——
  F(20, 'text', '公司名称', { section: '工作经历', name: 'companyName' }),
  F(21, 'text', '职位名称', { section: '工作经历', name: 'positionName' }),
  F(22, 'text', '所属部门', { section: '工作经历' }),
  F(23, 'month', '入职时间', { section: '工作经历' }),
  F(24, 'month', '离职时间', { section: '工作经历' }),
  F(25, 'textarea', '工作职责', { section: '工作经历' }),

  // —— 项目 ——
  F(26, 'text', '项目名称', { section: '项目经历' }),
  F(27, 'text', '担任角色', { section: '项目经历' }),
  F(28, 'textarea', '项目描述', { section: '项目经历' }),

  // —— 求职意向 ——
  F(29, 'text', '期望职位', { section: '求职意向' }),
  F(30, 'text', '期望工作地点', { section: '求职意向' }),
  F(31, 'text', '期望薪资', { section: '求职意向' }),

  // —— 开放题 + 噪音 ——
  F(32, 'textarea', '自我评价', { section: '其他' }),
  F(33, 'text', '  ', { placeholder: '搜索职位关键词', section: '' }),
  F(34, 'text', '', { placeholder: '请输入验证码', section: '' }),
  F(35, 'text', '推荐码', { placeholder: '选填' }),
  F(36, 'checkbox', '我已阅读并同意《隐私政策》', { name: 'agree' }),
];

/* ------------------------- 期望结果 ------------------------- */
const expect = {
  0: 'personal.name',
  1: 'personal.gender',
  2: 'personal.birth_date',
  3: 'personal.phone',
  4: 'personal.email',
  5: 'personal.wechat_id',
  6: 'personal.address',
  7: 'personal.highest_degree',
  8: 'personal.political_status',
  9: 'personal.native_place',
  10: 'education[0].school',
  11: 'education[0].major',
  12: 'education[0].degree',
  13: 'education[0].start_date',
  14: 'education[0].end_date',
  15: 'education[0].gpa',
  16: 'education[1].school',
  17: 'education[1].major',
  18: 'education[1].start_date',
  19: 'education[1].end_date',
  20: 'work[0].company',
  21: 'work[0].position',
  22: 'work[0].department',
  23: 'work[0].start_date',
  24: 'work[0].end_date',
  25: 'work[0].description',
  26: 'project[0].name',
  27: 'project[0].role',
  28: 'project[0].description',
  29: 'intention.target_position',
  30: 'intention.preferred_city',
  31: 'intention.expected_salary',
  32: 'personal.self_introduction',
  // 33/34/35/36 期望不匹配
};

/* ------------------------- 跑测试 ------------------------- */
const results = matcher.match(fields, resume);
const byIndex = new Map(results.map((r) => [r.field.index, r]));

let pass = 0, fail = 0, wrong = [], falsePositive = [];

Object.entries(expect).forEach(([idx, wantPath]) => {
  const got = byIndex.get(Number(idx));
  if (!got) {
    fail++; wrong.push(`  缺  [${idx}] 期望 ${wantPath}，实际：未匹配`);
  } else if (got.item.path === wantPath) {
    pass++;
  } else {
    fail++; wrong.push(`  错  [${idx}] 期望 ${wantPath}，实际 ${got.item.path}（score=${got.score} via=${got.via}）`);
  }
});

[33, 34, 35, 36].forEach((i) => {
  const got = byIndex.get(i);
  if (got) falsePositive.push(`  误  [${i}] "${got.field.label || got.field.placeholder}" 被匹配到 ${got.item.path}（score=${got.score}）`);
});

console.log('=== 匹配结果 ===');
results.forEach((r) => {
  const tag = r.field.label || r.field.placeholder || r.field.name;
  console.log(
    `[${String(r.field.index).padStart(2)}] ${String(tag).padEnd(18)} -> ${r.item.path.padEnd(32)} ` +
    `score=${String(r.score).padStart(3)} via=${r.via}`
  );
});

console.log('\n=== 计分 ===');
console.log(`命中 ${pass} / ${Object.keys(expect).length}，错/漏 ${fail}`);
console.log(`误报 ${falsePositive.length}`);
if (wrong.length) { console.log('\n问题项：'); wrong.forEach((w) => console.log(w)); }
if (falsePositive.length) { console.log('\n误报项：'); falsePositive.forEach((w) => console.log(w)); }

const pct = Math.round((pass / Object.keys(expect).length) * 100);
console.log(`\n准确率 ${pct}%`);
process.exitCode = fail === 0 && falsePositive.length === 0 ? 0 : 1;
