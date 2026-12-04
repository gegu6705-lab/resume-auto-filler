/**
 * 简历数据模型 + 字段同义词词典
 *
 * 匹配的主心骨：每个字段除了标准名，还带一组同义词/别名，
 * 用来覆盖各家招聘系统千奇百怪的标签写法（"手机号" / "联系电话" / "Mobile" / "联系方式"）。
 *
 * field.type 说明：
 *   text      单行文本
 *   textarea  多行文本
 *   date      日期
 *   month     年月
 *   monthRange 年月区间
 *   select    下拉单选（带 options 候选）
 *   radio     单选按钮组
 *   number    数字
 *   bool      是/否
 */
(function (global) {
  'use strict';

  const RAF = (global.RAF = global.RAF || {});

  /* ------------------------------------------------------------------ *
   * 通用候选值（下拉/单选常用）
   * ------------------------------------------------------------------ */
  const OPT = {
    gender: ['男', '女'],
    degree: ['博士', '硕士', '本科', '大专', '高中', '中专', '初中', '其他'],
    academicDegree: ['博士', '硕士', '学士', '无'],
    political: ['中共党员', '中共预备党员', '共青团员', '群众', '民主党派'],
    marital: ['未婚', '已婚', '离异', '丧偶'],
    yesNo: ['是', '否'],
    englishLevel: ['CET-4', 'CET-6', 'TEM-4', 'TEM-8', 'IELTS', 'TOEFL', 'TOEIC', '无'],
    proficiency: ['精通', '熟练', '良好', '一般', '入门'],
    workStatus: ['在职', '离职', '应届生', '在校学生', '自由职业'],
  };

  /* ------------------------------------------------------------------ *
   * 模块定义
   * mode: single 单条 / collection 多条（表单里常出现"添加一段经历"）
   * ------------------------------------------------------------------ */
  const MODULES = [
    /* ============================ 个人信息 ============================ */
    {
      key: 'personal',
      label: '个人信息',
      mode: 'single',
      fields: [
        { key: 'name', label: '姓名', type: 'text', syn: ['姓名', '名字', '真实姓名', '中文名', '学生姓名', '您的姓名', 'name', 'fullname', 'full name', 'realname', 'chinesename'] },
        { key: 'english_name', label: '英文名', type: 'text', syn: ['英文名', '英文名称', 'englishname', 'english name'] },
        { key: 'gender', label: '性别', type: 'radio', options: OPT.gender, syn: ['性别', 'gender', 'sex'] },
        { key: 'birth_date', label: '出生日期', type: 'date', syn: ['出生日期', '生日', '出生年月', '出生时间', 'birthday', 'birth date', 'date of birth', 'dob'] },
        { key: 'age', label: '年龄', type: 'number', syn: ['年龄', '周岁', 'age'] },
        { key: 'phone', label: '手机号', type: 'text', inputType: 'tel', syn: ['手机号', '手机号码', '联系电话', '联系方式', '手机', '移动电话', '电话号码', '联系电话号码', '本人手机', 'phone', 'mobile', 'tel', 'cellphone', 'contactnumber', 'phonenumber', 'mobilenumber'] },
        { key: 'email', label: '邮箱', type: 'text', inputType: 'email', syn: ['邮箱', '电子邮箱', '电子邮件', '邮箱地址', '联系邮箱', 'email', 'e-mail', 'mail', 'emailaddress'] },
        { key: 'wechat_id', label: '微信号', type: 'text', syn: ['微信号', '微信', 'wechat', 'weixin', 'wechatid'] },
        { key: 'qq_id', label: 'QQ号', type: 'text', syn: ['qq', 'qq号', 'qq号码', 'qqnumber'] },
        { key: 'id_card', label: '身份证号', type: 'text', syn: ['身份证号', '身份证号码', '身份证', '证件号码', '证件号', 'idcard', 'id number', 'identity'] },
        { key: 'id_type', label: '证件类型', type: 'select', syn: ['证件类型', '证件类别', 'idtype'] },
        { key: 'ethnicity', label: '民族', type: 'select', syn: ['民族', '民族成分', 'ethnicity', 'nation', 'ethnic'] },
        { key: 'nationality', label: '国籍', type: 'text', syn: ['国籍', '国家', 'nationality', 'country'] },
        { key: 'political_status', label: '政治面貌', type: 'select', options: OPT.political, syn: ['政治面貌', '政治成分', '政治身份', 'politicalstatus', 'political'] },
        { key: 'marital_status', label: '婚姻状况', type: 'select', options: OPT.marital, syn: ['婚姻状况', '婚姻状态', '是否已婚', 'maritalstatus', 'marriage'] },
        { key: 'native_place', label: '籍贯', type: 'text', syn: ['籍贯', '籍贯地', '祖籍', 'nativeplace', 'ancestralhome'] },
        { key: 'origin_place', label: '生源地', type: 'text', syn: ['生源地', '生源所在地', 'originplace'] },
        { key: 'household_address', label: '户口所在地', type: 'text', syn: ['户口所在地', '户籍所在地', '户籍地址', '户口地址', '户籍', 'household', 'domicile', 'permanentaddress'] },
        { key: 'address', label: '现居地址', type: 'text', syn: ['现居地址', '居住地址', '通讯地址', '家庭住址', '详细地址', '现居住地', '通讯住址', '联系地址', '住址', '常住地址', 'address', 'currentaddress', 'homeaddress', 'contactaddress', 'residence'] },
        { key: 'postal_code', label: '邮政编码', type: 'text', syn: ['邮政编码', '邮编', 'postalcode', 'zipcode', 'zip'] },
        { key: 'height', label: '身高', type: 'number', syn: ['身高', 'height', 'stature'] },
        { key: 'weight', label: '体重', type: 'number', syn: ['体重', 'weight'] },
        { key: 'blood_type', label: '血型', type: 'select', syn: ['血型', 'bloodtype'] },
        { key: 'health_status', label: '健康状况', type: 'text', syn: ['健康状况', '健康状态', '身体状况', 'health', 'healthstatus'] },
        { key: 'personal_workspace_url', label: '个人主页', type: 'text', syn: ['个人主页', '个人网站', '博客地址', '作品集链接', 'github', 'github地址', '个人链接', '作品链接', 'portfolio', 'homepage', 'website', 'blog', 'personalwebsite'] },
        { key: 'highest_degree', label: '最高学历', type: 'select', options: OPT.degree, syn: ['最高学历', '学历', '最高学位', '文化程度', '教育程度', '学历层次', 'degree', 'education', 'highestdegree', 'educationlevel'] },
        { key: 'academic_degree', label: '学位', type: 'select', options: OPT.academicDegree, syn: ['学位', '学位名称', 'academicdegree'] },
        { key: 'graduate_school', label: '毕业院校', type: 'text', syn: ['毕业院校', '毕业学校', '毕业大学', '所在院校', '学校名称', '就读学校', 'graduateschool', 'school', 'university', 'college'] },
        { key: 'graduation_major', label: '所学专业', type: 'text', syn: ['所学专业', '专业', '就读专业', '毕业专业', '专业名称', 'major', 'specialty', 'discipline'] },
        { key: 'graduation_time', label: '毕业时间', type: 'month', syn: ['毕业时间', '毕业年份', '毕业日期', '预计毕业时间', 'graduationtime', 'graduationdate', 'graduatedate'] },
        { key: 'career_years', label: '工作年限', type: 'text', syn: ['工作年限', '工作经验', '工龄', '参加工作年限', '工作经验年限', 'yearsofexperience', 'workexperience', 'experienceyears'] },
        { key: 'work_status', label: '工作状态', type: 'select', options: OPT.workStatus, syn: ['工作状态', '当前状态', '求职状态', '目前状态', '在职状态', 'workstatus', 'jobstatus'] },
        { key: 'english_level', label: '英语等级', type: 'select', options: OPT.englishLevel, syn: ['英语等级', '英语水平', '外语等级', '外语水平', '英语能力', 'englishlevel', 'englishproficiency'] },
        { key: 'self_introduction', label: '自我评价', type: 'textarea', syn: ['自我评价', '自我介绍', '个人评价', '个人简介', '自我描述', '个人总结', '评价', 'selfintroduction', 'selfevaluation', 'summary', 'personalprofile'] },
        { key: 'personal_advantages', label: '个人优势', type: 'textarea', syn: ['个人优势', '我的优势', '核心优势', '优势', 'advantages', 'strengths'] },
        { key: 'hobbies', label: '兴趣爱好', type: 'textarea', syn: ['兴趣爱好', '爱好', '特长爱好', '兴趣', 'hobbies', 'interests'] },
        { key: 'emergency_contact_name', label: '紧急联系人', type: 'text', syn: ['紧急联系人', '紧急联系人姓名', 'emergencycontact', 'emergencyname'] },
        { key: 'emergency_phone', label: '紧急联系电话', type: 'text', inputType: 'tel', syn: ['紧急联系电话', '紧急联系人电话', '紧急电话', 'emergencyphone', 'emergencycontactnumber'] },
      ],
    },

    /* ============================ 教育背景 ============================ */
    {
      key: 'education',
      label: '教育背景',
      mode: 'collection',
      fields: [
        { key: 'school', label: '学校', type: 'text', syn: ['学校名称', '学校', '院校', '毕业院校', '就读院校', '大学', '学院', 'school', 'university', 'college', 'institution'] },
        { key: 'major', label: '专业', type: 'text', syn: ['专业', '专业名称', '所学专业', '就读专业', 'major', 'specialty'] },
        { key: 'degree', label: '学历', type: 'select', options: OPT.degree, syn: ['学历', '学历层次', '教育程度', '学位', 'degree', 'education'] },
        { key: 'start_date', label: '入学时间', type: 'month', syn: ['入学时间', '入学日期', '就读开始时间', '开始时间', '入学年月', 'startdate', 'entrancedate', 'admissiondate'] },
        { key: 'end_date', label: '毕业时间', type: 'month', syn: ['毕业时间', '结束时间', '毕业日期', '离校时间', 'enddate', 'graduationdate'] },
        { key: 'gpa', label: '绩点', type: 'text', syn: ['绩点', 'gpa', '平均绩点', '成绩绩点', '学分绩', 'gradepoint'] },
        { key: 'class_rank', label: '排名', type: 'text', syn: ['排名', '专业排名', '班级排名', '成绩排名', 'rank', 'ranking', 'classrank'] },
        { key: 'major_courses', label: '主修课程', type: 'textarea', syn: ['主修课程', '主要课程', '所学课程', '专业课程', '核心课程', 'courses', 'majorcourses'] },
        { key: 'description', label: '在校经历', type: 'textarea', syn: ['在校经历', '教育描述', '学校经历', '校园经历', '在校情况', 'description', 'educationdescription'] },
      ],
    },

    /* ============================ 工作/实习 ============================ */
    {
      key: 'work',
      label: '工作经历',
      mode: 'collection',
      fields: [
        { key: 'company', label: '公司名称', type: 'text', syn: ['公司名称', '公司', '工作单位', '企业名称', '就职公司', '雇主', 'company', 'employer', 'organization'] },
        { key: 'position', label: '职位', type: 'text', syn: ['职位', '岗位', '职务', '担任职位', '职位名称', '工作岗位', 'position', 'jobtitle', 'title', 'role'] },
        { key: 'department', label: '部门', type: 'text', syn: ['部门', '所在部门', '所属部门', 'department'] },
        { key: 'start_date', label: '开始时间', type: 'month', syn: ['开始时间', '入职时间', '开始日期', '入职日期', 'startdate', 'from'] },
        { key: 'end_date', label: '结束时间', type: 'month', syn: ['结束时间', '离职时间', '结束日期', '至今', 'enddate', 'to'] },
        { key: 'target_city', label: '工作城市', type: 'text', syn: ['工作城市', '所在城市', '工作地点', '公司地点', 'city', 'workcity', 'location'] },
        { key: 'salary', label: '薪资', type: 'text', syn: ['月薪', '薪资', '税前薪资', '当前薪资', '收入', 'salary', 'pay'] },
        { key: 'description', label: '工作内容', type: 'textarea', syn: ['工作内容', '工作职责', '职位描述', '工作描述', '岗位职责', '主要职责', '工作任务', 'responsibilities', 'jobdescription', 'duties', 'workcontent'] },
        { key: 'departure_reason', label: '离职原因', type: 'textarea', syn: ['离职原因', '离职原因说明', '离开原因', 'departurereason', 'leavingreason'] },
      ],
    },
    {
      key: 'internship',
      label: '实习经历',
      mode: 'collection',
      fields: [
        { key: 'company', label: '实习公司', type: 'text', syn: ['实习公司', '公司名称', '公司', '实习单位', '工作单位', 'company', 'employer'] },
        { key: 'position', label: '实习职位', type: 'text', syn: ['实习职位', '实习岗位', '职位', '岗位', 'position', 'jobtitle'] },
        { key: 'start_date', label: '开始时间', type: 'month', syn: ['开始时间', '实习开始', '入职时间', 'startdate'] },
        { key: 'end_date', label: '结束时间', type: 'month', syn: ['结束时间', '实习结束', '离职时间', 'enddate'] },
        { key: 'description', label: '实习内容', type: 'textarea', syn: ['实习内容', '实习描述', '工作内容', '工作职责', '主要工作', 'description', 'responsibilities'] },
      ],
    },

    /* ============================ 项目经历 ============================ */
    {
      key: 'project',
      label: '项目经历',
      mode: 'collection',
      fields: [
        { key: 'name', label: '项目名称', type: 'text', syn: ['项目名称', '项目', '项目名', 'projectname', 'project'] },
        { key: 'role', label: '项目角色', type: 'text', syn: ['项目角色', '担任角色', '我的角色', '角色', 'role'] },
        { key: 'start_date', label: '开始时间', type: 'month', syn: ['开始时间', '项目开始', '起始时间', 'startdate'] },
        { key: 'end_date', label: '结束时间', type: 'month', syn: ['结束时间', '项目结束', '结束日期', 'enddate'] },
        { key: 'project_link', label: '项目链接', type: 'text', syn: ['项目链接', '项目地址', '项目url', '演示链接', 'projectlink', 'projecturl', 'demolink'] },
        { key: 'description', label: '项目描述', type: 'textarea', syn: ['项目描述', '项目介绍', '项目详情', '项目说明', 'projectdescription', 'description'] },
        { key: 'responsibilities', label: '项目职责', type: 'textarea', syn: ['项目职责', '我的职责', '负责内容', '主要工作', '个人职责', 'responsibilities', 'myduties'] },
      ],
    },

    /* ============================ 获奖 / 证书 / 语言 ============================ */
    {
      key: 'award',
      label: '获奖经历',
      mode: 'collection',
      fields: [
        { key: 'name', label: '奖项名称', type: 'text', syn: ['奖项名称', '获奖名称', '奖项', '奖励名称', 'awardname', 'award'] },
        { key: 'organization', label: '颁发机构', type: 'text', syn: ['颁发机构', '颁奖单位', '授予机构', '颁发单位', 'organization', 'issuer'] },
        { key: 'date', label: '获奖时间', type: 'month', syn: ['获奖时间', '获奖日期', '获得时间', 'awarddate', 'date'] },
        { key: 'level', label: '奖项级别', type: 'select', syn: ['奖项级别', '奖励级别', '级别', '等级', 'level'] },
        { key: 'description', label: '获奖描述', type: 'textarea', syn: ['获奖描述', '奖项描述', '奖励说明', 'description'] },
      ],
    },
    {
      key: 'certificate',
      label: '证书',
      mode: 'collection',
      fields: [
        { key: 'certificate_name', label: '证书名称', type: 'text', syn: ['证书名称', '证书', '资质证书', 'certificatename', 'certificate'] },
        { key: 'certificate_date', label: '获得时间', type: 'month', syn: ['获得时间', '证书时间', '发证日期', '获取时间', 'certificatedate', 'issuedate'] },
      ],
    },
    {
      key: 'language',
      label: '外语能力',
      mode: 'collection',
      fields: [
        { key: 'language_type', label: '语种', type: 'select', syn: ['语种', '语言种类', '外语语种', '语言', 'languagetype', 'language'] },
        { key: 'proficiency_level', label: '掌握程度', type: 'select', options: OPT.proficiency, syn: ['掌握程度', '熟练程度', '语言水平', '水平', 'proficiency', 'level'] },
        { key: 'certificate_name', label: '证书名称', type: 'text', syn: ['证书名称', '外语证书', 'certificatename'] },
        { key: 'certificate_score', label: '成绩', type: 'text', syn: ['成绩', '分数', '考试成绩', 'score'] },
      ],
    },

    /* ============================ 技能 ============================ */
    {
      key: 'skill',
      label: '技能专长',
      mode: 'single',
      fields: [
        { key: 'technical', label: '专业技能', type: 'textarea', syn: ['专业技能', '技能', '技术技能', '技能特长', '专业能力', 'technicalskills', 'skills'] },
        { key: 'software', label: '软件技能', type: 'textarea', syn: ['软件技能', '掌握软件', '软件能力', 'softwareskills'] },
        { key: 'language', label: '语言能力', type: 'textarea', syn: ['语言能力', '外语能力', 'languageskills', 'languageability'] },
        { key: 'certificate', label: '证书认证', type: 'textarea', syn: ['证书认证', '技能证书', 'certifications'] },
      ],
    },

    /* ============================ 求职意向 ============================ */
    {
      key: 'intention',
      label: '求职意向',
      mode: 'single',
      fields: [
        { key: 'target_position', label: '期望职位', type: 'text', syn: ['期望职位', '意向岗位', '目标岗位', '应聘岗位', '求职意向', '意向职位', '期望岗位', '应聘职位', 'targetposition', 'desiredposition', 'intendedposition', 'applyposition'] },
        { key: 'preferred_city', label: '期望城市', type: 'text', syn: ['期望城市', '意向城市', '期望工作地点', '意向工作地', '目标城市', '工作城市', 'preferredcity', 'expectedcity', 'desiredcity'] },
        { key: 'target_industry', label: '期望行业', type: 'text', syn: ['期望行业', '意向行业', '目标行业', 'targetindustry', 'industry'] },
        { key: 'expected_salary', label: '期望薪资', type: 'text', syn: ['期望薪资', '期望薪酬', '期望工资', '薪资要求', '薪酬要求', '期望月薪', 'expectedsalary', 'desiredsalary'] },
        { key: 'availability_date', label: '到岗时间', type: 'date', syn: ['到岗时间', '入职时间', '可入职时间', '最快到岗', 'availablefrom', 'availabilitydate', 'onboarddate'] },
        { key: 'accepts_adjustment', label: '是否接受调剂', type: 'radio', options: OPT.yesNo, syn: ['是否接受调剂', '接受调剂', '是否服从分配', 'acceptsadjustment'] },
      ],
    },

    /* ============================ 家庭情况 ============================ */
    {
      key: 'family',
      label: '家庭成员',
      mode: 'collection',
      fields: [
        { key: 'name', label: '姓名', type: 'text', syn: ['姓名', '成员姓名', '家属姓名', 'name'] },
        { key: 'relation', label: '关系', type: 'select', syn: ['关系', '与本人关系', '称呼', 'relation', 'relationship'] },
        { key: 'phone', label: '联系电话', type: 'text', inputType: 'tel', syn: ['联系电话', '电话', '手机', 'phone'] },
        { key: 'company', label: '工作单位', type: 'text', syn: ['工作单位', '工作单位名称', '就职单位', 'company', 'employer'] },
        { key: 'position', label: '职位', type: 'text', syn: ['职位', '职务', '岗位', 'position'] },
      ],
    },
  ];

  /* ------------------------------------------------------------------ *
   * 派生索引
   * ------------------------------------------------------------------ */
  const FIELD_INDEX = new Map(); // "module.field" -> {module, field}
  const MODULE_INDEX = new Map();

  MODULES.forEach((mod) => {
    MODULE_INDEX.set(mod.key, mod);
    mod.fields.forEach((f) => {
      FIELD_INDEX.set(`${mod.key}.${f.key}`, { module: mod, field: f });
    });
  });

  /* ------------------------------------------------------------------ *
   * 默认空简历数据
   * ------------------------------------------------------------------ */
  function emptyResume() {
    const data = {};
    MODULES.forEach((mod) => {
      data[mod.key] = mod.mode === 'collection' ? [emptyEntry(mod)] : {};
    });
    return data;
  }

  function emptyEntry(mod) {
    const entry = {};
    mod.fields.forEach((f) => (entry[f.key] = ''));
    return entry;
  }

  /* ------------------------------------------------------------------ *
   * 取值：支持 "personal.name" / "education[0].school" / "work.company"
   * ------------------------------------------------------------------ */
  function getValue(resume, path) {
    if (!resume) return '';
    const m = /^([a-z_]+)(?:\[(\d+)\])?\.([a-z_]+)$/.exec(path || '');
    if (!m) return '';
    const [, modKey, idx, fieldKey] = m;
    const mod = resume[modKey];
    if (!mod) return '';
    const entry = Array.isArray(mod) ? mod[idx ? Number(idx) : 0] : mod;
    return entry ? entry[fieldKey] ?? '' : '';
  }

  /**
   * 把简历拍平成 "字段路径 -> 值" 的列表，只保留有值的。
   * 这是匹配和填充的统一输入。
   */
  function flatten(resume) {
    const out = [];
    if (!resume) return out;
    MODULES.forEach((mod) => {
      const v = resume[mod.key];
      if (mod.mode === 'collection') {
        (Array.isArray(v) ? v : []).forEach((entry, i) => {
          mod.fields.forEach((f) => {
            const val = (entry && entry[f.key]) || '';
            if (String(val).trim()) {
              out.push({
                path: `${mod.key}[${i}].${f.key}`,
                module: mod.key,
                moduleLabel: mod.label,
                entryIndex: i,
                fieldKey: f.key,
                label: f.label,
                type: f.type,
                options: f.options || null,
                value: String(val).trim(),
              });
            }
          });
        });
      } else {
        const entry = v || {};
        mod.fields.forEach((f) => {
          const val = entry[f.key] || '';
          if (String(val).trim()) {
            out.push({
              path: `${mod.key}.${f.key}`,
              module: mod.key,
              moduleLabel: mod.label,
              entryIndex: 0,
              fieldKey: f.key,
              label: f.label,
              type: f.type,
              options: f.options || null,
              value: String(val).trim(),
            });
          }
        });
      }
    });
    return out;
  }

  RAF.SCHEMA = {
    MODULES,
    MODULE_INDEX,
    FIELD_INDEX,
    OPT,
    emptyResume,
    emptyEntry,
    getValue,
    flatten,
  };
})(typeof window !== 'undefined' ? window : self);
