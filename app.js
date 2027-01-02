'use strict';

const STORAGE_KEY = 'atlas_money_v2';

const CATEGORIES = [
  'طعام ومشروبات',
  'نقل ومواصلات',
  'فواتير واشتراكات',
  'تسوق وشخصي',
  'صحة وعلاج',
  'سفر وترفيه',
  'دخل وراتب',
  'ديون وتسويات',
  'أخرى'
];

let appState = loadState();
let recognition = null;
let isListening = false;
let lastVoiceTarget = null;

function defaultState() {
  return {
    activeFundId: 'f_home',
    funds: [
      { id: 'f_home', name: 'مصاريف البيت', member: 'أنا', budget: 0, payday: 0, salaryAmount: 0, autoAddSalary: false, lastSalaryCycleKey: '', categoryBudgets: {} },
      { id: 'f_work', name: 'العمل', member: 'أنا', budget: 0, payday: 0, salaryAmount: 0, autoAddSalary: false, lastSalaryCycleKey: '', categoryBudgets: {} }
    ],
    quickPins: [],
    transactions: [],
    archives: [],
    goals: [],
    bills: [],
    installments: [],
    notes: [],
    customCategories: [],
    voiceDict: {},
    catMemory: {}
  };
}

function triggerHaptic(ms = 12) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(ms);
    }
  } catch {}
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem('atlas_money_v1');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.funds) && parsed.funds.length) {
        return {
          activeFundId: parsed.activeFundId || parsed.funds[0].id,
          funds: parsed.funds.map((f) => ({
            id: f.id,
            name: f.name,
            member: f.member || 'أنا',
            budget: Number(f.budget) || 0,
            payday: Number(f.payday) || 0,
            salaryAmount: Number(f.salaryAmount) || 0,
            autoAddSalary: !!f.autoAddSalary,
            lastSalaryCycleKey: f.lastSalaryCycleKey || '',
            isShared: !!f.isShared,
            categoryBudgets: (f.categoryBudgets && typeof f.categoryBudgets === 'object') ? f.categoryBudgets : {}
          })),
          quickPins: Array.isArray(parsed.quickPins) ? parsed.quickPins : [],
          transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
          archives: Array.isArray(parsed.archives) ? parsed.archives : [],
          goals: Array.isArray(parsed.goals) ? parsed.goals : [],
          bills: Array.isArray(parsed.bills) ? parsed.bills : [],
          installments: Array.isArray(parsed.installments) ? parsed.installments : [],
          notes: Array.isArray(parsed.notes) ? parsed.notes : [],
          customCategories: Array.isArray(parsed.customCategories) ? parsed.customCategories : [],
          voiceDict: (parsed.voiceDict && typeof parsed.voiceDict === 'object') ? parsed.voiceDict : {},
          catMemory: (parsed.catMemory && typeof parsed.catMemory === 'object') ? parsed.catMemory : {}
        };
      }
    }
  } catch {}
  return defaultState();
}

function saveState(skipSharedSync = false) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(appState));
  } catch {}
  if (typeof window.cloudSyncSave === 'function') {
    window.cloudSyncSave(appState);
  }
  if (!skipSharedSync && typeof window.cloudSyncSharedFund === 'function') {
    const active = appState.funds.find((f) => f.id === appState.activeFundId);
    if (active && active.isShared) {
      const sharedTxs = appState.transactions.filter((t) => t.fundId === active.id);
      window.cloudSyncSharedFund(active, sharedTxs);
    }
  }
}

window.__getAppStateSnapshot = function () {
  return appState;
};

window.__getSharedFundIds = function () {
  return (appState.funds || []).filter((f) => f.isShared).map((f) => f.id);
};

window.__applySharedFundUpdate = function (shareId, data) {
  if (!data || !Array.isArray(data.transactions)) return;
  const fund = appState.funds.find((f) => f.id === shareId);
  if (fund) {
    fund.name = data.name || fund.name;
    fund.budget = Number(data.budget) || 0;
  }
  const others = appState.transactions.filter((t) => t.fundId !== shareId);
  appState.transactions = [...data.transactions, ...others];
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(appState)); } catch {}
  if (typeof window.renderAll === 'function') window.renderAll();
};

function mergeById(cloudArr, localArr) {
  const base = Array.isArray(cloudArr) ? [...cloudArr] : [];
  const seen = new Set(base.map((x) => x && x.id).filter(Boolean));
  let added = false;
  for (const item of (Array.isArray(localArr) ? localArr : [])) {
    if (item && item.id && !seen.has(item.id)) {
      seen.add(item.id);
      base.push(item);
      added = true;
    }
  }
  return { list: base, added };
}

window.__applyCloudState = function (data, mergeLocal = false) {
  if (!data || !Array.isArray(data.funds) || !data.funds.length) return { mergedChanged: false };
  const localSnap = appState || defaultState();
  const mappedCloudFunds = data.funds.map((f) => ({
    id: f.id,
    name: f.name,
    member: f.member || 'أنا',
    budget: Number(f.budget) || 0,
    payday: Number(f.payday) || 0,
    salaryAmount: Number(f.salaryAmount) || 0,
    autoAddSalary: !!f.autoAddSalary,
    lastSalaryCycleKey: f.lastSalaryCycleKey || '',
    isShared: !!f.isShared,
    categoryBudgets: (f.categoryBudgets && typeof f.categoryBudgets === 'object') ? f.categoryBudgets : {}
  }));

  if (!mergeLocal) {
    appState = {
      activeFundId: data.activeFundId || mappedCloudFunds[0].id,
      funds: mappedCloudFunds,
      quickPins: Array.isArray(data.quickPins) ? data.quickPins : [],
      transactions: Array.isArray(data.transactions) ? data.transactions : [],
      archives: Array.isArray(data.archives) ? data.archives : [],
      goals: Array.isArray(data.goals) ? data.goals : [],
      bills: Array.isArray(data.bills) ? data.bills : [],
      installments: Array.isArray(data.installments) ? data.installments : [],
      notes: Array.isArray(data.notes) ? data.notes : [],
      customCategories: Array.isArray(data.customCategories)
        ? data.customCategories
        : (Array.isArray(localSnap.customCategories) ? localSnap.customCategories : []),
      voiceDict: (data.voiceDict && typeof data.voiceDict === 'object') ? data.voiceDict : {},
      catMemory: (data.catMemory && typeof data.catMemory === 'object') ? data.catMemory : {}
    };
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(appState)); } catch {}
    if (typeof window.cloudWatchSharedFunds === 'function') {
      window.cloudWatchSharedFunds(window.__getSharedFundIds());
    }
    if (typeof window.renderAll === 'function') window.renderAll();
    return { mergedChanged: false };
  }

  const usedLocalFundIds = new Set([
    ...(localSnap.transactions || []).map((x) => x.fundId),
    ...(localSnap.notes || []).map((x) => x.fundId),
    ...(localSnap.bills || []).map((x) => x.fundId),
    ...(localSnap.goals || []).map((x) => x.fundId),
    ...(localSnap.installments || []).map((x) => x.fundId),
    ...(localSnap.archives || []).map((x) => x.fundId)
  ]);
  const localFundsToMerge = (localSnap.funds || []).filter((f) => f && (f.id !== 'f_work' || usedLocalFundIds.has('f_work')));
  const mFunds = mergeById(mappedCloudFunds, localFundsToMerge);
  const mQuick = mergeById(data.quickPins, localSnap.quickPins);
  const mTx = mergeById(data.transactions, localSnap.transactions);
  mTx.list.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
  const mArch = mergeById(data.archives, localSnap.archives);
  const mGoals = mergeById(data.goals, localSnap.goals);
  const mBills = mergeById(data.bills, localSnap.bills);
  const mInst = mergeById(data.installments, localSnap.installments);
  const mNotes = mergeById(data.notes, localSnap.notes);

  const cloudCustomCats = Array.isArray(data.customCategories) ? data.customCategories : [];
  const localCustomCats = Array.isArray(localSnap.customCategories) ? localSnap.customCategories : [];
  const mergedCustomCats = Array.from(new Set([...cloudCustomCats, ...localCustomCats]));
  const customCatsChanged = mergedCustomCats.length > cloudCustomCats.length;

  const cloudVoiceDict = (data.voiceDict && typeof data.voiceDict === 'object') ? data.voiceDict : {};
  const localVoiceDict = (localSnap.voiceDict && typeof localSnap.voiceDict === 'object') ? localSnap.voiceDict : {};
  const voiceDictChanged = Object.keys(localVoiceDict).some((k) => !Object.prototype.hasOwnProperty.call(cloudVoiceDict, k));

  const cloudCatMem = (data.catMemory && typeof data.catMemory === 'object') ? data.catMemory : {};
  const localCatMem = (localSnap.catMemory && typeof localSnap.catMemory === 'object') ? localSnap.catMemory : {};
  const catMemChanged = Object.keys(localCatMem).some((k) => !Object.prototype.hasOwnProperty.call(cloudCatMem, k));

  const mergedChanged = Boolean(
    mFunds.added || mQuick.added || mTx.added || mArch.added ||
    mGoals.added || mBills.added || mInst.added || mNotes.added ||
    customCatsChanged || voiceDictChanged || catMemChanged
  );

  appState = {
    activeFundId: data.activeFundId || mFunds.list[0]?.id || 'f_home',
    funds: mFunds.list,
    quickPins: mQuick.list,
    transactions: mTx.list,
    archives: mArch.list,
    goals: mGoals.list,
    bills: mBills.list,
    installments: mInst.list,
    notes: mNotes.list,
    customCategories: mergedCustomCats,
    voiceDict: { ...localVoiceDict, ...cloudVoiceDict },
    catMemory: { ...localCatMem, ...cloudCatMem }
  };

  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(appState)); } catch {}
  if (typeof window.cloudWatchSharedFunds === 'function') {
    window.cloudWatchSharedFunds(window.__getSharedFundIds());
  }
  if (typeof window.renderAll === 'function') window.renderAll();
  if (mergedChanged && typeof window.showToast === 'function') {
    window.showToast('تم دمج معاملاتك المحلية مع حساب Google بنجاح');
  }
  return { mergedChanged };
};

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function copyTextSafe(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      return true;
    } catch {
      return false;
    }
  }
}

let activeToastTimer = null;
let activeToastUndo = null;

function showToast(msg, undoFn = null) {
  const el = document.getElementById('toast');
  if (!el) return;
  if (activeToastTimer) {
    clearTimeout(activeToastTimer);
    activeToastTimer = null;
  }
  activeToastUndo = typeof undoFn === 'function' ? undoFn : null;
  if (activeToastUndo) {
    el.innerHTML = `<span>${escapeHtml(msg)}</span><button type="button" class="toast-undo-btn" onclick="triggerToastUndo()">تراجع</button>`;
    el.classList.add('has-undo');
  } else {
    el.textContent = msg;
    el.classList.remove('has-undo');
  }
  el.classList.add('show');
  activeToastTimer = setTimeout(() => {
    el.classList.remove('show', 'has-undo');
    activeToastUndo = null;
  }, activeToastUndo ? 5000 : 2100);
}

window.triggerToastUndo = function () {
  const fn = activeToastUndo;
  activeToastUndo = null;
  if (activeToastTimer) {
    clearTimeout(activeToastTimer);
    activeToastTimer = null;
  }
  const el = document.getElementById('toast');
  if (el) el.classList.remove('show', 'has-undo');
  if (typeof fn === 'function') {
    fn();
    playConfirmChime('undo');
    triggerHaptic(14);
  }
};

function syncFloatingMicVisibility() {
  if (typeof document === 'undefined' || !document.body) return;
  const anyModalOpen = Array.from(document.querySelectorAll('.modal')).some((m) => !m.classList.contains('hidden'));
  document.body.classList.toggle('modal-open', anyModalOpen);
}

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('focusin', (e) => {
    const tag = e?.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      document.body.classList.add('typing-input');
    }
  });
  document.addEventListener('focusout', () => {
    setTimeout(() => {
      const tag = document.activeElement?.tagName;
      if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
        document.body.classList.remove('typing-input');
      }
    }, 80);
  });
}

let revThousandsMode = false;

function evaluateAmountInput(raw, useThousands = revThousandsMode) {
  let s = String(raw ?? '')
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06F0))
    .replace(/[,،\s]/g, '');
  if (!s) return 0;
  let val = 0;
  if (/^[0-9.+\-*x×]+$/i.test(s)) {
    const expr = s.replace(/[x×]/gi, '*');
    const addTerms = expr.split(/(?=[+-])/);
    let total = 0;
    let valid = true;
    for (const term of addTerms) {
      if (!term) continue;
      const sign = term.startsWith('-') ? -1 : 1;
      const cleanTerm = term.replace(/^[+-]/, '');
      const factors = cleanTerm.split('*');
      let prod = 1;
      for (const f of factors) {
        const num = parseFloat(f);
        if (!Number.isFinite(num)) { valid = false; break; }
        prod *= num;
      }
      if (!valid) break;
      total += sign * prod;
    }
    if (valid && Number.isFinite(total)) val = total;
  } else {
    const parsed = parseFloat(s);
    if (Number.isFinite(parsed)) val = parsed;
  }
  if (val <= 0) return 0;
  if (useThousands && val < 1000) val *= 1000;
  return Math.round(val * 100) / 100;
}

window.toggleRevThousandsMode = function (forceVal) {
  revThousandsMode = typeof forceVal === 'boolean' ? forceVal : !revThousandsMode;
  try { localStorage.setItem('mahfaztak_thousands', revThousandsMode ? '1' : '0'); } catch {}
  const btn = document.getElementById('revThousandsBtn');
  if (btn) btn.classList.toggle('active', revThousandsMode);
  window.updateRevAmountHint();
};

window.updateRevAmountHint = function () {
  const btn = document.getElementById('revThousandsBtn');
  if (btn) btn.classList.toggle('active', revThousandsMode);
  const inp = document.getElementById('revAmount');
  const hint = document.getElementById('revAmountHint');
  if (!inp || !hint) return;
  const raw = (inp.value || '').trim();
  if (!raw) {
    hint.classList.add('hidden');
    hint.textContent = '';
    return;
  }
  const resolved = evaluateAmountInput(raw, revThousandsMode);
  const hasExpr = /[+\-*x×]/i.test(raw);
  const scaled = revThousandsMode && resolved > 0 && parseFloat(raw) !== resolved;
  if ((hasExpr || scaled) && resolved > 0) {
    hint.textContent = `= ${formatIQD(resolved)}`;
    hint.classList.remove('hidden');
  } else {
    hint.classList.add('hidden');
    hint.textContent = '';
  }
};

function getActiveFund() {
  return appState.funds.find((f) => f.id === appState.activeFundId) || appState.funds[0];
}

function formatIQD(num) {
  const val = Number(num) || 0;
  return `\u2066${val.toLocaleString('en-US', { maximumFractionDigits: 2 })}\u2069 د.ع`;
}

function formatSignedIQD(sign, num) {
  const val = Number(num) || 0;
  return `\u2066${sign || ''}${val.toLocaleString('en-US', { maximumFractionDigits: 2 })}\u2069 د.ع`;
}

// --- IRAQI & ARABIC SMART VOICE/TEXT PARSER (IQD) ---
function normalizeArabic(s) {
  return String(s ?? '')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/\u066C/g, ',')
    .replace(/\u066B/g, '.')
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .trim();
}

const TYPO_MAP = {
  // أفعال الصرف والشراء
  'صوف': 'صرف', 'صزف': 'صرف', 'ضرف': 'صرف', 'ضوف': 'صرف', 'صرب': 'صرف', 'صرت': 'صرف',
  'صوفت': 'صرفت', 'ضوفت': 'صرفت', 'صرقت': 'صرفت', 'صلفت': 'صرفت', 'صرفن': 'صرفت',
  'اشتزيت': 'اشتريت', 'اشنريت': 'اشتريت', 'اسنريت': 'اشتريت', 'اشترت': 'اشتريت', 'استريت': 'اشتريت',
  'دفغت': 'دفعت', 'دفت': 'دفعت', 'دفعتت': 'دفعت',
  'اخدت': 'اخذت', 'احذت': 'اخذت',
  // الدخل والراتب
  'دحل': 'دخل', 'زخل': 'دخل', 'دخن': 'دخل', 'الدحل': 'الدخل', 'التدخل': 'الدخل',
  'الوارذ': 'الوارد', 'الوارت': 'الوارد', 'وارذ': 'وارد',
  'رانب': 'راتب', 'رايب': 'راتب', 'راتي': 'راتب', 'الرانب': 'الراتب', 'الراتي': 'الراتب',
  'اسنلمت': 'استلمت', 'اسلمت': 'استلمت', 'استمت': 'استلمت',
  'قبضن': 'قبضت', 'قبظت': 'قبضت', 'اجني': 'اجاني', 'اجانب': 'اجاني',
  // الديون
  'اقنرضت': 'اقترضت', 'اقترظت': 'اقترضت', 'تداينن': 'تداينت', 'تدايبت': 'تداينت',
  'قرضن': 'قرضت', 'قرظت': 'قرضت', 'داينن': 'داينت', 'سلقت': 'سلفت',
  // الأرقام والعملة
  'الق': 'الف', 'اللف': 'الف', 'يلف': 'الف', 'الاق': 'الاف', 'اللاف': 'الاف',
  'الفن': 'الفين', 'مليوم': 'مليون', 'ملوين': 'مليون', 'مليوت': 'مليون',
  'تلتالاف': 'ثلاثه الاف', 'ثلاثتالاف': 'ثلاثه الاف', 'اربعتالاف': 'اربعه الاف',
  'خمستالاف': 'خمسه الاف', 'ستالاف': 'سته الاف', 'سبعتالاف': 'سبعه الاف',
  'ثمنتالاف': 'ثمانيه الاف', 'تسعتالاف': 'تسعه الاف', 'عشرتالاف': 'عشره الاف',
  'حمسه': 'خمسه', 'حمسميه': 'خمسميه', 'خمسميت': 'خمسميه',
  'ميتن': 'ميتين', 'ميئتين': 'ميتين', 'نص': 'نص', 'ونص': 'ونص',
  // أوامر وأسئلة صوتية
  'افتج': 'افتح', 'افنح': 'افتح', 'افتخ': 'افتح',
  'امسج': 'امسح', 'امشح': 'امسح', 'امسخ': 'امسح',
  'صفو': 'صفر', 'صقر': 'صفر', 'تصفير': 'تصفير',
  'ظيف': 'ضيف', 'اضف': 'ضيف', 'ظف': 'ضيف', 'سجل': 'سجل',
  'احدف': 'احذف', 'احزف': 'احذف', 'تراجغ': 'تراجع', 'تراجح': 'تراجع',
  'رصدي': 'رصيدي', 'رضيدي': 'رصيدي', 'وصيدي': 'رصيدي', 'الرصيذ': 'الرصيد',
  'باقيلى': 'باقيلي', 'بقيلي': 'باقيلي', 'فلوسى': 'فلوسي',
  'مصاريقي': 'مصاريفي', 'مصازيفي': 'مصاريفي', 'مصارفي': 'مصاريفي', 'مصاريفى': 'مصاريفي',
  'احصايات': 'احصائيات', 'احضائيات': 'احصائيات', 'الاحصايات': 'الاحصائيات', 'الاحصائات': 'الاحصائيات',
  'ديوت': 'ديون', 'ريون': 'ديون', 'الديوت': 'الديون',
  'معاملاتى': 'معاملات', 'المعاملاتت': 'المعاملات',
  'وضعيي': 'وضعي', 'وضعج': 'وضعي', 'مسموحلى': 'مسموحلي',
  // فئات ومصاريف شائعة
  'ساورما': 'شاورما', 'شاوزما': 'شاورما', 'شاورمه': 'شاورما', 'شاورنا': 'شاورما',
  'بانزين': 'بنزين', 'بنزيل': 'بنزين', 'بنربن': 'بنزين', 'بترين': 'بنزين',
  'تاكسي': 'تكسي', 'نكسي': 'تكسي', 'تكسى': 'تكسي',
  'صموم': 'صمون', 'ضمون': 'صمون', 'سمون': 'صمون',
  'صيدليه': 'صيدليه', 'ضيدليه': 'صيدليه', 'صيذليه': 'صيدليه',
  'انترنيت': 'انترنت', 'انترنبت': 'انترنت', 'انتزنت': 'انترنت',
  'كهربا': 'كهرباء', 'كهرباءه': 'كهرباء', 'ايجر': 'ايجار', 'اجار': 'ايجار'
};

const FUZZY_LEXICON = [
  'صرف', 'صرفت', 'اشتريت', 'دفعت', 'اخذت', 'دخل', 'الدخل', 'الوارد', 'وارد',
  'راتب', 'الراتب', 'استلمت', 'قبضت', 'اجاني', 'مكافاه', 'ارباح', 'حواله',
  'اقترضت', 'تداينت', 'استلفت', 'قرضت', 'داينت', 'سلفت',
  'الف', 'الاف', 'الفين', 'بالف', 'بالفين', 'مليون', 'دينار', 'خمسميه', 'اربعميه', 'ثلاثميه', 'ميتين', 'ستميه', 'سبعميه', 'ثمنميه', 'تسعميه',
  'ربع', 'وربع', 'بربع', 'نص', 'ونص', 'بنص', 'ارباع', 'اربع', 'تلث', 'تلاثه', 'وثلاث', 'الا', 'اله', 'لفه',
  'افتح', 'امسح', 'احذف', 'تراجع', 'صفر', 'تصفير', 'ضيف', 'سجل', 'رصيدي', 'الرصيد', 'باقيلي', 'فلوسي',
  'مصاريفي', 'مصاريف', 'المصاريف', 'دخلي', 'وضعي', 'مسموحلي',
  'الاحصائيات', 'احصائيات', 'الديون', 'ديون', 'المعاملات', 'معاملات', 'الصناديق', 'صناديق',
  'شاورما', 'فلافل', 'كص', 'كباب', 'بركر', 'بيتزا', 'دولمه', 'سمك', 'دجاج', 'تمن', 'مرق', 'شاي', 'جاي', 'بيبسي', 'عصير',
  'بنزين', 'تكسي', 'كريم', 'بلي', 'توصيل', 'صمون', 'مطعم', 'قهوه', 'كوفي', 'فطور', 'غداء', 'عشاء', 'ريوك',
  'فواتير', 'اشتراك', 'اشتراكات', 'كهرباء', 'مولده', 'انترنت', 'ايجار', 'كارت', 'رصيد', 'اسيا', 'اسياسيل', 'زين', 'كورك',
  'صيدليه', 'علاج', 'دواء', 'حلاقه', 'ملابس', 'سوبرماركت', 'اسواق'
];

function editDistance(a, b) {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 2) return 99;
  const dp = Array.from({ length: m + 1 }, (_, i) => [i]);
  for (let j = 1; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

function fuzzyCorrectWord(word) {
  if (!word || word.length < 3 || /^\d/.test(word)) return word;
  if (TYPO_MAP[word]) return TYPO_MAP[word];
  if (WORD_NUMS[word] || FUZZY_LEXICON.includes(word)) return word;

  // Handle Iraqi "ب" prefix (e.g. بصوف -> بصرف, بالق -> بالف)
  if (word.startsWith('ب') && word.length >= 4) {
    const stem = word.slice(1);
    if (TYPO_MAP[stem]) return 'ب' + TYPO_MAP[stem];
    if (WORD_NUMS[stem] || FUZZY_LEXICON.includes(stem)) return word;
  }

  const maxDist = 1;
  if (word.length < 4) return word;
  let best = word;
  let bestDist = maxDist + 1;
  for (const target of FUZZY_LEXICON) {
    if (Math.abs(target.length - word.length) > maxDist) continue;
    const d = editDistance(word, target);
    if (d < bestDist || (d === bestDist && target[0] === word[0] && best[0] !== word[0])) {
      bestDist = d;
      best = target;
    }
  }
  return best;
}

function fuzzyCorrectText(raw) {
  let s = normalizeArabic(raw)
    .replace(/[٠-٩]/g, (d) => '0123456789'['٠١٢٣٤٥٦٧٨٩'.indexOf(d)])
    .replace(/(^|\s)(?:الساعه|ساعه|بتوقيت)\s+\d{1,2}:\d{2}(?=\s|$)/g, (m) => m.replace(':', '؛'))
    .replace(/(\d{1,2}):30(?=$|[\s.,،!؟])/g, '$1 ونص')
    .replace(/(\d{1,2}):15(?=$|[\s.,،!؟])/g, '$1 وربع')
    .replace(/(\d{1,2}):45(?=$|[\s.,،!؟])/g, '$1 وتلث ارباع')
    .replace(/(\d{1,2}):00(?=$|[\s.,،!؟])/g, '$1')
    .replace(/(\d)[,.](?=\d{3}(?:\D|$))/g, '$1')
    .toLowerCase();
  // Apply learned personal voice dictionary (#4)
  if (typeof appState !== 'undefined' && appState?.voiceDict) {
    for (const [wrong, right] of Object.entries(appState.voiceDict)) {
      if (wrong && right && s.includes(wrong)) {
        s = s.split(wrong).join(normalizeArabic(right).toLowerCase());
      }
    }
  }
  // Merge split Arabic hundreds like "خمس ميه" or "ب خمس ميه" -> "خمسميه" / "بخمسميه"
  s = s
    .replace(/(^|\s)(ب)?\s*ثلاث\s+ميه(?=\s|$)/g, '$1$2ثلاثميه')
    .replace(/(^|\s)(ب)?\s*اربع\s+ميه(?=\s|$)/g, '$1$2اربعميه')
    .replace(/(^|\s)(ب)?\s*خمس\s+ميه(?=\s|$)/g, '$1$2خمسميه')
    .replace(/(^|\s)(ب)?\s*ست\s+ميه(?=\s|$)/g, '$1$2ستميه')
    .replace(/(^|\s)(ب)?\s*سبع\s+ميه(?=\s|$)/g, '$1$2سبعميه')
    .replace(/(^|\s)(ب)?\s*ثمن\s+ميه(?=\s|$)/g, '$1$2ثمنميه')
    .replace(/(^|\s)(ب)?\s*تسع\s+ميه(?=\s|$)/g, '$1$2تسعميه');

  return s
    .split(/(\s+)/)
    .map((tok) => {
      if (!tok || /^\s+$/.test(tok)) return tok;
      const m = tok.match(/^([^\u0621-\u064Aa-z0-9]*)([\u0621-\u064Aa-z0-9]+)([^\u0621-\u064Aa-z0-9]*)$/i);
      if (!m) return tok;
      return `${m[1]}${fuzzyCorrectWord(m[2])}${m[3]}`;
    })
    .join('');
}

const WORD_NUMS = {
  'واحد': 1, 'واحده': 1, 'اثنين': 2, 'ثنين': 2, 'ثلاثه': 3, 'ثلاث': 3, 'تلاثه': 3,
  'اربعه': 4, 'اربع': 4, 'خمسه': 5, 'خمس': 5, 'سته': 6, 'ست': 6,
  'سبعه': 7, 'سبع': 7, 'ثمانيه': 8, 'ثمان': 8, 'تسعه': 9, 'تسع': 9,
  'عشره': 10, 'عشر': 10, 'احدعش': 11, 'اثنعش': 12, 'خمستعش': 15, 'خمسطعش': 15,
  'عشرين': 20, 'ثلاثين': 30, 'اربعين': 40, 'خمسين': 50, 'ستين': 60,
  'سبعين': 70, 'ثمانين': 80, 'تسعين': 90,
  'ميه': 100, 'مائه': 100, 'ميتين': 200, 'مئتين': 200,
  'ثلاثميه': 300, 'اربعميه': 400, 'خمسميه': 500, 'ستميه': 600,
  'سبعميه': 700, 'ثمنميه': 800, 'تسعميه': 900
};

function parseIraqiFraction(norm) {
  const reMinus = /(?:^|\s)(?:و\s*)?(?:الا|اله|إلا)\s*ربع(?=$|[\s.,،!؟])/;
  if (reMinus.test(norm)) {
    return { delta: -250, standalone: 750, isMinusQuarter: true, cleaned: norm.replace(reMinus, ' ').trim() };
  }
  const reThreeQ = /(?:^|\s)(?:و\s*)?(?:ب)?(?:ثلاث|ثلاثه|ثلث|تلث|تلت|تلاث)\s*(?:ارباع|اربع)(?=$|[\s.,،!؟])/;
  if (reThreeQ.test(norm)) {
    return { delta: 750, standalone: 750, isMinusQuarter: false, cleaned: norm.replace(reThreeQ, ' ').trim() };
  }
  const reHalf = /(?:^|\s)(?:و\s*)?(?:ب)?(?:نص|نصف)(?=$|[\s.,،!؟])/;
  if (reHalf.test(norm)) {
    return { delta: 500, standalone: 500, isMinusQuarter: false, cleaned: norm.replace(reHalf, ' ').trim() };
  }
  const reQuarter = /(?:^|\s)(?:و\s*)?(?:ب)?ربع(?=$|[\s.,،!؟])/;
  if (reQuarter.test(norm)) {
    return { delta: 250, standalone: 250, isMinusQuarter: false, cleaned: norm.replace(reQuarter, ' ').trim() };
  }
  return { delta: 0, standalone: 0, isMinusQuarter: false, cleaned: norm };
}

function applyIraqiFraction(baseIqd, frac) {
  if (!frac || (!frac.delta && !frac.standalone)) return baseIqd;
  if (baseIqd <= 0) return frac.standalone;
  if (frac.isMinusQuarter) return Math.max(0, baseIqd - 250);
  return baseIqd + frac.delta;
}

function extractAmountFromText(raw) {
  const norm = fuzzyCorrectText(raw);
  const frac = parseIraqiFraction(norm);
  const baseNorm = frac.cleaned;

  if (/مليون\s*(?:و\s*)?(?:ثلاث|ثلاثه|ثلث|تلث|تلت|تلاث)\s*(?:ارباع|اربع)/.test(norm)) return 1750000;
  if (/(?:ثلاث|ثلاثه|ثلث|تلث|تلت|تلاث)\s*(?:ارباع|اربع)\s*(?:ال)?مليون/.test(norm)) return 750000;
  if (/(?:ال)?مليون\s*(?:الا|اله|إلا)\s*ربع/.test(norm)) return 750000;
  if (/(?:ال)?مليون\s*(?:و\s*)?نص(?:ف)?/.test(norm)) return 1500000;
  if (/(?:ال)?مليون\s*(?:و\s*)?ربع/.test(norm)) return 1250000;
  if (/نص(?:ف)?\s*(?:ال)?مليون/.test(norm)) return 500000;
  if (/ربع\s*(?:ال)?مليون/.test(norm)) return 250000;
  if (/مليون/.test(baseNorm)) {
    const mDigit = baseNorm.match(/(\d+(?:\.\d+)?)\s*(?:ال)?مليون/);
    if (mDigit) return Number(mDigit[1]) * 1000000;
    return applyIraqiFraction(1000000, frac);
  }

  const numK = baseNorm.match(/(\d+(?:[.,]\d+)?)\s*(?:الف|الاف|الوف|الفا|الفه|k)(?=$|[\s.,،!؟])/);
  if (numK) {
    const base = parseFloat(numK[1].replace(',', '.'));
    return applyIraqiFraction(base * 1000, frac);
  }

  const mixedWordDigit = baseNorm.match(/(?:^|\s|ب)(?:([ا-ي]+)\s+و\s*(\d+)|(\d+)\s+و\s*(\d+))(?=$|\s)/);
  if (mixedWordDigit) {
    if (mixedWordDigit[1] && mixedWordDigit[2]) {
      const wVal = mixedWordDigit[1] === 'الف' ? 1000 : (mixedWordDigit[1] === 'الفين' ? 2000 : ((WORD_NUMS[mixedWordDigit[1]] || 0) >= 100 ? WORD_NUMS[mixedWordDigit[1]] : (WORD_NUMS[mixedWordDigit[1]] || 0) * 1000));
      const dVal = parseFloat(mixedWordDigit[2]);
      if (wVal > 0 && dVal > 0 && dVal < 1000) {
        return applyIraqiFraction(wVal + dVal, frac);
      }
    } else if (mixedWordDigit[3] && mixedWordDigit[4]) {
      const bVal = parseFloat(mixedWordDigit[3]);
      const dVal = parseFloat(mixedWordDigit[4]);
      const bIqd = (bVal > 0 && bVal < 100) ? bVal * 1000 : bVal;
      if (bIqd >= 1000 && dVal > 0 && dVal < 1000) {
        return applyIraqiFraction(bIqd + dVal, frac);
      }
    }
  }

  if (/(?:^|\s|ب)الفين(?=$|[\s.,،!؟])/.test(baseNorm)) return applyIraqiFraction(2000, frac);
  const wordMatches = baseNorm.match(/(?:^|\s|ب)([ا-ي]+)(?:\s+و\s*([ا-ي]+))?\s*(?:الف|الاف|الوف)(?:\s|$)/);
  if (wordMatches) {
    const w1 = WORD_NUMS[wordMatches[1]] || 0;
    const w2 = wordMatches[2] ? (WORD_NUMS[wordMatches[2]] || 0) : 0;
    const sum = w1 + w2;
    if (sum > 0) return applyIraqiFraction(sum * 1000, frac);
  }
  if (/(?:^|\s|ب)الف(?=$|[\s.,،!؟])/.test(baseNorm)) return applyIraqiFraction(1000, frac);

  const plainNum = baseNorm.match(/(\d+(?:[.,]\d+)?)/);
  if (plainNum) {
    const val = parseFloat(plainNum[1].replace(',', '.'));
    const baseIqd = (val > 0 && val < 100 && !/\bدينار\b/.test(baseNorm)) ? val * 1000 : val;
    return applyIraqiFraction(baseIqd, frac);
  }

  const compoundWordMatch = baseNorm.match(/(?:^|\s|ب)([ا-ي]+)\s+و([ا-ي]+)(?=$|\s)/);
  if (compoundWordMatch) {
    const w1 = WORD_NUMS[compoundWordMatch[1]] || 0;
    const w2 = WORD_NUMS[compoundWordMatch[2]] || 0;
    if (w1 > 0 && w2 > 0) {
      const sum = w1 + w2;
      const baseIqd = sum >= 100 ? sum : sum * 1000;
      return applyIraqiFraction(baseIqd, frac);
    }
  }

  for (const [w, val] of Object.entries(WORD_NUMS)) {
    if (new RegExp(`(?:^|\\s|ب)${w}(?:\\s|$)`).test(baseNorm)) {
      const baseIqd = val >= 100 ? val : val * 1000;
      return applyIraqiFraction(baseIqd, frac);
    }
  }
  if (frac.standalone > 0) return frac.standalone;
  return 0;
}

function suggestCategory(desc, type) {
  const n = normalizeArabic(desc).toLowerCase().trim();
  if (type === 'lent' || type === 'borrowed') return 'ديون وتسويات';
  if (type === 'income') return 'دخل وراتب';
  if (n && typeof appState !== 'undefined' && appState?.catMemory?.[n]) {
    return appState.catMemory[n];
  }
  if (/لفه|سندويش|بركر|بيتزا|تمن|مرق|شاورما|كص|فلافل|كباب|تكة|دولمة|برياني|مطعم|كافتيريا|غداء|عشاء|ريوك|فطور|قهوه|كوفي|جاي|شاي|صمون|خبز|سمك|دجاج|لحم|حلويات|بقلاوة|بقاله|سوبرماركت|اسواق|ماركت|مسواك|عصير|ببسي|مي|طلب|طلبات|توصيل|توترز|بلي\s*فود|shawarma|food|coffee|lunch/.test(n)) return 'طعام ومشروبات';
  if (/بنزين|بانزين|كاز|دهن|تكسي|تاكسي|كريم|بلي|اوبر|كيا|ستوته|توك\s*توك|نقل|سياره|كراج|غسل|بنجر|بنشر|صيانه|ميكانيك|بطاريه|تاير|fuel|taxi|uber/.test(n)) return 'نقل ومواصلات';
  if (/كارت|رصيد|اسيا|اسياسيل|زين|اثير|كورك|انترنت|نت|واي\s*فاي|برج|اشتراك|كهرباء|مولده|امبير|ايجار|ماء|ماي|فاتوره|غاز|قسط|جمعيه/.test(n)) return 'فواتير واشتراكات';
  if (/دواء|علاج|صيدليه|دكتور|طبيب|عياده|مستشفى|مختبر|تحليل|اشعه|سنان|اسنان|نظاره|عدسات|عملية/.test(n)) return 'صحة وعلاج';
  if (/سفر|فندق|تذكره|طيران|مطار|فيزا|جواز|سياحه|سينما|ملعب|طوبه|بلي|بليستيشن|كوفي\s*شوب|نرجيله|اركيله|منتزه|زياره/.test(n)) return 'سفر وترفيه';
  if (/ملابس|بنطلون|قميص|تيشيرت|عبايه|حذاء|جوتي|نعال|عطر|ساعه|حلاقه|حلاق|صالون|مكياج|تسوق|مول|هاتف|موبايل|ايفون|شاحن|سماعه|هديه/.test(n)) return 'تسوق وشخصي';
  return 'أخرى';
}

function parseBankNotification(rawText) {
  const s = normalizeArabic(String(rawText || '')).trim();
  if (!s) return null;
  const lower = s.toLowerCase();
  const isBankNotif = /سوبر\s*كي|superqi|super\s*qi|زين\s*كاش|zaincash|كي\s*كارد|qicard|الرافدين|الرشيد|مصرف|بطاقتك|رصيدك\s*المتبقي|تم\s*خصم|تم\s*ايداع|تم\s*استلام|debited|credited|iqd/i.test(lower);
  if (!isBankNotif) return null;

  let type = 'expense';
  if (/تم\s*ايداع|ايداع|تم\s*استلام|تحويل\s*اليك|استلمت|credited|received|deposit/.test(lower)) {
    type = 'income';
  }

  const amtMatch = s.match(/(\d[\d,.\s]*\d|\d+)\s*(?:د\.ع|دينار|iqd|دع)?/i);
  let amount = 0;
  if (amtMatch) {
    const cleanNum = amtMatch[1].replace(/[,\s]/g, '');
    amount = parseFloat(cleanNum) || 0;
  }
  if (!amount) return null;

  let desc = '';
  const merchantMatch = String(rawText || '').trim().match(/(?:لدي|لدى|في|من|الى|إلى|at|to|from)\s+([^\n،,.]+?)(?=\s+(?:بمبلغ|بتاريخ|الرصيد|المتبقي|رقم|balance|on|at|$)|[\n،,.]|$)/i);
  if (merchantMatch && merchantMatch[1]) {
    desc = merchantMatch[1].trim();
  }
  if (!desc || /^\d+$/.test(desc)) {
    desc = /سوبر\s*كي|superqi/i.test(lower)
      ? (type === 'income' ? 'إيداع سوبر كي' : 'دفع سوبر كي')
      : (/زين\s*كاش|zaincash/i.test(lower) ? 'عملية زين كاش' : 'عملية بنكية');
  }

  const category = suggestCategory(desc, type);
  return { type, amount, desc, category, person: '', method: 'card', dayOffset: 0 };
}

function buildDisplayDescription(raw, type, person) {
  const amountWords = Object.keys(WORD_NUMS).map((w) => `ب?${w}`).join('|');
  const fillerRe = new RegExp(
    `^(?:والله|يعني|تقريبا|اكلك|اكولك|اسمع|يمك|حبيبي|اليوم|امس|البارحه|امبارح|هسه|عيني|فدوه|بربك|زين|خوش|على|يم|من|الى|في|` +
    `${amountWords}|الاف|بالف|الف|بالفين|الفين|وربع|بربع|ربع|ونص|بنص|نص|ونصف|نصف|مليون|المليون|دينار|ب|اشتريت|صرفت|صرف|دفعت|اخذت|الدخل|الوارد|ضيف|سجل|خلي|` +
    `بالبطاقه|بطاقه|بالماستر|بالفيزا|سوبر|كي|زين|كاش|ماستر|كارد|الا|اله|ثلاث|ثلاثه|ثلث|تلث|تلت|تلاث|ارباع|اربع)$`
  );
  const preCleaned = String(raw ?? '')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/[٠-٩]/g, (d) => '0123456789'['٠١٢٣٤٥٦٧٨٩'.indexOf(d)])
    .replace(/(?<=\d)[,٬.](?=\d{3}(?:\D|$))/g, '')
    .replace(/\d+(?:[.,]\d+)?\s*(?:ألف|الف|الاف|آلاف|مليون|المليون|دينار|د\.ع|k)?/gi, ' ')
    .replace(/(?:^|\s)(?:سجل\s*يمك|قبل\s*شوي[ةه]|ماستر\s*كارد|فيزا\s*كارد|سوبر\s*كي|زين\s*كاش|كي\s*كارد)(?=\s|$)/gi, ' ')
    .trim();

  const tokens = preCleaned.split(/\s+/).filter(Boolean);
  const kept = [];
  for (const tok of tokens) {
    const cleanTok = tok.replace(/[.,،!؟]+$/g, '').replace(/^[.,،!؟]+/g, '');
    if (!cleanTok) continue;
    const normTok = normalizeArabic(cleanTok).toLowerCase();
    if (normTok && TYPO_MAP[normTok]) {
      const fixed = TYPO_MAP[normTok];
      if (fillerRe.test(fixed)) continue;
      kept.push(fixed);
      continue;
    }
    if (normTok.startsWith('ب') && normTok.length >= 4 && TYPO_MAP[normTok.slice(1)]) {
      const fixed = TYPO_MAP[normTok.slice(1)];
      if (fillerRe.test(fixed)) continue;
      kept.push(fixed);
      continue;
    }
    const strippedW = normTok.startsWith('و') && normTok.length > 2 ? normTok.slice(1) : normTok;
    if (fillerRe.test(normTok) || fillerRe.test(strippedW)) continue;
    if (/^(?:و|ب)$/.test(normTok)) continue;
    kept.push(cleanTok);
  }
  const res = kept.join(' ').replace(/\s+/g, ' ').trim();
  if (res) return res;
  return type === 'income' ? 'دخل' : (type === 'expense' ? 'مصروف' : (person ? `دين (${person})` : 'دين'));
}

function parseSmartSentence(rawText) {
  const bankParsed = parseBankNotification(rawText);
  if (bankParsed) return bankParsed;

  const raw = String(rawText ?? '').trim();
  const norm = fuzzyCorrectText(raw);

  let type = 'expense';
  if (/اقترضت|تداينت|استلفت|دين\s+من/.test(norm)) type = 'borrowed';
  else if (/قرضت|داينت|سلفت|ادينت\s+ل/.test(norm)) type = 'lent';
  else if (/راتب|استلمت|اجاني|دخل|الدخل|الوارد|وارد|مكافاه|ارباح|حواله|قبضت|كسبت|بعت|salary|income/.test(norm)) type = 'income';

  const method = /(?:بالبطاقه|بطاقه|بالماستر|ماستر\s*كارد|بالفيزا|فيزا\s*كارد|سوبر\s*كي|زين\s*كاش|كي\s*كارد)/.test(norm) ? 'card' : 'cash';
  const dayOffset = /(?:^|\s)(?:امس|البارحه|امبارح)(?=\s|$)/.test(norm) ? -1 : 0;
  const amount = extractAmountFromText(norm);

  let person = '';
  if (type === 'lent' || type === 'borrowed') {
    const rawPre = raw.replace(/[٠-٩]/g, (d) => '0123456789'['٠١٢٣٤٥٦٧٨٩'.indexOf(d)]);
    const rawMatch = rawPre.match(/(?:تداينت\s+من|اقترضت\s+من|استلفت\s+من|قرضت|داينت|سلفت)\s+([^\d\s]+)/);
    const pMatch = rawMatch || norm.match(/(?:تداينت\s+من|اقترضت\s+من|استلفت\s+من|قرضت|داينت|سلفت)\s+([^\d\s]+)/);
    if (pMatch) {
      const candidateNorm = normalizeArabic(pMatch[1]).toLowerCase();
      if (!WORD_NUMS[candidateNorm] && !['الف', 'الاف', 'مليون', 'دينار'].includes(candidateNorm)) {
        person = pMatch[1].trim();
      }
    }
  }

  const desc = buildDisplayDescription(raw, type, person);
  const category = suggestCategory(desc, type);
  return { type, amount, desc, category, person, method, dayOffset };
}

// --- VOICE FEEDBACK (TTS) & GENTLE CONFIRMATION CHIME ---
let soundMode = 'voice';
try {
  const savedMode = localStorage.getItem('mahfaztak_sound_mode');
  if (savedMode === 'voice' || savedMode === 'chime' || savedMode === 'mute') {
    soundMode = savedMode;
  } else if (localStorage.getItem('mahfaztak_tts_muted') === '1') {
    soundMode = 'mute';
  }
} catch {}

let chimeAudioCtx = null;
function playConfirmChime(kind = 'save') {
  if (soundMode === 'mute') return;
  try {
    const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    if (!AC) return;
    if (!chimeAudioCtx || chimeAudioCtx.state === 'closed') chimeAudioCtx = new AC();
    if (chimeAudioCtx.state === 'suspended') chimeAudioCtx.resume().catch(() => {});
    const now = chimeAudioCtx.currentTime;
    const playTone = (freq, startOffset, dur, peakGain) => {
      const osc = chimeAudioCtx.createOscillator();
      const gain = chimeAudioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(peakGain, now + startOffset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + dur);
      osc.connect(gain);
      gain.connect(chimeAudioCtx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + dur + 0.01);
    };
    if (kind === 'undo') {
      playTone(440, 0, 0.11, 0.04);
      playTone(349.23, 0.06, 0.12, 0.035);
    } else {
      playTone(587.33, 0, 0.085, 0.045);
      playTone(880, 0.06, 0.13, 0.045);
    }
  } catch {}
}

function updateTtsMuteBtn() {
  const labels = {
    voice: 'الصوت: الرد الصوتي الكامل',
    chime: 'الصوت: نغمة لطيفة فقط (بدون كلام)',
    mute: 'الصوت: صامت بالكامل'
  };
  const label = labels[soundMode] || labels.voice;
  const btn = document.getElementById('ttsMuteBtn');
  if (btn) {
    if (btn.classList.contains('menu-item-btn')) {
      btn.style.opacity = '1';
      btn.textContent = label;
    } else {
      btn.style.opacity = soundMode === 'mute' ? '0.5' : '1';
      btn.innerHTML = soundMode === 'mute'
        ? '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><line x1="23" y1="9" x2="17" y2="15"></line><line x1="17" y1="9" x2="23" y2="15"></line></svg>'
        : '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path><path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path></svg>';
    }
  }
  const sBtn = document.getElementById('settingsSoundModeBtn');
  if (sBtn) sBtn.textContent = label;
}

window.toggleTtsMute = function (explicitMode) {
  const order = ['voice', 'chime', 'mute'];
  if (explicitMode && order.includes(explicitMode)) {
    soundMode = explicitMode;
  } else {
    soundMode = order[(order.indexOf(soundMode) + 1) % order.length];
  }
  try {
    localStorage.setItem('mahfaztak_sound_mode', soundMode);
    localStorage.setItem('mahfaztak_tts_muted', soundMode === 'mute' ? '1' : '0');
  } catch {}
  if (soundMode !== 'voice') {
    try { window.speechSynthesis?.cancel(); } catch {}
  }
  if (soundMode === 'chime') playConfirmChime('save');
  updateTtsMuteBtn();
  triggerHaptic(8);
  const msgMap = {
    voice: 'تم تفعيل الرد الصوتي الكامل',
    chime: 'تم تفعيل وضع النغمة اللطيفة فقط (بدون كلام)',
    mute: 'تم كتم الصوت بالكامل'
  };
  showToast(msgMap[soundMode]);
};

function speakArabic(text) {
  try {
    if (soundMode === 'mute') return;
    if (soundMode === 'chime') {
      playConfirmChime('save');
      return;
    }
    if (typeof window === 'undefined' || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const cleanText = String(text ?? '')
      .replace(/د\.?\s*ع/g, '')
      .replace(/[✓🔗📸⚙️📊📋🤝💼☀️🌙💡🗓️]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleanText) return;
    const utter = new SpeechSynthesisUtterance(cleanText);
    utter.lang = 'ar-IQ';
    utter.rate = 1.05;
    window.speechSynthesis.speak(utter);
  } catch {}
}

window.handleVoiceCommand = function (rawText, fromVoice = true) {
  const raw = String(rawText ?? '').trim();
  if (!raw) {
    showToast('اكتب أو قل المعاملة أو الأمر أولاً');
    return;
  }
  const norm = fuzzyCorrectText(raw).trim();
  const inputEl = document.getElementById('smartTextInput');
  if (inputEl) inputEl.value = raw;

  const replyAction = (msg) => {
    showToast(msg);
    if (inputEl) inputEl.value = '';
  };

  const replyQuestion = (msg) => {
    showToast(msg);
    if (fromVoice) speakArabic(msg.replace(/[✓🔗📸⚙️📊📋🤝💼☀️🌙💡🗓️]/g, '').trim());
    if (inputEl) inputEl.value = '';
  };

  const getTopExpenseInfo = (list) => {
    const exps = list.filter((t) => t.type === 'expense');
    if (!exps.length) return null;
    const byCat = {};
    let biggest = exps[0];
    for (const t of exps) {
      byCat[t.category] = (byCat[t.category] || 0) + t.amount;
      if (t.amount > biggest.amount) biggest = t;
    }
    const topCat = Object.entries(byCat).sort((a, b) => b[1] - a[1])[0];
    return { topCatName: topCat[0], topCatAmount: topCat[1], biggest };
  };

  // 1. Navigation commands (silent)
  if (/^(?:افتح|روح|اعرض|عرض|انتقل\s+ل?|وديني)\s*(?:ال)?(?:معاملات|سجل|قائمه)/.test(norm) || /^(?:المعاملات|السجل)$/.test(norm)) {
    window.setTabByName('tx');
    replyAction('تم فتح المعاملات');
    return;
  }
  if (/^(?:افتح|روح|اعرض|عرض|انتقل\s+ل?|وديني)\s*(?:ال)?(?:ديون|تسويات)/.test(norm) || /^الديون$/.test(norm)) {
    window.setTabByName('debts');
    replyAction('تم فتح الديون');
    return;
  }
  if (/^(?:افتح|روح|اعرض|عرض|انتقل\s+ل?|وديني)\s*(?:ال)?(?:احصائيات|تقارير|مخططات)/.test(norm) || /^(?:الاحصائيات|التقارير)$/.test(norm)) {
    window.setTabByName('stats');
    replyAction('تم فتح الإحصائيات');
    return;
  }
  if (/^(?:افتح|روح|اعرض|عرض|انتقل\s+ل?|وديني)\s*(?:ال)?(?:صناديق|محافظ|نسخ)/.test(norm) || /^(?:الصناديق|المحافظ)$/.test(norm)) {
    window.setTabByName('funds');
    replyAction('تم فتح الصناديق');
    return;
  }

  // 1b. Voice Undo ("تراجع" / "امسح آخر معاملة")
  if (/^(?:تراجع|امسح\s*(?:ال)?معامله\s*(?:ال)?اخيره|امسح\s*اخر\s*معامله|احذف\s*اخر\s*معامله|الغاء\s*اخر\s*معامله)$/.test(norm)) {
    const fund = getActiveFund();
    const idx = appState.transactions.findIndex((t) => t.fundId === fund.id);
    if (idx === -1) {
      replyAction('ماكو أي معاملة للتراجع عنها');
      return;
    }
    const [removed] = appState.transactions.splice(idx, 1);
    saveState();
    window.renderAll();
    triggerHaptic(16);
    replyAction(`تم التراجع وحذف "${removed.desc}" (${formatIQD(removed.amount)})`);
    return;
  }

  // 1b-2. Voice Quick Edit Last Transaction Amount (#5)
  const editLastMatch = norm.match(/^(?:غير|عدل|خلي|بدل)\s*(?:ال)?(?:مبلغ|سعر)(?:\s*(?:ال)?معامله\s*(?:ال)?اخيره|\s*اخر\s*معامله)?\s*(?:الى|ل|ب)?\s*(.+)$/);
  if (editLastMatch) {
    const newAmt = extractAmountFromText(editLastMatch[1]);
    if (newAmt > 0) {
      const fund = getActiveFund();
      const lastTx = appState.transactions.find((t) => t.fundId === fund.id);
      if (!lastTx) {
        replyAction('ماكو معاملة لتعديلها');
        return;
      }
      lastTx.amount = newAmt;
      saveState();
      window.renderAll();
      triggerHaptic(12);
      replyAction(`تم تعديل مبلغ "${lastTx.desc}" إلى ${formatIQD(newAmt)}`);
      return;
    }
  }

  // 1c. Pay Installment via Voice (e.g. "ادفع قسط السيارة")
  const instPayMatch = norm.match(/^(?:ادفع|دفع|سدد)\s*(?:ال)?(?:قسط|جمعيه)\s*(.*)$/);
  if (instPayMatch) {
    const fund = getActiveFund();
    const qName = (instPayMatch[1] || '').trim().replace(/^ال/, '');
    const openInsts = (appState.installments || []).filter((i) => i.fundId === fund.id && i.paidMonths < i.totalMonths);
    if (!openInsts.length) {
      replyAction('ما عندك أي أقساط مفتوحة حالياً');
      return;
    }
    const match = qName
      ? openInsts.find((i) => normalizeArabic(i.name).toLowerCase().replace(/^ال/, '').includes(qName))
      : openInsts[0];
    if (!match) {
      replyAction(`ما لكيت قسط باسم "${qName}"`);
      return;
    }
    window.payInstallment(match.id);
    if (inputEl) inputEl.value = '';
    return;
  }

  // 1d. Pay / Settle Debt via Voice (e.g. "أحمد رجعلي 25 ألف" or "سددت لعلي 50 ألف")
  const debtPayA = norm.match(/^([^\d\s]+)\s+(?:رجعلي|رجع|سددلي|سدد|انطاني|دفع)\s+(.+)$/);
  const debtPayB = norm.match(/^(?:سددت|دفعت|رجعت)\s+(?:ل|الى\s+)?([^\d\s]+)\s+(.+)$/);
  const debtPayMatch = debtPayA || debtPayB;
  if (debtPayMatch) {
    const targetPerson = debtPayMatch[1].trim();
    const payAmt = extractAmountFromText(debtPayMatch[2]);
    if (payAmt > 0 && targetPerson) {
      const fund = getActiveFund();
      const openDebts = appState.transactions.filter(
        (t) => t.fundId === fund.id && (t.type === 'lent' || t.type === 'borrowed') && (t.paidAmount || 0) < t.amount
      );
      const debt = openDebts.find((t) => normalizeArabic(t.person || '').toLowerCase().includes(targetPerson));
      if (debt) {
        const remaining = debt.amount - (debt.paidAmount || 0);
        const applied = Math.min(remaining, payAmt);
        debt.paidAmount = (debt.paidAmount || 0) + applied;
        saveState();
        window.renderAll();
        triggerHaptic(14);
        replyAction(`تم تسجيل دفعة ${debt.person} (${formatIQD(applied)})`);
        return;
      }
    }
  }

  // 2. Safe Action commands (manual-only for destructive/overwrite edits)
  const addMatch = norm.match(/^(?:اريد\s*)?(?:ضيف|سجل|افتح\s*اضافه)\s*(?:ال)?(دخل|راتب|مصروف|دين|قرض)$/);
  if (addMatch) {
    const kind = addMatch[1];
    window.openManualEntry();
    const revType = document.getElementById('revType');
    const revCat = document.getElementById('revCat');
    const revDesc = document.getElementById('revDesc');
    if (kind === 'دخل' || kind === 'راتب') {
      if (revType) revType.value = 'income';
      if (revCat) revCat.value = 'دخل وراتب';
      if (revDesc) revDesc.value = kind;
    } else if (kind === 'دين' || kind === 'قرض') {
      if (revType) revType.value = kind === 'قرض' ? 'lent' : 'borrowed';
      if (revCat) revCat.value = 'ديون وتسويات';
    }
    window.toggleReviewPerson();
    const amtEl = document.getElementById('revAmount');
    if (amtEl && amtEl.focus) amtEl.focus();
    replyAction(`أدخل مبلغ ال${kind} واحفظه`);
    return;
  }
  if (/(?:افتح|سوي|شارك|صور|توليد)\s*(?:ال)?(?:كشف|صوره|مشاركه)/.test(norm)) {
    window.openShareStatementImage();
    replyAction('تم تجهيز صورة كشف المصاريف');
    return;
  }
  if (/(?:افتح|ضبط|غير|تعديل)\s*(?:موعد\s*)?(?:الراتب|الدوره)/.test(norm) && !/\d/.test(norm)) {
    window.openPaydayModal();
    replyAction('تم فتح إعدادات موعد الراتب');
    return;
  }
  if (/(?:افتح|ضبط|غير)\s*(?:سقف\s*)?(?:الميزانيه|السقف)/.test(norm) && !/\d/.test(norm)) {
    window.openBudgetModal();
    replyAction('تم فتح سقف الميزانية');
    return;
  }
  if (/(?:الوضع\s*الليلي|الوضع\s*النهاري|غير\s*المظهر|بدل\s*الثيم)/.test(norm)) {
    window.toggleTheme();
    replyAction('تم تبديل المظهر');
    return;
  }
  const fundSwitch = norm.match(/(?:حول|انتقل|افتح\s*صندوق|غير\s*الصندوق)\s+(?:الى\s+|ل)?(.+)/);
  if (fundSwitch) {
    const targetName = fundSwitch[1].trim();
    const match = appState.funds.find((f) => normalizeArabic(f.name).toLowerCase().includes(targetName));
    if (match) {
      window.switchFund(match.id);
      replyAction(`تم التحويل إلى صندوق ${match.name}`);
      return;
    }
  }

  // Deposit to Savings Goal via voice (e.g. "حول للقاصة 50 الف")
  const goalVoice = norm.match(/(?:حول|ضيف|خلي|ادخر)\s*(?:للقاصه|القاصه|قاصه|للهدف|الهدف)\s+(.+)/);
  if (goalVoice) {
    const amt = extractAmountFromText(goalVoice[1]);
    if (amt > 0) {
      const fund = getActiveFund();
      const goals = (appState.goals || []).filter((g) => g.fundId === fund.id);
      if (!goals.length) {
        replyAction('أنشئ هدفاً في القاصة أولاً من تبويب الإحصائيات');
        return;
      }
      const g = goals[0];
      g.saved = (g.saved || 0) + amt;
      appState.transactions.unshift({
        id: 'tx_goal_' + Date.now(),
        fundId: fund.id,
        type: 'expense',
        amount: amt,
        paidAmount: 0,
        desc: `تحويل للقاصة: ${g.name}`,
        category: 'أخرى',
        person: '',
        tags: ['#قاصة'],
        note: '',
        addedBy: fund.member || 'أنا',
        createdAt: new Date().toISOString()
      });
      saveState();
      window.renderAll();
      replyAction(`تم تحويل ${formatIQD(amt)} إلى قاصة "${g.name}"`);
      return;
    }
  }

  // 3. Smart Iraqi Voice Q&A (speaks back ONLY on questions)
  if (!/\d/.test(norm)) {
    const fund = getActiveFund();
    const sum = computeFundSummary(fund.id);
    const topInfo = getTopExpenseInfo(sum.list);

    // Month-over-month comparison
    if (/(?:قارن|مقارنه|الشهر\s*الفات|الشهر\s*السابق|الدوره\s*السابقه|الفرق\s*عن)/.test(norm)) {
      const archives = (appState.archives || []).filter((a) => a.fundId === fund.id);
      if (!archives.length) {
        replyQuestion('بعد ماكو شهر سابق مؤرشف حتى أقارن ويا، من يبدأ الشهر الجديد تنحفظ المقارنة تلقائياً.');
        return;
      }
      const prev = archives[0];
      const diff = sum.expense - prev.expense;
      const pct = prev.expense > 0 ? Math.round((Math.abs(diff) / prev.expense) * 100) : 0;
      if (diff < 0) {
        replyQuestion(`هذا الشهر صارف ${formatIQD(sum.expense)}، والشهر الفات صارف ${formatIQD(prev.expense)}، يعني وفّرت ${formatIQD(Math.abs(diff))} بنسبة ${pct}%، عاشت إيدك!`);
      } else if (diff > 0) {
        replyQuestion(`هذا الشهر صارف ${formatIQD(sum.expense)} بزيادة ${pct}% عن الشهر الفات (${formatIQD(prev.expense)}).`);
      } else {
        replyQuestion(`صرفك هذا الشهر متساوي وية الشهر الفات (${formatIQD(sum.expense)}).`);
      }
      return;
    }

    // Financial health / advice / summary
    if (/(?:شلون\s*وضعي|وضعي\s*المالي|نصحني|نصيحه|رايك\s*بصرفي|شنو\s*وضعي|شلون\s*الميزانيه|ملخص|تحليل)/.test(norm)) {
      const ratio = sum.income > 0 ? Math.round((sum.expense / sum.income) * 100) : 0;
      let msg = '';
      if (sum.balance <= 0) {
        msg = `دير بالك، رصيدك بصندوق ${fund.name} خلصان (${formatIQD(sum.balance)}).`;
      } else if (sum.income > 0 && ratio >= 85) {
        msg = `وضعك حرج شوية، صارف ${ratio}% من دخلك وباقيلك ${formatIQD(sum.balance)}.`;
      } else if (sum.income > 0) {
        msg = `وضعك تمام، باقيلك ${formatIQD(sum.balance)} وصارف ${ratio}% من دخلك.`;
      } else {
        msg = `رصيدك الحالي ${formatIQD(sum.balance)} ومصاريفك ${formatIQD(sum.expense)}.`;
      }
      if (topInfo) msg += ` أكثر شي صارف عليه هو ${topInfo.topCatName} بـ ${formatIQD(topInfo.topCatAmount)}.`;
      replyQuestion(msg);
      return;
    }

    // Where did my money go / top category
    if (/(?:وين\s*راحت|على\s*شنو\s*صرفت|اكثر\s*شي\s*صرفت|اعلى\s*مصروف|اكبر\s*صرفيه)/.test(norm)) {
      if (!topInfo) {
        replyQuestion('بعدك ما مسجل أي مصاريف بهذا الصندوق.');
        return;
      }
      replyQuestion(`أكثر شي راحت عليه فلوسك هو ${topInfo.topCatName} بمجموع ${formatIQD(topInfo.topCatAmount)}، وأكبر صرفية جانت ${topInfo.biggest.desc} بـ ${formatIQD(topInfo.biggest.amount)}.`);
      return;
    }

    // Installments / Jamiyah
    if (/(?:شكد|كم)?\s*(?:باقي|باقيلي|عليه|عندي)?\s*(?:اقساط|قسط|جمعيه|جمعيات)/.test(norm)) {
      const insts = (appState.installments || []).filter((i) => i.fundId === fund.id && i.paidMonths < i.totalMonths);
      if (!insts.length) {
        replyQuestion('ما عندك أي أقساط أو جمعيات مفتوحة حالياً.');
      } else {
        const remTotal = insts.reduce((s, i) => s + (i.totalMonths - i.paidMonths) * i.monthlyAmount, 0);
        replyQuestion(`عندك ${insts.length} أقساط مفتوحة، المتبقي الكلي ${formatIQD(remTotal)}.`);
      }
      return;
    }

    // Savings Goals / القاصة planning Q&A
    if (/(?:قاصه|هدف|اهداف|اوفر|توفير)/.test(norm)) {
      const goals = (appState.goals || []).filter((g) => g.fundId === fund.id && (g.saved || 0) < g.target);
      if (!goals.length) {
        replyQuestion('ما عندك أهداف ادخار مفتوحة حالياً، تگدر تضيف هدف من الإحصائيات.');
        return;
      }
      const matched = goals.find((g) => norm.includes(normalizeArabic(g.name).toLowerCase())) || goals[0];
      const rem = Math.max(0, matched.target - (matched.saved || 0));
      const perDay = Math.ceil(rem / 30);
      const perWeek = Math.ceil(rem / 4);
      replyQuestion(`لهدف "${matched.name}" باقيلك ${formatIQD(rem)}، إذا توفر باليوم ${formatIQD(perDay)} (أو بالأسبوع ${formatIQD(perWeek)}) تكمله بشهر.`);
      return;
    }

    // Balance
    if (/(?:شكد|كم|ما\s*هو|اعرض|كلي|قولي|عندي)?\s*(?:رصيدي|الرصيد|باقيلي|المتبقي|فلوسي)/.test(norm)) {
      let msg = `رصيدك الحالي بصندوق ${fund.name} هو ${formatIQD(sum.balance)}.`;
      if (fund.payday > 0 && sum.balance > 0) {
        const range = getPaydayCycleRange(fund.payday);
        if (range.daysLeft > 0) {
          const perDay = Math.floor(sum.balance / range.daysLeft);
          msg += ` يعني تگدر تصرف باليوم حوالي ${formatIQD(perDay)} لحد يوم الراتب.`;
        }
      }
      replyQuestion(msg);
      return;
    }

    // Category-specific Expenses (e.g. "شكد صرفت على الأكل هذا الأسبوع")
    const catQueryMatch = norm.match(/(?:على|ع|ب|ل)\s*(?:ال)?(اكل|طعام|مطعم|شرب|نقل|مواصلات|بنزين|بانزين|تكسي|فواتير|اشتراك|اشتراكات|كهرباء|انترنت|مولده|صحه|علاج|دواء|سفر|ترفيه|تسوق|ملابس)/);
    if (/(?:شكد|كم|ما\s*هو)?\s*(?:صرفت|مصروفي|المصاريف|صرفياتي)/.test(norm) && catQueryMatch) {
      const kw = catQueryMatch[1];
      let targetCat = 'أخرى';
      if (/اكل|طعام|مطعم|شرب/.test(kw)) targetCat = 'طعام ومشروبات';
      else if (/نقل|مواصلات|بنزين|بانزين|تكسي/.test(kw)) targetCat = 'نقل ومواصلات';
      else if (/فواتير|اشتراك|اشتراكات|كهرباء|انترنت|مولده/.test(kw)) targetCat = 'فواتير واشتراكات';
      else if (/صحه|علاج|دواء/.test(kw)) targetCat = 'صحة وعلاج';
      else if (/سفر|ترفيه/.test(kw)) targetCat = 'سفر وترفيه';
      else if (/تسوق|ملابس/.test(kw)) targetCat = 'تسوق وشخصي';

      let list = sum.list.filter((t) => t.type === 'expense' && t.category === targetCat);
      let periodLabel = 'بهاي الدورة';
      if (/اليوم/.test(norm)) {
        const todayStr = new Date().toDateString();
        list = list.filter((t) => new Date(t.createdAt).toDateString() === todayStr);
        periodLabel = 'اليوم';
      } else if (/اسبوع|هالاسبوع/.test(norm)) {
        const weekAgo = Date.now() - 7 * 24 * 3600 * 1000;
        list = list.filter((t) => new Date(t.createdAt).getTime() >= weekAgo);
        periodLabel = 'خلال آخر سبعة أيام';
      }
      const catTotal = list.reduce((s, t) => s + t.amount, 0);
      replyQuestion(catTotal === 0
        ? `ما صارف شي على ${targetCat} ${periodLabel}.`
        : `صارف على ${targetCat} ${periodLabel} ما مجموعه ${formatIQD(catTotal)} (${list.length} معاملات).`);
      return;
    }

    // Expenses (today / week / total)
    if (/(?:شكد|كم|ما\s*هو)?\s*(?:صرفت|مصروفي|المصاريف|صرفياتي)/.test(norm)) {
      if (/اليوم/.test(norm)) {
        const todayStr = new Date().toDateString();
        const todayExps = sum.list.filter((t) => t.type === 'expense' && new Date(t.createdAt).toDateString() === todayStr);
        const todayTotal = todayExps.reduce((s, t) => s + t.amount, 0);
        if (todayTotal === 0) {
          replyQuestion('اليوم بعدك ما صارف ولا دينار، عاشت إيدك!');
        } else {
          const todayTop = getTopExpenseInfo(todayExps);
          replyQuestion(`اليوم صارف ${formatIQD(todayTotal)}${todayTop ? `، وأكثر شي على ${todayTop.biggest.desc}` : ''}.`);
        }
      } else if (/اسبوع|هالاسبوع/.test(norm)) {
        const weekAgo = Date.now() - 7 * 24 * 3600 * 1000;
        const weekTotal = sum.list
          .filter((t) => t.type === 'expense' && new Date(t.createdAt).getTime() >= weekAgo)
          .reduce((s, t) => s + t.amount, 0);
        replyQuestion(`خلال آخر سبعة أيام صارف ${formatIQD(weekTotal)}.`);
      } else {
        replyQuestion(`مجموع مصاريفك واصل ${formatIQD(sum.expense)}${topInfo ? `، وأكثر فئة هي ${topInfo.topCatName}` : ''}.`);
      }
      return;
    }

    // Income
    if (/(?:شكد|كم)?\s*(?:دخلي|وارداتي|استلمت)/.test(norm)) {
      replyQuestion(`مجموع دخلك المسجل بصندوق ${fund.name} هو ${formatIQD(sum.income)}.`);
      return;
    }

    // Payday
    if (/(?:يمتى|متى|شكد\s*باقي\s*ل?|موعد)\s*(?:الراتب|راتبي)/.test(norm)) {
      if (!fund.payday) {
        replyQuestion('بعدك ما محدد موعد الراتب، تگدر تحدده من زر الضبط.');
      } else {
        const range = getPaydayCycleRange(fund.payday);
        replyQuestion(range.daysLeft === 0
          ? 'اليوم موعد استلام الراتب، بالبركة!'
          : `الراتب الجاي يوم ${range.nextDateLabel}، يعني باقيلك ${range.daysLeft} يوم.`);
      }
      return;
    }

    // Daily allowance
    if (/(?:شكد|كم|اكدر)?\s*(?:مسموحلي|مسموح|اصرف\s*اليوم|الميزانيه\s*اليوميه)/.test(norm)) {
      const el = document.getElementById('dailyAllowanceText');
      const txt = el && !el.classList.contains('hidden') && el.textContent.trim()
        ? el.textContent.trim()
        : 'حدد موعد الراتب حتى أحسبلك شكد تگدر تصرف باليوم.';
      replyQuestion(txt);
      return;
    }

    // Debts
    if (/(?:شكد|منو)?\s*(?:الي|اطلب|عليه|يطلبني|اطلبه|الديون|ديوني)/.test(norm)) {
      if (sum.lent === 0 && sum.borrowed === 0) {
        replyQuestion('ما عندك أي ديون حالياً، وضعك صافي.');
      } else {
        replyQuestion(`إلك يم الناس ${formatIQD(sum.lent)}، وعليك للناس ${formatIQD(sum.borrowed)}.`);
      }
      return;
    }
  }

  // 4. Default: instant 1-step transaction save (silent — no TTS!)
  window.instantSmartSave(fromVoice);
};

// --- MULTI-ITEM SPLITTER FOR CONTINUOUS SPEECH/TEXT (#7) ---
function splitMultiTransactions(raw) {
  const rawStr = String(raw ?? '').trim();
  if (!rawStr) return [];
  if (parseBankNotification(rawStr)) return [rawStr];
  const cleaned = rawStr
    .replace(/([٠-٩\d])[,٬](?=[٠-٩\d]{3}(?:\D|$))/g, '$1')
    .replace(/\s+(?:ثم|وبعدها|وهم|كذلك)\s+/g, '\n')
    .trim();
  if (!cleaned) return [];
  const coarse = cleaned.split(/[\n،,]+/).map((s) => s.trim()).filter(Boolean);
  const amountWords = Object.keys(WORD_NUMS).map((w) => `ب?${w}`).join('|');
  const fracTail = `(?:\\s+(?:(?:و\\s*)?(?:نص|نصف|ربع|ثلاث\\s*ارباع|ثلاثه\\s*ارباع|تلث\\s*اربع|تلت\\s*اربع)|(?:الا|اله|إلا)\\s*ربع))?`;
  const unitTail = `(?:\\s*(?:الف|الاف|الوف|مليون|دينار|د\\.ع|k))?`;
  const amtPattern = new RegExp(
    `(?:^|\\s)(` +
      `(?:ب)?\\d+(?:[.,]\\d+)?${unitTail}${fracTail}` +
      `|(?:ب)?(?:${amountWords})(?:\\s+و\\s*(?:${amountWords}))?(?:\\s*(?:الف|الاف|الوف))?${fracTail}` +
      `|(?:ب)?(?:ميه|مائه|ميتين|مئتين|ثلاثميه|اربعميه|خمسميه|ستميه|سبعميه|ثمنميه|تسعميه|الفين|الف|ثلاث\\s*ارباع|تلث\\s*اربع|تلت\\s*اربع|الا\\s*ربع|اله\\s*ربع|ربع|نص|نصف)${fracTail}` +
    `)(?=$|\\s)`,
    'gi'
  );
  const results = [];
  for (const chunk of coarse) {
    const normChunk = fuzzyCorrectText(chunk);
    const matches = [...normChunk.matchAll(amtPattern)];
    if (matches.length <= 1) {
      results.push(chunk);
      continue;
    }
    let cursor = 0;
    for (const m of matches) {
      const end = m.index + m[0].length;
      let part = normChunk.slice(cursor, end).trim();
      if (cursor > 0) part = part.replace(/^و(?:\s+|(?=[ابدتس]))/, '').trim();
      if (part) results.push(part);
      cursor = end;
    }
    const tail = normChunk.slice(cursor).trim();
    if (tail && results.length) {
      results[results.length - 1] = `${results[results.length - 1]} ${tail}`.trim();
    }
  }
  return results.filter(Boolean);
}

let wantListening = false;
let finalVoiceTranscript = '';

let audioMeterCtx = null;
let audioMeterStream = null;
let audioMeterRaf = null;
let continuousVoiceMode = false;

window.toggleContinuousVoice = function (enabled) {
  continuousVoiceMode = !!enabled;
  showToast(continuousVoiceMode ? 'تم تفعيل وضع التسجيل المتواصل' : 'تم إيقاف الوضع المتواصل');
};

function startVoiceMeter(stream) {
  stopVoiceMeter(false);
  audioMeterStream = stream || null;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC || !stream) return;
    audioMeterCtx = new AC();
    const src = audioMeterCtx.createMediaStreamSource(stream);
    const analyser = audioMeterCtx.createAnalyser();
    analyser.fftSize = 64;
    src.connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);
    const bars = Array.from(document.querySelectorAll('#voiceWaveMeter span'));
    const tick = () => {
      if (!audioMeterCtx || !bars.length) return;
      analyser.getByteFrequencyData(data);
      for (let i = 0; i < bars.length; i++) {
        const v = data[i * 2 + 1] || 0;
        const h = Math.max(4, Math.min(22, Math.round((v / 255) * 20) + 4));
        bars[i].style.height = h + 'px';
      }
      audioMeterRaf = requestAnimationFrame(tick);
    };
    tick();
  } catch {}
}

function stopVoiceMeter(stopTracks = true) {
  if (audioMeterRaf) {
    cancelAnimationFrame(audioMeterRaf);
    audioMeterRaf = null;
  }
  if (audioMeterCtx) {
    try { audioMeterCtx.close(); } catch {}
    audioMeterCtx = null;
  }
  if (stopTracks && audioMeterStream) {
    try { audioMeterStream.getTracks().forEach((tr) => tr.stop()); } catch {}
    audioMeterStream = null;
  }
}

function setVoiceUiState(active) {
  const btn = document.getElementById('micBtn');
  const orbBtn = document.getElementById('bnavMicBtn');
  const fabBtn = document.getElementById('floatingMicFab');
  const statusEl = document.getElementById('voiceStatus');
  const micLabel = document.getElementById('micLabel');
  const liveEl = document.getElementById('voiceLivePreview');
  if (btn) btn.classList.toggle('listening', active);
  if (orbBtn) orbBtn.classList.toggle('listening', active);
  if (fabBtn) fabBtn.classList.toggle('listening', active);
  if (micLabel) micLabel.textContent = active ? 'إيقاف وحفظ' : 'تكلّم';
  if (statusEl) statusEl.classList.toggle('hidden', !active);
  if (active && liveEl) liveEl.textContent = 'جاري الاستماع...';
  if (!active) stopVoiceMeter(true);
  if (active) triggerHaptic(10);
}

(function initDraggableFloatingMic() {
  const fab = document.getElementById('floatingMicFab');
  if (!fab || typeof window === 'undefined') return;
  try {
    const saved = JSON.parse(localStorage.getItem('mahfaztak_fab_pos') || 'null');
    if (saved && typeof saved.x === 'number' && typeof saved.y === 'number') {
      fab.style.right = 'auto';
      fab.style.bottom = 'auto';
      fab.style.left = Math.min(Math.max(8, saved.x), Math.max(8, window.innerWidth - 58)) + 'px';
      fab.style.top = Math.min(Math.max(8, saved.y), Math.max(8, window.innerHeight - 58)) + 'px';
    }
  } catch {}

  let dragging = false;
  let moved = false;
  let startX = 0, startY = 0, origLeft = 0, origTop = 0;

  fab.addEventListener('pointerdown', (e) => {
    dragging = true;
    moved = false;
    const rect = fab.getBoundingClientRect();
    origLeft = rect.left;
    origTop = rect.top;
    startX = e.clientX;
    startY = e.clientY;
    if (fab.setPointerCapture) fab.setPointerCapture(e.pointerId);
  });

  fab.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (Math.abs(dx) > 5 || Math.abs(dy) > 5) moved = true;
    if (!moved) return;
    const nx = Math.min(Math.max(8, origLeft + dx), window.innerWidth - 58);
    const ny = Math.min(Math.max(8, origTop + dy), window.innerHeight - 58);
    fab.style.right = 'auto';
    fab.style.bottom = 'auto';
    fab.style.left = nx + 'px';
    fab.style.top = ny + 'px';
  });

  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    if (moved) {
      const rect = fab.getBoundingClientRect();
      try { localStorage.setItem('mahfaztak_fab_pos', JSON.stringify({ x: rect.left, y: rect.top })); } catch {}
    } else {
      window.toggleVoiceInput();
    }
  };
  fab.addEventListener('pointerup', endDrag);
  fab.addEventListener('pointercancel', () => { dragging = false; });
})();

function pickBestTranscriptAlternative(result) {
  if (!result || !result.length) return '';
  let best = result[0]?.transcript || '';
  let bestScore = -1;
  for (let j = 0; j < result.length; j++) {
    const t = result[j]?.transcript || '';
    if (!t) continue;
    const norm = fuzzyCorrectText(t);
    let score = (result[j]?.confidence || 0.5) * 10;
    if (/\d/.test(norm)) score += 12;
    if (/الف|الاف|الفين|مليون|خمسميه|ميتين|ربع|نص|ارباع|دخل|صرف|رصيد|افتح|قسط|تراجع|رجعلي|سدد/.test(norm)) score += 16;
    if (extractAmountFromText(norm) > 0) score += 25;
    if (suggestCategory(norm, 'expense') !== 'أخرى') score += 12;
    if (score > bestScore) {
      bestScore = score;
      best = t;
    }
  }
  return best;
}

let silenceAutoSaveTimer = null;
function clearSilenceTimer() {
  if (silenceAutoSaveTimer) {
    clearTimeout(silenceAutoSaveTimer);
    silenceAutoSaveTimer = null;
  }
}

window.cancelVoiceInput = function () {
  clearSilenceTimer();
  wantListening = false;
  isListening = false;
  finalVoiceTranscript = '';
  const inputEl = document.getElementById('smartTextInput');
  if (inputEl) inputEl.value = '';
  try { if (recognition) recognition.abort(); } catch {}
  setVoiceUiState(false);
  showToast('تم إلغاء التسجيل الصوتي');
};

let ignoreNextMicClick = false;
let whisperBoostMode = false;
try { whisperBoostMode = localStorage.getItem('mahfaztak_whisper') === '1'; } catch {}

window.toggleWhisperBoost = function (enabled) {
  whisperBoostMode = !!enabled;
  try { localStorage.setItem('mahfaztak_whisper', whisperBoostMode ? '1' : '0'); } catch {}
  showToast(whisperBoostMode ? 'تم تفعيل وضع الصوت الناصي (التقاط أعمق)' : 'تم إرجاع الوضع العادي');
};

window.useKeyboardDictation = function () {
  window.cancelVoiceInput();
  const inp = document.getElementById('smartTextInput');
  if (inp) {
    inp.focus();
    showToast('اضغط على مايك الكيبورد بالأسفل للتحدث بعزل الضوضاء العالي');
  }
};

window.testMicSensitivity = async function () {
  if (!navigator?.mediaDevices?.getUserMedia) {
    showToast('المتصفح لا يدعم فحص الميكروفون المباشر');
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { autoGainControl: true, noiseSuppression: true, echoCancellation: true }
    });
    startVoiceMeter(stream);
    const statusEl = document.getElementById('voiceStatus');
    const liveEl = document.getElementById('voiceLivePreview');
    if (statusEl) statusEl.classList.remove('hidden');
    if (liveEl) liveEl.textContent = 'فحص المايك (تكلّم الآن لمدة 4 ثوانٍ)...';
    setTimeout(() => {
      stopVoiceMeter(true);
      if (!wantListening && statusEl) statusEl.classList.add('hidden');
      showToast('انتهى فحص المايك — المايك يعمل بشكل سليم');
    }, 4000);
  } catch {
    showToast('لم يتم منح إذن الميكروفون — فعّله من إعدادات المتصفح');
  }
};

// --- VOICE RECOGNITION (SYNCHRONOUS GESTURE START FOR iOS & ANDROID) ---
window.toggleVoiceInput = function () {
  if (ignoreNextMicClick) {
    ignoreNextMicClick = false;
    return;
  }
  // Immediately silence any active voice assistant speech when mic is tapped
  try {
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
  } catch {}
  clearSilenceTimer();
  stopVoiceMeter(true);

  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    showToast('متصفحك لا يدعم المايك المباشر — استخدم مايك الكيبورد داخل مربع الكتابة');
    const inp = document.getElementById('smartTextInput');
    if (inp) inp.focus();
    return;
  }

  // Second tap: stop recording and process everything captured
  if (wantListening || isListening) {
    wantListening = false;
    isListening = false;
    setVoiceUiState(false);
    try { if (recognition) recognition.stop(); } catch {}
    const captured = (document.getElementById('smartTextInput')?.value || finalVoiceTranscript || '').trim();
    if (captured) {
      window.handleVoiceCommand(captured, true);
    } else {
      showToast('لم يتم التقاط كلام — قرّب المايك وحاول مرة أخرى');
    }
    return;
  }

  // First tap: MUST call recognition.start() synchronously inside tap gesture (critical for iOS Safari & Android!)
  wantListening = true;
  isListening = true;
  finalVoiceTranscript = '';
  const inputEl = document.getElementById('smartTextInput');
  if (inputEl) inputEl.value = '';
  setVoiceUiState(true);

  const ua = (navigator && navigator.userAgent) || '';
  const isSafariOrIOS = /iP(hone|ad|od)/.test(ua) || (/Safari/.test(ua) && !/Chrome|CriOS|Edg|FxiOS/.test(ua));
  const langCandidates = isSafariOrIOS ? ['ar-SA', 'ar-IQ', 'ar'] : ['ar-IQ', 'ar-SA', 'ar'];
  let langIdx = 0;
  let noSpeechRetries = 0;
  let gotAnyResult = false;

  const startSession = () => {
    if (!wantListening) return;
    recognition = new SR();
    recognition.lang = langCandidates[langIdx] || 'ar-SA';
    recognition.continuous = !isSafariOrIOS;
    recognition.interimResults = true;
    recognition.maxAlternatives = 5;

    recognition.onaudiostart = () => {
      const liveEl = document.getElementById('voiceLivePreview');
      if (liveEl && !finalVoiceTranscript) {
        liveEl.textContent = whisperBoostMode ? 'المايك مفتوح (وضع الصوت الناصي)...' : 'المايك مفتوح — تكلّم الآن...';
      }
    };

    recognition.onresult = (event) => {
      gotAnyResult = true;
      noSpeechRetries = 0;
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const piece = res.isFinal ? pickBestTranscriptAlternative(res) : (res[0]?.transcript || '');
        if (res.isFinal) {
          finalVoiceTranscript = `${finalVoiceTranscript} ${piece}`.trim();
        } else {
          interim = `${interim} ${piece}`.trim();
        }
      }
      const combined = `${finalVoiceTranscript} ${interim}`.trim();
      const normCombined = normalizeArabic(combined).toLowerCase();

      // Voice Cancel command (#3)
      if (/(?:^|\s)(?:الغاء|كنسل|لا\s*تسجل)$/.test(normCombined)) {
        window.cancelVoiceInput();
        return;
      }

      // Stop continuous mode phrase
      if (continuousVoiceMode && /(?:^|\s)(?:خلاص|انتهيت|وقف)$/.test(normCombined)) {
        const cleanBeforeStop = combined.replace(/(?:خلاص|انتهيت|وقف)\s*$/i, '').trim();
        wantListening = false;
        isListening = false;
        setVoiceUiState(false);
        try { if (recognition) recognition.stop(); } catch {}
        if (cleanBeforeStop) window.handleVoiceCommand(cleanBeforeStop, true);
        else showToast('تم إيقاف التسجيل المتواصل');
        return;
      }

      if (inputEl) inputEl.value = combined;
      const liveEl = document.getElementById('voiceLivePreview');
      if (liveEl) liveEl.textContent = combined || 'جاري الاستماع...';

      const silenceMs = whisperBoostMode ? 3600 : 2700;
      if (!isSafariOrIOS && wantListening && combined) {
        clearSilenceTimer();
        silenceAutoSaveTimer = setTimeout(() => {
          if (!wantListening) return;
          const textToSave = ((inputEl && inputEl.value) || finalVoiceTranscript || '').trim();
          if (continuousVoiceMode) {
            finalVoiceTranscript = '';
            if (inputEl) inputEl.value = '';
            if (liveEl) liveEl.textContent = 'تم الحفظ — تكلّم بالمعاملة التالية...';
            if (textToSave) window.handleVoiceCommand(textToSave, true);
          } else {
            wantListening = false;
            isListening = false;
            setVoiceUiState(false);
            try { if (recognition) recognition.stop(); } catch {}
            if (textToSave) window.handleVoiceCommand(textToSave, true);
          }
        }, silenceMs);
      }
    };

    recognition.onerror = (e) => {
      const err = e?.error || '';
      if ((err === 'language-not-supported' || err === 'service-not-allowed') && langIdx < langCandidates.length - 1) {
        langIdx += 1;
        try { startSession(); } catch {}
        return;
      }
      if (err === 'not-allowed') {
        wantListening = false;
        isListening = false;
        setVoiceUiState(false);
        showToast(isSafariOrIOS
          ? 'اسمح بالميكروفون من إعدادات Safari أو استخدم مايك الكيبورد'
          : 'يرجى السماح بإذن الميكروفون من المتصفح');
      } else if (err === 'no-speech') {
        if (wantListening && noSpeechRetries < 2) {
          noSpeechRetries += 1;
          const liveEl = document.getElementById('voiceLivePreview');
          if (liveEl) liveEl.textContent = 'لم أسمع بوضوح — تكلّم الآن...';
        }
      } else if (err !== 'aborted') {
        wantListening = false;
        isListening = false;
        setVoiceUiState(false);
        showToast('تعذر التقاط الصوت — جرب مايك الكيبورد');
      }
    };

    recognition.onend = () => {
      if (isSafariOrIOS) {
        if (wantListening) {
          const captured = ((inputEl && inputEl.value) || finalVoiceTranscript || '').trim();
          if (!captured && !gotAnyResult && langIdx < langCandidates.length - 1) {
            langIdx += 1;
            try { startSession(); return; } catch {}
          }
          wantListening = false;
          isListening = false;
          setVoiceUiState(false);
          if (captured) window.handleVoiceCommand(captured, true);
          else showToast('لم يُلتقط صوت — فعّل المايك أو اضغط داخل المربع واستخدم مايك كيبورد الآيفون');
        }
        return;
      }
      if (wantListening) {
        setTimeout(() => {
          if (!wantListening) return;
          try { startSession(); } catch {
            wantListening = false;
            isListening = false;
            setVoiceUiState(false);
          }
        }, 60);
      } else {
        isListening = false;
        setVoiceUiState(false);
      }
    };

    try {
      recognition.start();
    } catch {
      wantListening = false;
      isListening = false;
      setVoiceUiState(false);
      showToast('تعذر تشغيل الميكروفون — استخدم مايك الكيبورد');
    }
  };

  startSession();
};

// Hold-to-Talk (Press & Hold > 380ms like WhatsApp voice note, release to save — zero double-toggle)
(function initHoldToTalkMic() {
  if (typeof document === 'undefined') return;
  ['micBtn', 'bnavMicBtn'].forEach((id) => {
    const btn = document.getElementById(id);
    if (!btn) return;
    let pressStart = 0;
    let holdTimer = null;
    let didHoldStart = false;
    btn.addEventListener('pointerdown', () => {
      pressStart = Date.now();
      didHoldStart = false;
      holdTimer = setTimeout(() => {
        if (!wantListening && !isListening) {
          didHoldStart = true;
          ignoreNextMicClick = false;
          window.toggleVoiceInput();
        }
      }, 380);
    });
    const finishHold = () => {
      if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
      const heldMs = Date.now() - pressStart;
      if (didHoldStart && heldMs >= 380) {
        ignoreNextMicClick = true;
        setTimeout(() => { ignoreNextMicClick = false; }, 450);
        if (wantListening || isListening) {
          window.toggleVoiceInput(true);
        }
      }
      didHoldStart = false;
    };
    btn.addEventListener('pointerup', finishHold);
    btn.addEventListener('pointercancel', () => {
      if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
      didHoldStart = false;
    });
  });
})();

// --- CASH VS CARD METHOD, CUSTOM DATE PICKER, AUTOCOMPLETE & DUPLICATE GUARD ---
let revMethod = 'cash';
let revDayOffset = 0;
let revCustomDateStr = '';
let revDateChanged = false;
let revCurrentSuggestions = [];
let pendingDuplicateAction = null;

function formatLocalYmd(dateOrIso = new Date()) {
  const d = dateOrIso instanceof Date ? dateOrIso : new Date(dateOrIso);
  const valid = Number.isNaN(d.getTime()) ? new Date() : d;
  const pad = (n) => String(n).padStart(2, '0');
  return `${valid.getFullYear()}-${pad(valid.getMonth() + 1)}-${pad(valid.getDate())}`;
}

function parseLocalDateStrToIso(dateStr) {
  const m = String(dateStr || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return new Date().toISOString();
  const now = new Date();
  const d = new Date(
    Number(m[1]),
    Number(m[2]) - 1,
    Number(m[3]),
    now.getHours(),
    now.getMinutes(),
    now.getSeconds(),
    now.getMilliseconds()
  );
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

function syncRevDateUi() {
  const btn = document.getElementById('revDateBtn');
  const customInput = document.getElementById('revCustomDateInput');
  const customLabel = document.getElementById('revCustomDateLabel');
  const todayStr = formatLocalYmd(new Date());
  const yestStr = formatLocalYmd(new Date(Date.now() - 86400000));
  const targetStr = revCustomDateStr || (revDayOffset === -1 ? yestStr : todayStr);
  if (customInput && customInput.value !== targetStr) {
    customInput.value = targetStr;
  }
  if (revCustomDateStr) {
    const parts = revCustomDateStr.split('-');
    const shortLabel = parts.length === 3 ? `${Number(parts[2])}/${Number(parts[1])}` : revCustomDateStr;
    if (btn) {
      btn.textContent = shortLabel;
      btn.classList.add('yesterday-active');
    }
    if (customLabel) customLabel.textContent = `${shortLabel} (${revCustomDateStr})`;
  } else {
    if (btn) {
      btn.textContent = revDayOffset === -1 ? 'أمس' : 'اليوم';
      btn.classList.toggle('yesterday-active', revDayOffset === -1);
    }
    if (customLabel) customLabel.textContent = revDayOffset === -1 ? `أمس (${yestStr})` : 'اليوم (التقويم)';
  }
}

function setRevMethod(method = 'cash') {
  revMethod = method === 'card' ? 'card' : 'cash';
  const btn = document.getElementById('revMethodBtn');
  if (btn) {
    btn.textContent = revMethod === 'card' ? 'بطاقة' : 'كاش';
    btn.classList.toggle('card-active', revMethod === 'card');
  }
}

window.toggleRevMethod = function () {
  setRevMethod(revMethod === 'cash' ? 'card' : 'cash');
  triggerHaptic(8);
  if (typeof saveTxDraft === 'function') saveTxDraft();
};

function setRevDate(offset = 0, explicit = false) {
  revDayOffset = offset === -1 ? -1 : 0;
  revCustomDateStr = '';
  revDateChanged = !!explicit;
  syncRevDateUi();
}

window.setRevCustomDate = function (dateStr, explicit = true) {
  const clean = String(dateStr || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    setRevDate(0, !!explicit);
    if (explicit && typeof saveTxDraft === 'function') saveTxDraft();
    return;
  }
  const todayStr = formatLocalYmd(new Date());
  const yestStr = formatLocalYmd(new Date(Date.now() - 86400000));
  if (clean === todayStr) {
    revDayOffset = 0;
    revCustomDateStr = '';
  } else if (clean === yestStr) {
    revDayOffset = -1;
    revCustomDateStr = '';
  } else {
    revDayOffset = 0;
    revCustomDateStr = clean;
  }
  revDateChanged = !!explicit;
  syncRevDateUi();
  if (explicit) {
    triggerHaptic(8);
    if (typeof saveTxDraft === 'function') saveTxDraft();
  }
};

window.toggleRevDate = function () {
  if (revCustomDateStr) {
    setRevDate(0, true);
  } else {
    setRevDate(revDayOffset === 0 ? -1 : 0, true);
  }
  triggerHaptic(8);
  if (typeof saveTxDraft === 'function') saveTxDraft();
};

const TX_DRAFT_STORAGE_KEY = 'mahfaztak_tx_draft';
const TX_DRAFT_TTL_MS = 24 * 60 * 60 * 1000;
let suppressTxDraftSave = false;

function clearTxDraft() {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(TX_DRAFT_STORAGE_KEY);
  } catch {}
}

function saveTxDraft() {
  if (suppressTxDraftSave || typeof document === 'undefined') return;
  const reviewBox = document.getElementById('reviewBox');
  const smartEl = document.getElementById('smartTextInput');
  const smartText = smartEl ? smartEl.value : '';
  const isReviewOpen = Boolean(reviewBox && !reviewBox.classList.contains('hidden'));
  if (isReviewOpen) {
    const editId = document.getElementById('revEditId')?.value || '';
    if (editId) return;
    const type = document.getElementById('revType')?.value || 'expense';
    const category = document.getElementById('revCat')?.value || '';
    const amount = document.getElementById('revAmount')?.value || '';
    const desc = document.getElementById('revDesc')?.value || '';
    const person = document.getElementById('revPerson')?.value || '';
    const tags = document.getElementById('revTags')?.value || '';
    const note = document.getElementById('revNote')?.value || '';
    const pinQuick = Boolean(document.getElementById('revPinQuick')?.checked);
    const hasMeaningfulData = Boolean(
      amount.trim() ||
      desc.trim() ||
      person.trim() ||
      tags.trim() ||
      note.trim() ||
      revCustomDateStr ||
      revDayOffset === -1 ||
      revMethod === 'card' ||
      pinQuick ||
      smartText.trim()
    );
    if (!hasMeaningfulData) {
      clearTxDraft();
      return;
    }
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(TX_DRAFT_STORAGE_KEY, JSON.stringify({
          mode: 'review',
          smartText,
          type,
          category,
          amount,
          desc,
          person,
          tags,
          note,
          method: revMethod || 'cash',
          dayOffset: revDayOffset || 0,
          customDateStr: revCustomDateStr || '',
          pinQuick,
          updatedAt: Date.now()
        }));
      }
    } catch {}
    return;
  }

  if (smartText.trim()) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(TX_DRAFT_STORAGE_KEY, JSON.stringify({
          mode: 'smart',
          smartText,
          updatedAt: Date.now()
        }));
      }
    } catch {}
  } else {
    clearTxDraft();
  }
}

function restoreTxDraftIfAny() {
  if (typeof document === 'undefined' || typeof localStorage === 'undefined') return false;
  let raw = null;
  try {
    raw = localStorage.getItem(TX_DRAFT_STORAGE_KEY);
  } catch {
    return false;
  }
  if (!raw) return false;
  let draft = null;
  try {
    draft = JSON.parse(raw);
  } catch {
    clearTxDraft();
    return false;
  }
  if (!draft || typeof draft !== 'object' || !draft.updatedAt || (Date.now() - Number(draft.updatedAt)) > TX_DRAFT_TTL_MS) {
    clearTxDraft();
    return false;
  }

  const smartEl = document.getElementById('smartTextInput');
  if (draft.mode === 'review') {
    const hasAny = Boolean(
      String(draft.amount || '').trim() ||
      String(draft.desc || '').trim() ||
      String(draft.person || '').trim() ||
      String(draft.tags || '').trim() ||
      String(draft.note || '').trim() ||
      draft.customDateStr ||
      draft.dayOffset === -1 ||
      draft.method === 'card' ||
      draft.pinQuick ||
      String(draft.smartText || '').trim()
    );
    if (!hasAny) {
      clearTxDraft();
      return false;
    }
    suppressTxDraftSave = true;
    try {
      if (smartEl) {
        smartEl.value = String(draft.smartText || '');
        if (typeof window.updatePriceMemoryHint === 'function') window.updatePriceMemoryHint(smartEl.value);
      }
      const editIdEl = document.getElementById('revEditId');
      const titleEl = document.getElementById('reviewBoxTitle');
      const typeEl = document.getElementById('revType');
      const catEl = document.getElementById('revCat');
      const amtEl = document.getElementById('revAmount');
      const descEl = document.getElementById('revDesc');
      const personEl = document.getElementById('revPerson');
      const tagsEl = document.getElementById('revTags');
      const noteEl = document.getElementById('revNote');
      const pinEl = document.getElementById('revPinQuick');
      if (editIdEl) editIdEl.value = '';
      if (titleEl) titleEl.textContent = 'مراجعة المعاملة';
      if (typeEl) typeEl.value = ['expense', 'income', 'lent', 'borrowed'].includes(draft.type) ? draft.type : 'expense';
      if (catEl && draft.category) {
        if (!Array.from(catEl.options).some((o) => o.value === draft.category)) {
          const opt = document.createElement('option');
          opt.value = draft.category;
          opt.textContent = draft.category;
          catEl.appendChild(opt);
        }
        catEl.value = draft.category;
      }
      if (amtEl) amtEl.value = String(draft.amount || '');
      if (descEl) descEl.value = String(draft.desc || '');
      if (personEl) personEl.value = String(draft.person || '');
      if (tagsEl) tagsEl.value = String(draft.tags || '');
      if (noteEl) noteEl.value = String(draft.note || '');
      if (pinEl) pinEl.checked = Boolean(draft.pinQuick);
      setRevMethod(draft.method || 'cash');
      if (draft.customDateStr) {
        window.setRevCustomDate(draft.customDateStr, false);
      } else {
        setRevDate(draft.dayOffset === -1 ? -1 : 0, false);
      }
      const shouldOpenExtras = Boolean(
        String(draft.tags || '').trim() ||
        String(draft.note || '').trim() ||
        draft.customDateStr ||
        draft.pinQuick
      );
      window.toggleReviewExtras(shouldOpenExtras);
      window.clearReceiptDraft();
      window.toggleReviewPerson();
      const revBox = document.getElementById('reviewBox');
      if (revBox) revBox.classList.remove('hidden');
      window.updateRevAmountHint();
      window.renderRevSuggestions();
      syncFloatingMicVisibility();
    } finally {
      suppressTxDraftSave = false;
    }
    showToast('تم استرجاع آخر مسودة غير محفوظة');
    return true;
  }

  const smartText = String(draft.smartText || '');
  if (!smartText.trim()) {
    clearTxDraft();
    return false;
  }
  suppressTxDraftSave = true;
  try {
    if (smartEl) {
      smartEl.value = smartText;
      if (typeof window.updatePriceMemoryHint === 'function') window.updatePriceMemoryHint(smartText);
    }
  } finally {
    suppressTxDraftSave = false;
  }
  showToast('تم استرجاع آخر مسودة غير محفوظة');
  return true;
}

function bindTxDraftListeners() {
  if (typeof document === 'undefined' || bindTxDraftListeners._done) return;
  bindTxDraftListeners._done = true;
  const fieldIds = ['smartTextInput', 'revType', 'revCat', 'revAmount', 'revDesc', 'revPerson', 'revTags', 'revNote', 'revPinQuick'];
  fieldIds.forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('input', () => saveTxDraft());
    el.addEventListener('change', () => saveTxDraft());
  });
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('pagehide', () => saveTxDraft());
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saveTxDraft();
  });
}

window.renderRevSuggestions = function () {
  const box = document.getElementById('revDescSuggestions');
  const descEl = document.getElementById('revDesc');
  if (!box || !descEl) return;
  const editId = document.getElementById('revEditId')?.value || '';
  if (editId) {
    box.classList.add('hidden');
    box.innerHTML = '';
    return;
  }
  const fund = getActiveFund();
  const q = normalizeArabic(descEl.value || '').toLowerCase().trim();
  const seen = new Map();
  for (const t of (appState.transactions || [])) {
    if (!t || t.fundId !== fund.id || !t.desc) continue;
    const normDesc = normalizeArabic(t.desc).toLowerCase().trim();
    if (!normDesc || normDesc === 'معامله' || normDesc === 'مصروف' || normDesc === 'دخل') continue;
    if (q && !normDesc.includes(q)) continue;
    if (!seen.has(normDesc)) {
      seen.set(normDesc, {
        desc: t.desc,
        amount: t.amount,
        category: t.category,
        method: t.method || 'cash',
        type: t.type,
        person: t.person || '',
        count: 1,
        starts: q ? normDesc.startsWith(q) : false
      });
    } else {
      seen.get(normDesc).count += 1;
    }
  }
  revCurrentSuggestions = Array.from(seen.values())
    .sort((a, b) => (Number(b.starts) - Number(a.starts)) || (b.count - a.count))
    .slice(0, 4);
  if (!revCurrentSuggestions.length) {
    box.classList.add('hidden');
    box.innerHTML = '';
    return;
  }
  box.classList.remove('hidden');
  box.innerHTML = revCurrentSuggestions.map((s, idx) => `
    <button type="button" class="amt-chip" onclick="applyRevSuggestion(${idx})">${escapeHtml(s.desc)} · ${Number(s.amount).toLocaleString('en-US')}</button>
  `).join('');
};

window.applyRevSuggestion = function (idx) {
  const s = revCurrentSuggestions[idx];
  if (!s) return;
  const typeEl = document.getElementById('revType');
  const descEl = document.getElementById('revDesc');
  const amtEl = document.getElementById('revAmount');
  const catEl = document.getElementById('revCat');
  const personEl = document.getElementById('revPerson');
  if (typeEl && s.type) typeEl.value = s.type;
  if (descEl) descEl.value = s.desc;
  if (amtEl && (!amtEl.value || Number(amtEl.value) === 0 || s.amount > 0)) amtEl.value = String(s.amount);
  if (catEl && s.category) catEl.value = s.category;
  if (personEl && s.person) personEl.value = s.person;
  setRevMethod(s.method || 'cash');
  window.toggleReviewPerson();
  window.updateRevAmountHint();
  const box = document.getElementById('revDescSuggestions');
  if (box) box.classList.add('hidden');
  triggerHaptic(8);
  saveTxDraft();
};

function findRecentDuplicateTx(fundId, type, amount, desc) {
  const nowMs = Date.now();
  const normDesc = normalizeArabic(String(desc || '')).toLowerCase().trim();
  const amt = Number(amount) || 0;
  return (appState.transactions || []).find((t) => {
    if (!t || t.fundId !== fundId || t.type !== type) return false;
    if (Math.abs((Number(t.amount) || 0) - amt) > 0.01) return false;
    const ageMs = nowMs - new Date(t.createdAt || 0).getTime();
    if (ageMs < 0 || ageMs > 120000) return false;
    const tDesc = normalizeArabic(String(t.desc || '')).toLowerCase().trim();
    return tDesc === normDesc || normDesc === 'معامله' || tDesc === 'معامله';
  }) || null;
}

function promptDuplicateGuard(dupTx, onConfirm) {
  pendingDuplicateAction = typeof onConfirm === 'function' ? onConfirm : null;
  const txt = document.getElementById('dupConfirmText');
  if (txt) {
    txt.textContent = `سجّلت "${dupTx.desc}" بمبلغ ${formatIQD(dupTx.amount)} قبل قليل — تحب تسجلها مرة ثانية؟`;
  }
  window.openModal('dupConfirmModal');
}

window.confirmDuplicateSave = function () {
  const fn = pendingDuplicateAction;
  pendingDuplicateAction = null;
  window.closeModal('dupConfirmModal');
  if (typeof fn === 'function') fn();
};

window.cancelDuplicateSave = function () {
  pendingDuplicateAction = null;
  window.closeModal('dupConfirmModal');
  showToast('تم إلغاء التكرار');
};

// --- INSTANT 1-STEP SAVE (SUPPORTS MULTIPLE ITEMS IN ONE SENTENCE) ---
window.instantSmartSave = function (fromVoice = false, skipDupCheck = false) {
  const inputEl = document.getElementById('smartTextInput');
  const raw = inputEl.value.trim();
  if (!raw) {
    showToast('اكتب أو قل المعاملة أولاً');
    return;
  }

  const segments = splitMultiTransactions(raw);
  const parsedItems = segments.map((seg) => parseSmartSentence(seg)).filter((p) => p.amount > 0);

  if (parsedItems.length === 0) {
    window.parseAndReview();
    showToast('أدخل المبلغ لإتمام الحفظ');
    return;
  }

  const fund = getActiveFund();
  if (!skipDupCheck && parsedItems.length === 1) {
    const p0 = parsedItems[0];
    const dup = findRecentDuplicateTx(fund.id, p0.type, p0.amount, p0.desc);
    if (dup) {
      promptDuplicateGuard(dup, () => window.instantSmartSave(fromVoice, true));
      return;
    }
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const yesterdayIso = new Date(nowMs - 86400000).toISOString();
  const createdIds = [];
  for (let i = parsedItems.length - 1; i >= 0; i--) {
    const p = parsedItems[i];
    const newId = 'tx_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5);
    createdIds.push(newId);
    appState.transactions.unshift({
      id: newId,
      fundId: fund.id,
      type: p.type,
      amount: p.amount,
      paidAmount: 0,
      desc: p.desc,
      category: p.category,
      method: p.method || 'cash',
      person: p.person || '',
      tags: [],
      note: '',
      addedBy: fund.member || 'أنا',
      createdAt: p.dayOffset === -1 ? yesterdayIso : nowIso
    });
  }
  appState.transactions.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());

  saveState();
  inputEl.value = '';
  clearTxDraft();
  window.closeReviewBox();
  window.renderAll();
  playConfirmChime('save');

  const undoCreated = () => {
    const idSet = new Set(createdIds);
    appState.transactions = appState.transactions.filter((t) => !idSet.has(t.id));
    saveState();
    window.renderAll();
    showToast('تم التراجع عن التسجيل');
  };

  if (parsedItems.length === 1) {
    const p = parsedItems[0];
    const typeAr = { income: 'دخل', expense: 'مصروف', lent: 'قرض', borrowed: 'دين' }[p.type] || 'معاملة';
    showToast(`تم تسجيل ${typeAr}: ${p.desc} (${formatIQD(p.amount)})`, undoCreated);
  } else {
    const total = parsedItems.reduce((s, p) => s + p.amount, 0);
    showToast(`تم تسجيل ${parsedItems.length} معاملات (المجموع: ${formatIQD(total)})`, undoCreated);
  }
};

function getAllCategories() {
  const custom = Array.isArray(appState.customCategories) ? appState.customCategories : [];
  return Array.from(new Set([...CATEGORIES, ...custom.filter((c) => typeof c === 'string' && c.trim())]));
}

function toLocalDatetimeInputValue(dateOrIso) {
  const d = dateOrIso ? new Date(dateOrIso) : new Date();
  const valid = Number.isNaN(d.getTime()) ? new Date() : d;
  const pad = (n) => String(n).padStart(2, '0');
  return `${valid.getFullYear()}-${pad(valid.getMonth() + 1)}-${pad(valid.getDate())}T${pad(valid.getHours())}:${pad(valid.getMinutes())}`;
}

function parseLocalDatetimeInputValue(val) {
  if (!val) return new Date().toISOString();
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

function populateCategorySelects() {
  const allCats = getAllCategories();
  const revCat = document.getElementById('revCat');
  const filterCat = document.getElementById('txCatFilter');
  if (revCat) {
    const prev = revCat.value;
    revCat.innerHTML = allCats.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
    if (prev && allCats.includes(prev)) revCat.value = prev;
  }
  if (filterCat) {
    const prevF = filterCat.value || 'all';
    filterCat.innerHTML = `<option value="all">كل الفئات</option>` + allCats.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
    if (prevF === 'all' || allCats.includes(prevF)) filterCat.value = prevF;
  }
}

window.openCategoriesModal = function () {
  renderCustomCategoriesList();
  window.openModal('categoriesModal');
};

function renderCustomCategoriesList() {
  const box = document.getElementById('customCategoriesList');
  if (!box) return;
  const custom = Array.isArray(appState.customCategories) ? appState.customCategories : [];
  const builtInHtml = CATEGORIES.map((c) => `<span class="cat-manage-chip" style="opacity:0.78;">${escapeHtml(c)}</span>`).join('');
  const customHtml = custom.map((c) => `
    <span class="cat-manage-chip" style="border-color:rgba(16,185,129,0.4);">
      <span>${escapeHtml(c)}</span>
      <button type="button" onclick="deleteCustomCategory('${escapeHtml(c).replace(/'/g, "\\'")}')" title="حذف الفئة">✕</button>
    </span>
  `).join('');
  box.innerHTML = customHtml + builtInHtml;
}

window.addCustomCategory = function () {
  const inp = document.getElementById('newCategoryInput');
  const name = (inp?.value || '').trim();
  if (!name) {
    showToast('أدخل اسم الفئة أولاً');
    return;
  }
  if (getAllCategories().includes(name)) {
    showToast('هذه الفئة موجودة مسبقاً');
    return;
  }
  if (!Array.isArray(appState.customCategories)) appState.customCategories = [];
  appState.customCategories.push(name);
  saveState();
  if (inp) inp.value = '';
  populateCategorySelects();
  const revCat = document.getElementById('revCat');
  if (revCat) revCat.value = name;
  renderCustomCategoriesList();
  renderStats();
  showToast(`تمت إضافة فئة: ${name}`);
};

window.deleteCustomCategory = function (name) {
  if (!Array.isArray(appState.customCategories)) return;
  appState.customCategories = appState.customCategories.filter((c) => c !== name);
  saveState();
  populateCategorySelects();
  renderCustomCategoriesList();
  renderStats();
  showToast(`تم حذف الفئة: ${name}`);
};

function checkCategoryBudgetAlert(fund, category, type) {
  if (type !== 'expense' || !fund || !fund.categoryBudgets) return '';
  const cap = Number(fund.categoryBudgets[category]) || 0;
  if (cap <= 0) return '';
  const sum = computeFundSummary(fund.id);
  const spent = sum.list
    .filter((t) => t.type === 'expense' && t.category === category)
    .reduce((s, t) => s + t.amount, 0);
  const pct = Math.round((spent / cap) * 100);
  if (pct >= 100) return `تنبيه: تجاوزت سقف فئة "${category}" (${formatIQD(spent)} / ${formatIQD(cap)})`;
  if (pct >= 80) return `تنبيه: وصلت ${pct}% من سقف فئة "${category}"`;
  return '';
}

window.toggleReviewExtras = function (forceShow) {
  const box = document.getElementById('revExtraFields');
  const btn = document.getElementById('revExtrasToggleBtn');
  if (!box) return;
  const show = typeof forceShow === 'boolean' ? forceShow : box.classList.contains('hidden');
  box.classList.toggle('hidden', !show);
  if (btn) btn.textContent = show ? 'تفاصيل ▴' : 'تفاصيل ▾';
};

window.toggleReviewPerson = function () {
  const type = document.getElementById('revType').value;
  document.getElementById('revPersonWrap').classList.toggle('hidden', type !== 'lent' && type !== 'borrowed');
};

window.parseAndReview = function () {
  const raw = document.getElementById('smartTextInput').value.trim();
  if (!raw) {
    showToast('اكتب أو قل المعاملة أولاً');
    return;
  }
  const parsed = parseSmartSentence(raw);
  suppressTxDraftSave = true;
  try {
    document.getElementById('revEditId').value = '';
    document.getElementById('reviewBoxTitle').textContent = 'مراجعة المعاملة';
    document.getElementById('revType').value = parsed.type;
    document.getElementById('revAmount').value = parsed.amount || '';
    document.getElementById('revDesc').value = parsed.desc;
    document.getElementById('revCat').value = parsed.category;
    document.getElementById('revPerson').value = parsed.person || '';
    document.getElementById('revTags').value = '';
    document.getElementById('revNote').value = '';
    document.getElementById('revPinQuick').checked = false;
    setRevMethod(parsed.method || 'cash');
    setRevDate(parsed.dayOffset || 0, parsed.dayOffset === -1);
    window.toggleReviewExtras(false);
    window.clearReceiptDraft();
    window.toggleReviewPerson();
    document.getElementById('reviewBox').classList.remove('hidden');
    window.updateRevAmountHint();
    window.renderRevSuggestions();
    syncFloatingMicVisibility();
  } finally {
    suppressTxDraftSave = false;
  }
  saveTxDraft();
};

let draftReceiptImg = '';

function setReceiptDraftPreview(dataUrl) {
  draftReceiptImg = dataUrl || '';
  const wrap = document.getElementById('revReceiptPreviewWrap');
  const img = document.getElementById('revReceiptPreviewImg');
  if (wrap && img) {
    if (draftReceiptImg) {
      img.src = draftReceiptImg;
      wrap.classList.remove('hidden');
    } else {
      img.src = '';
      wrap.classList.add('hidden');
    }
  }
}

let draftReceiptOcrSrc = '';
let draftReceiptRawImg = null;
let draftReceiptRotation = 0;
let autoOpenAndScanReceipt = false;
let ocrRetryCursor = 0;
let lastUsedOcrStrategyId = '';

const OCR_STRATEGIES = [
  { id: 'contrast', label: 'أسلوب التباين الذكي وكشف الوضع الليلي', lang: 'ara+eng', mode: 'contrast', multiAngle: false },
  { id: 'threshold', label: 'أسلوب عزل الظلال (أبيض وأسود)', lang: 'ara+eng', mode: 'threshold', multiAngle: false },
  { id: 'auto_rotate', label: 'أسلوب التدوير التلقائي (90° / 270° / 180°)', lang: 'ara+eng', mode: 'contrast', multiAngle: true },
  { id: 'digits_eng', label: 'أسلوب تركيز الأرقام والإنجليزية', lang: 'eng+ara', mode: 'digits_boost', multiAngle: false },
  { id: 'threshold_rotate', label: 'أسلوب التدوير + عزل الظلال العميق', lang: 'ara+eng', mode: 'threshold', multiAngle: true }
];

window.clearReceiptDraft = function () {
  draftReceiptOcrSrc = '';
  draftReceiptRawImg = null;
  draftReceiptRotation = 0;
  ocrRetryCursor = 0;
  lastUsedOcrStrategyId = '';
  setReceiptOcrLoading(false);
  const inp = document.getElementById('revReceiptInput');
  if (inp) inp.value = '';
  const st = document.getElementById('revReceiptOcrStatus');
  if (st) { st.textContent = ''; st.classList.add('hidden'); }
  const candEl = document.getElementById('revReceiptOcrCandidates');
  if (candEl) { candEl.innerHTML = ''; candEl.classList.add('hidden'); }
  setReceiptDraftPreview('');
};

window.triggerReceiptScan = function () {
  autoOpenAndScanReceipt = true;
  const inp = document.getElementById('revReceiptInput');
  if (inp) inp.click();
};

window.viewDraftReceipt = function () {
  if (!draftReceiptImg) return;
  const imgEl = document.getElementById('receiptViewImg');
  if (imgEl) imgEl.src = draftReceiptImg;
  window.openModal('receiptViewModal');
};

window.rotateReceiptDraft = function (delta = 90) {
  if (!draftReceiptRawImg) { showToast('لا توجد صورة لتدويرها'); return; }
  draftReceiptRotation = (draftReceiptRotation + delta + 360) % 360;
  const preview = renderCompressedReceiptPreview(draftReceiptRawImg, draftReceiptRotation);
  setReceiptDraftPreview(preview);
  draftReceiptOcrSrc = renderOcrVariant(draftReceiptRawImg, draftReceiptRotation, 'contrast');
  showToast(`تم تدوير الوصل (${draftReceiptRotation}°) — جاري إعادة القراءة...`);
  window.runReceiptOcr('single_contrast');
};

window.selectOcrCandidateAmount = function (amt) {
  const amtEl = document.getElementById('revAmount');
  if (amtEl) amtEl.value = amt;
  showToast(`تم اختيار المبلغ: ${formatIQD(amt)}`);
};

function renderOcrCandidateChips(candidates, chosenAmount) {
  const box = document.getElementById('revReceiptOcrCandidates');
  if (!box) return;
  const uniq = [...new Set((candidates || []).filter((n) => n >= 250))].slice(0, 5);
  if (uniq.length <= 1) {
    box.innerHTML = '';
    box.classList.add('hidden');
    return;
  }
  box.innerHTML = `<span style="font-size:0.72rem; color:var(--muted); align-self:center;">مبالغ بالوصل:</span>` +
    uniq.map((n) => `<button type="button" class="amt-chip" style="${n === chosenAmount ? 'border-color:var(--accent); font-weight:900;' : ''}" onclick="selectOcrCandidateAmount(${n})">${Number(n).toLocaleString('en-US')}</button>`).join('');
  box.classList.remove('hidden');
}

window.parseOcrReceiptText = function (rawText) {
  if (!rawText || typeof rawText !== 'string') return null;
  const toEnDigits = (s) => s.replace(/[٠-٩]/g, (d) => '0123456789'['٠١٢٣٤٥٦٧٨٩'.indexOf(d)]).replace(/٬/g, ',');
  const normalizedForBank = toEnDigits(rawText);
  if (/(?:سوبر\s*كي|super\s*qi|زين\s*كاش|zain\s*cash|كي\s*كارد|qicard|الرافدين|rafidain|تم\s*خصم|تم\s*ايداع|تم\s*إيداع|debited|credited)/i.test(normalizedForBank)) {
    const bankParsed = parseBankNotification(normalizedForBank);
    if (bankParsed) {
      return { ...bankParsed, matchedTotalKeyword: true, candidates: [bankParsed.amount] };
    }
  }

  const cleaned = normalizedForBank.replace(/\r/g, '');
  const lines = cleaned.split('\n').map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return null;

  const totalKeyRe = /(?:المجموع\s*النهائي|المجموع\s*الكلي|صافي\s*الفاتورة|المبلغ\s*المستحق|الصافي\s*للدفع|مجموع\s*الفاتورة|المجموع|الاجمالي|الإجمالي|اجمالي|المبلغ|الصافي|المدفوع|الحساب|grand\s*total|net\s*amount|amount\s*due|total|amount|net|iqd|د\.?ع|دينار)/i;
  const ignoreLineRe = /(?:هاتف|موبايل|تلفون|tel|phone|fax|رقم\s*الفاتورة|رقم\s*الوصل|invoice\s*#|receipt\s*#|order\s*#|date|التاريخ)/i;

  const extractNums = (line) => {
    if (ignoreLineRe.test(line) && !totalKeyRe.test(line)) return [];
    const sanitized = line
      .replace(/\b\d{1,4}[\/\-]\d{1,2}[\/\-]\d{1,4}\b/g, ' ')
      .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g, ' ');
    const out = [];
    const matches = sanitized.match(/\d{1,3}(?:[,\.\s]\d{3})+|\d{3,8}/g) || [];
    for (const m of matches) {
      const compact = m.replace(/[,\.\s]/g, '');
      if (/^(?:07\d{8,9}|9647\d{8,9})$/.test(compact)) continue;
      if (/^(?:19|20)\d{2}$/.test(compact)) continue;
      const val = parseInt(compact, 10);
      if (val >= 250 && val <= 100000000) out.push(val);
    }
    return out;
  };

  let bestAmount = 0;
  let matchedTotalKeyword = false;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (totalKeyRe.test(lines[i])) {
      const nums = extractNums(lines[i]);
      if (nums.length) {
        bestAmount = Math.max(...nums);
        matchedTotalKeyword = true;
        break;
      }
      if (i + 1 < lines.length) {
        const nextNums = extractNums(lines[i + 1]);
        if (nextNums.length) {
          bestAmount = Math.max(...nextNums);
          matchedTotalKeyword = true;
          break;
        }
      }
    }
  }
  const allNums = lines.flatMap(extractNums);
  if (!bestAmount && allNums.length) {
    bestAmount = Math.max(...allNums);
  }
  if (!bestAmount) return null;

  const candidates = [...new Set([bestAmount, ...allNums.sort((a, b) => b - a)])];

  let desc = '';
  for (const l of lines.slice(0, 7)) {
    if (ignoreLineRe.test(l) || totalKeyRe.test(l)) continue;
    const stripped = l.replace(/[\d\s\-:\/,\.*=_+#]+/g, '');
    if (stripped.length >= 3) {
      desc = l.replace(/^[\*=\-_#\s]+|[\*=\-_#\s]+$/g, '').slice(0, 50);
      break;
    }
  }
  if (!desc) desc = 'فاتورة مصورة';
  const category = suggestCategory(desc + ' ' + cleaned, 'expense');
  return {
    type: 'expense',
    amount: bestAmount,
    desc,
    category,
    person: '',
    tags: ['#وصل'],
    note: 'مستخرج تلقائياً من صورة الوصل (OCR)',
    matchedTotalKeyword,
    candidates
  };
};

let tesseractLoaderPromise = null;
function loadTesseractLib() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (tesseractLoaderPromise) return tesseractLoaderPromise;
  tesseractLoaderPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
    s.async = true;
    s.onload = () => (window.Tesseract ? resolve(window.Tesseract) : reject(new Error('Tesseract missing')));
    s.onerror = () => reject(new Error('فشل تحميل محرك قراءة الصور'));
    document.head.appendChild(s);
  });
  return tesseractLoaderPromise;
}

function setReceiptOcrLoading(active, title = 'جاري قراءة الفاتورة...', sub = 'يرجى الانتظار لحظات حتى يتم استخراج المبلغ', pct = 0) {
  const loader = document.getElementById('receiptOcrLoader');
  const titleEl = document.getElementById('receiptOcrLoaderTitle');
  const subEl = document.getElementById('receiptOcrLoaderSub');
  const pctEl = document.getElementById('receiptOcrLoaderPct');
  const fillEl = document.getElementById('receiptOcrLoaderFill');
  const revBox = document.getElementById('reviewBox');
  const scanBtn = document.getElementById('scanReceiptQuickBtn');

  if (revBox) revBox.classList.toggle('ocr-busy', !!active);
  if (scanBtn) scanBtn.classList.toggle('scanning', !!active);
  if (loader) loader.classList.toggle('hidden', !active);
  if (!active) return;

  const cleanPct = Math.max(5, Math.min(100, Math.round(Number(pct) || 0)));
  if (titleEl) titleEl.textContent = title;
  if (subEl) subEl.textContent = sub;
  if (pctEl) pctEl.textContent = `${cleanPct}%`;
  if (fillEl) fillEl.style.width = `${cleanPct}%`;
}

function computeOtsuThreshold(hist, total) {
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, maxVar = -1, threshold = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > maxVar) {
      maxVar = between;
      threshold = t;
    }
  }
  return threshold;
}

function renderOcrVariant(img, angle = 0, mode = 'contrast') {
  try {
    const rot = ((angle % 360) + 360) % 360;
    const swap = rot === 90 || rot === 270;
    const srcW = swap ? img.height : img.width;
    const srcH = swap ? img.width : img.height;
    const maxDim = 1450;
    let scale = 1;
    if (Math.max(srcW, srcH) > maxDim) scale = maxDim / Math.max(srcW, srcH);
    else if (Math.max(srcW, srcH) < 750) scale = Math.min(2.2, 1050 / Math.max(1, Math.max(srcW, srcH)));

    const outW = Math.max(1, Math.round(srcW * scale));
    const outH = Math.max(1, Math.round(srcH * scale));
    const c = document.createElement('canvas');
    c.width = outW;
    c.height = outH;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outW, outH);

    ctx.save();
    ctx.translate(outW / 2, outH / 2);
    ctx.rotate((rot * Math.PI) / 180);
    const drawW = Math.round(img.width * scale);
    const drawH = Math.round(img.height * scale);
    ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();

    // Pure pixel-level enhancement (100% compatible with iOS Safari + Android)
    const imgData = ctx.getImageData(0, 0, outW, outH);
    const d = imgData.data;
    const nPix = outW * outH;
    const lum = new Uint8Array(nPix);
    const hist = new Uint32Array(256);
    let sumLum = 0;

    for (let i = 0, p = 0; i < d.length; i += 4, p++) {
      const g = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
      lum[p] = g;
      hist[g]++;
      sumLum += g;
    }

    const meanLum = sumLum / Math.max(1, nPix);
    const isDarkTheme = meanLum < 115; // Auto-invert dark-mode screenshots (e.g. SuperQi / ZainCash)

    // Find 2%..98% bounds for contrast stretching
    let low = 0, high = 255, acc = 0;
    const lowCut = nPix * 0.02, highCut = nPix * 0.98;
    for (let b = 0; b < 256; b++) {
      acc += hist[b];
      if (acc >= lowCut) { low = b; break; }
    }
    acc = 0;
    for (let b = 255; b >= 0; b--) {
      acc += hist[b];
      if (acc >= (nPix - highCut)) { high = b; break; }
    }
    const span = Math.max(24, high - low);
    const otsu = mode === 'threshold' ? computeOtsuThreshold(hist, nPix) : 128;

    for (let i = 0, p = 0; i < d.length; i += 4, p++) {
      let v = lum[p];
      if (mode === 'threshold') {
        v = v > otsu ? 255 : 0;
        if (isDarkTheme) v = 255 - v;
      } else {
        v = Math.max(0, Math.min(255, ((v - low) * 255) / span));
        if (isDarkTheme) v = 255 - v;
        const factor = mode === 'digits_boost' ? 2.05 : 1.55;
        v = Math.max(0, Math.min(255, Math.round((v - 128) * factor + 128)));
      }
      d[i] = d[i + 1] = d[i + 2] = v;
      d[i + 3] = 255;
    }
    ctx.putImageData(imgData, 0, 0);
    return c.toDataURL('image/png');
  } catch {
    return '';
  }
}

function renderCompressedReceiptPreview(img, angle = 0) {
  const rot = ((angle % 360) + 360) % 360;
  const swap = rot === 90 || rot === 270;
  const srcW = swap ? img.height : img.width;
  const srcH = swap ? img.width : img.height;
  const maxW = 600;
  const scale = srcW > maxW ? maxW / srcW : 1;
  const outW = Math.max(1, Math.round(srcW * scale));
  const outH = Math.max(1, Math.round(srcH * scale));
  const c = document.createElement('canvas');
  c.width = outW;
  c.height = outH;
  const ctx = c.getContext('2d');
  ctx.translate(outW / 2, outH / 2);
  ctx.rotate((rot * Math.PI) / 180);
  const drawW = Math.round(img.width * scale);
  const drawH = Math.round(img.height * scale);
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  return c.toDataURL('image/jpeg', 0.6);
}

window.scoreOcrCandidate = function (parsed, confidence = 0, rawText = '') {
  if (!parsed || !parsed.amount) return Math.round((confidence || 0) * 0.2);
  let score = 50;
  if (parsed.matchedTotalKeyword) score += 35;
  if (parsed.desc && parsed.desc !== 'فاتورة مصورة') score += 18;
  score += Math.min(25, Math.round((confidence || 0) * 0.25));
  if (Array.isArray(parsed.candidates) && parsed.candidates.length >= 2) score += 8;
  const alphaRatio = (String(rawText || '').match(/[\u0621-\u064Aa-z0-9]/gi) || []).length / Math.max(1, String(rawText || '').length);
  if (alphaRatio > 0.35) score += 8;
  return score;
};

async function runSingleOcrPass(Tesseract, imgInput, lang, progressBase, progressSpan, title, sub) {
  const res = await Tesseract.recognize(imgInput, lang, {
    logger: (m) => {
      if (!m || !m.status) return;
      const p = typeof m.progress === 'number' ? m.progress : 0;
      if (m.status === 'loading language traineddata') {
        setReceiptOcrLoading(true, 'جاري تجهيز محرك القراءة...', sub, progressBase + Math.round(p * (progressSpan * 0.35)));
      } else if (m.status === 'recognizing text') {
        setReceiptOcrLoading(true, title, sub, progressBase + Math.round(progressSpan * 0.35 + p * (progressSpan * 0.65)));
      }
    }
  });
  const text = res?.data?.text || '';
  const conf = Number(res?.data?.confidence) || 0;
  const parsed = window.parseOcrReceiptText(text);
  const score = window.scoreOcrCandidate(parsed, conf, text);
  return { parsed, conf, text, score };
}

function applyOcrWinnerToForm(winner, strategyLabel) {
  const st = document.getElementById('revReceiptOcrStatus');
  if (!winner || !winner.parsed) {
    if (st) {
      st.textContent = `لم يُعثر على مبلغ واضح (${strategyLabel}) — جرّب "قراءة مجدداً (آلية أخرى)" أو دوّر الصورة.`;
      st.classList.remove('hidden');
    }
    renderOcrCandidateChips([], 0);
    showToast('لم يُعثر على مبلغ واضح — جرّب آلية أخرى أو تدوير الصورة');
    return;
  }

  const parsed = winner.parsed;
  const amtEl = document.getElementById('revAmount');
  const descEl = document.getElementById('revDesc');
  const typeEl = document.getElementById('revType');
  const catEl = document.getElementById('revCat');
  if (amtEl) amtEl.value = parsed.amount;
  if (descEl && (!descEl.value.trim() || descEl.value === 'معاملة' || descEl.value === 'فاتورة مصورة')) {
    descEl.value = parsed.desc;
  }
  if (typeEl) { typeEl.value = parsed.type; window.toggleReviewPerson(); }
  if (catEl && parsed.category) catEl.value = parsed.category;

  if (winner.angle !== undefined && draftReceiptRawImg && winner.angle !== draftReceiptRotation) {
    draftReceiptRotation = winner.angle;
    setReceiptDraftPreview(renderCompressedReceiptPreview(draftReceiptRawImg, draftReceiptRotation));
  }

  if (st) {
    st.textContent = `تم الاستخراج (${strategyLabel}): ${formatIQD(parsed.amount)} · ${parsed.desc}`;
    st.classList.remove('hidden');
  }
  renderOcrCandidateChips(parsed.candidates, parsed.amount);
  showToast(`تمت قراءة الوصل: ${formatIQD(parsed.amount)}`);
}

window.retryReceiptOcr = function () {
  if (!draftReceiptRawImg && !draftReceiptImg) {
    showToast('أرفق صورة الوصل أولاً');
    return;
  }
  let idx = ocrRetryCursor % OCR_STRATEGIES.length;
  if (OCR_STRATEGIES[idx].id === lastUsedOcrStrategyId) {
    idx = (idx + 1) % OCR_STRATEGIES.length;
  }
  ocrRetryCursor = (idx + 1) % OCR_STRATEGIES.length;
  const chosen = OCR_STRATEGIES[idx];
  window.runReceiptOcr(chosen.id);
};

window.runReceiptOcr = async function (requestedMode = 'auto') {
  const hasRaw = Boolean(draftReceiptRawImg);
  const fallbackSrc = draftReceiptOcrSrc || draftReceiptImg;
  if (!hasRaw && !fallbackSrc) { showToast('أرفق صورة الوصل أولاً'); return; }

  const btn = document.getElementById('revReceiptOcrBtn');
  const st = document.getElementById('revReceiptOcrStatus');
  if (btn) btn.disabled = true;
  if (st) { st.textContent = 'جاري تحليل الفاتورة بأكثر من آلية...'; st.classList.remove('hidden'); }
  setReceiptOcrLoading(true, 'جاري تشغيل القارئ الذكي...', 'يتم تجهيز الفحص متعدد الآليات', 10);

  try {
    const Tesseract = await loadTesseractLib();
    let winner = null;
    let usedLabel = '';

    if (requestedMode === 'auto') {
      // Multi-strategy automatic smart pipeline
      const isLandscape = hasRaw && draftReceiptRawImg.width > draftReceiptRawImg.height * 1.15;
      const initialAngles = isLandscape ? [90, 270, 0] : [draftReceiptRotation];

      // Pass 1: Contrast enhanced (+ upright check if landscape)
      for (let i = 0; i < initialAngles.length; i++) {
        const ang = initialAngles[i];
        const imgData = hasRaw ? renderOcrVariant(draftReceiptRawImg, ang, 'contrast') : fallbackSrc;
        const res = await runSingleOcrPass(Tesseract, imgData, 'ara+eng', 12 + i * 12, 22, 'آلية 1: تحسين التباين الذكي...', 'فحص وضوح الأرقام والنص');
        res.angle = ang;
        if (!winner || res.score > winner.score) {
          winner = res;
          usedLabel = 'التباين الذكي';
          lastUsedOcrStrategyId = 'contrast';
        }
        if (res.parsed?.matchedTotalKeyword && res.score >= 95) break;
      }

      // Pass 2: Escalate to Otsu Threshold if confidence/score not strong yet
      if (hasRaw && (!winner?.parsed || winner.score < 85)) {
        const ang = winner?.angle ?? draftReceiptRotation;
        const imgThresh = renderOcrVariant(draftReceiptRawImg, ang, 'threshold');
        const resT = await runSingleOcrPass(Tesseract, imgThresh, 'ara+eng', 42, 22, 'آلية 2: عزل الظلال (أبيض وأسود)...', 'معالجة الإضاءة والورق الحراري');
        resT.angle = ang;
        if (!winner || resT.score > winner.score) {
          winner = resT;
          usedLabel = 'عزل الظلال Otsu';
          lastUsedOcrStrategyId = 'threshold';
        }
      }

      // Pass 3: Escalate to Auto-Rotation 90/270/180 if still weak or missing
      if (hasRaw && (!winner?.parsed || winner.score < 72)) {
        const altAngles = [90, 270, 180].filter((a) => !initialAngles.includes(a));
        for (let i = 0; i < altAngles.length; i++) {
          const ang = altAngles[i];
          const imgRot = renderOcrVariant(draftReceiptRawImg, ang, 'contrast');
          const resR = await runSingleOcrPass(Tesseract, imgRot, 'ara+eng', 65 + i * 8, 10, `آلية 3: فحص التدوير (${ang}°)...`, 'تصحيح اتجاه الفاتورة تلقائياً');
          resR.angle = ang;
          if (!winner || resR.score > winner.score) {
            winner = resR;
            usedLabel = `تدوير تلقائي ${ang}°`;
            lastUsedOcrStrategyId = 'auto_rotate';
          }
          if (resR.parsed?.matchedTotalKeyword && resR.score >= 88) break;
        }
      }

      // Pass 4: Escalate to Digits/English boost if still missing amount
      if (hasRaw && !winner?.parsed) {
        const imgDig = renderOcrVariant(draftReceiptRawImg, draftReceiptRotation, 'digits_boost');
        const resD = await runSingleOcrPass(Tesseract, imgDig, 'eng+ara', 86, 12, 'آلية 4: تركيز الأرقام...', 'محاولة أخيرة لاستخراج المجموع');
        resD.angle = draftReceiptRotation;
        if (!winner || resD.score > winner.score) {
          winner = resD;
          usedLabel = 'تركيز الأرقام';
          lastUsedOcrStrategyId = 'digits_eng';
        }
      }
      ocrRetryCursor = (OCR_STRATEGIES.findIndex((s) => s.id === lastUsedOcrStrategyId) + 1) % OCR_STRATEGIES.length;
    } else {
      // Explicit retry strategy requested by user!
      const strat = OCR_STRATEGIES.find((s) => s.id === requestedMode) || OCR_STRATEGIES[0];
      lastUsedOcrStrategyId = strat.id;
      usedLabel = strat.label;
      if (hasRaw && strat.multiAngle) {
        const angles = [(draftReceiptRotation + 90) % 360, (draftReceiptRotation + 270) % 360, (draftReceiptRotation + 180) % 360, draftReceiptRotation];
        for (let i = 0; i < angles.length; i++) {
          const ang = angles[i];
          const imgData = renderOcrVariant(draftReceiptRawImg, ang, strat.mode);
          const res = await runSingleOcrPass(Tesseract, imgData, strat.lang, 15 + i * 20, 20, `${strat.label} (${ang}°)...`, 'جاري تجربة زاوية ومعالجة جديدة');
          res.angle = ang;
          if (!winner || res.score > winner.score) winner = res;
          if (res.parsed?.matchedTotalKeyword && res.score >= 92) break;
        }
      } else {
        const imgData = hasRaw ? renderOcrVariant(draftReceiptRawImg, draftReceiptRotation, strat.mode) : fallbackSrc;
        winner = await runSingleOcrPass(Tesseract, imgData, strat.lang, 20, 75, `${strat.label}...`, 'تطبيق آلية معالجة مختلفة على الصورة');
        winner.angle = draftReceiptRotation;
      }
    }

    applyOcrWinnerToForm(winner, usedLabel || 'القراءة الذكية');
  } catch (err) {
    if (st) st.textContent = 'تعذرت قراءة الصورة (تحقق من الإنترنت).';
    showToast('تعذرت قراءة الصورة حالياً');
  } finally {
    setReceiptOcrLoading(false);
    if (btn) btn.disabled = false;
  }
};

window.handleReceiptSelect = function (e) {
  const file = e?.target?.files?.[0];
  if (!file) { autoOpenAndScanReceipt = false; return; }
  const wasQuickScan = autoOpenAndScanReceipt;
  autoOpenAndScanReceipt = false;

  const revBox = document.getElementById('reviewBox');
  if (wasQuickScan && revBox && revBox.classList.contains('hidden')) {
    window.openManualEntry();
    document.getElementById('reviewBoxTitle').textContent = 'قراءة وصل / فاتورة';
    revBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  setReceiptOcrLoading(true, 'جاري تحميل صورة الوصل...', 'يتم تجهيز التحليل متعدد الآليات', 8);

  const reader = new FileReader();
  reader.onerror = () => {
    setReceiptOcrLoading(false);
    showToast('تعذرت قراءة ملف الصورة');
  };
  reader.onload = () => {
    const img = new Image();
    img.onerror = () => {
      setReceiptOcrLoading(false);
      showToast('تنسيق الصورة غير مدعوم');
    };
    img.onload = () => {
      draftReceiptRawImg = img;
      draftReceiptRotation = 0;
      ocrRetryCursor = 0;
      lastUsedOcrStrategyId = '';
      draftReceiptOcrSrc = renderOcrVariant(img, 0, 'contrast');
      const compressed = renderCompressedReceiptPreview(img, 0);
      setReceiptDraftPreview(compressed);

      const curAmt = parseFloat(document.getElementById('revAmount')?.value || '0') || 0;
      if (wasQuickScan || curAmt <= 0) {
        window.runReceiptOcr('auto');
      } else {
        setReceiptOcrLoading(false);
        showToast('تم إرفاق صورة الوصل — اضغط "قراءة مجدداً (آلية أخرى)" لاستخراج التفاصيل');
      }
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
};

window.viewTxReceipt = function (id) {
  const tx = appState.transactions.find((t) => t.id === id);
  if (!tx || !tx.receiptImg) return;
  const imgEl = document.getElementById('receiptViewImg');
  if (imgEl) imgEl.src = tx.receiptImg;
  window.openModal('receiptViewModal');
};

window.pasteBankNotification = async function () {
  let text = '';
  try {
    if (navigator?.clipboard?.readText) {
      text = await navigator.clipboard.readText();
    }
  } catch {}
  if (!text) {
    showToast('الصق نص إشعار سوبر كي أو البنك في مربع الإدخال واضغط تسجيل');
    const inp = document.getElementById('smartTextInput');
    if (inp) inp.focus();
    return;
  }
  const parsed = parseBankNotification(text);
  if (!parsed) {
    const inp = document.getElementById('smartTextInput');
    if (inp) inp.value = text;
    window.parseAndReview();
    return;
  }
  const inp = document.getElementById('smartTextInput');
  if (inp) inp.value = text;
  window.instantSmartSave(false);
};

window.openManualEntry = function () {
  suppressTxDraftSave = true;
  try {
    document.getElementById('revEditId').value = '';
    document.getElementById('reviewBoxTitle').textContent = 'إضافة معاملة';
    document.getElementById('revType').value = 'expense';
    document.getElementById('revAmount').value = '';
    document.getElementById('revDesc').value = '';
    document.getElementById('revCat').value = CATEGORIES[0];
    document.getElementById('revPerson').value = '';
    document.getElementById('revTags').value = '';
    document.getElementById('revNote').value = '';
    document.getElementById('revPinQuick').checked = false;
    setRevMethod('cash');
    setRevDate(0, false);
    window.toggleReviewExtras(false);
    window.clearReceiptDraft();
    window.toggleReviewPerson();
    document.getElementById('reviewBox').classList.remove('hidden');
    window.updateRevAmountHint();
    window.renderRevSuggestions();
    syncFloatingMicVisibility();
  } finally {
    suppressTxDraftSave = false;
  }
};

window.editTx = function (id) {
  const tx = appState.transactions.find((t) => t.id === id);
  if (!tx) return;
  suppressTxDraftSave = true;
  try {
    document.getElementById('revEditId').value = tx.id;
    document.getElementById('reviewBoxTitle').textContent = 'تعديل المعاملة';
    document.getElementById('revType').value = tx.type;
    document.getElementById('revAmount').value = tx.amount;
    document.getElementById('revDesc').value = tx.desc;
    const revCat = document.getElementById('revCat');
    if (revCat) {
      if (tx.category && !Array.from(revCat.options).some((o) => o.value === tx.category)) {
        const opt = document.createElement('option');
        opt.value = tx.category;
        opt.textContent = tx.category;
        revCat.appendChild(opt);
      }
      revCat.value = tx.category;
    }
    document.getElementById('revPerson').value = tx.person || '';
    document.getElementById('revTags').value = (tx.tags || []).join(' ');
    document.getElementById('revNote').value = tx.note || '';
    document.getElementById('revPinQuick').checked = false;
    setRevMethod(tx.method || 'cash');
    const txD = new Date(tx.createdAt || Date.now());
    window.setRevCustomDate(formatLocalYmd(txD), false);
    window.toggleReviewExtras(Boolean((tx.tags && tx.tags.length) || tx.note));
    setReceiptDraftPreview(tx.receiptImg || '');
    window.toggleReviewPerson();
    document.getElementById('reviewBox').classList.remove('hidden');
    window.updateRevAmountHint();
    window.renderRevSuggestions();
    syncFloatingMicVisibility();
  } finally {
    suppressTxDraftSave = false;
  }
};

window.closeReviewBox = function () {
  const revEditEl = document.getElementById('revEditId');
  const wasEditing = Boolean(revEditEl?.value);
  if (revEditEl) revEditEl.value = '';
  suppressTxDraftSave = true;
  try {
    window.clearReceiptDraft();
    window.toggleReviewExtras(false);
    const sug = document.getElementById('revDescSuggestions');
    if (sug) {
      sug.classList.add('hidden');
      sug.innerHTML = '';
    }
    document.getElementById('reviewBox').classList.add('hidden');
    syncFloatingMicVisibility();
    if (!wasEditing) clearTxDraft();
  } finally {
    suppressTxDraftSave = false;
  }
};

window.saveReviewedEntry = function (skipDupCheck = false) {
  const fund = getActiveFund();
  const editId = document.getElementById('revEditId').value;
  const type = document.getElementById('revType').value;
  const amount = evaluateAmountInput(document.getElementById('revAmount').value);
  const desc = document.getElementById('revDesc').value.trim() || 'معاملة';
  const category = document.getElementById('revCat').value;
  const method = revMethod || 'cash';
  const person = document.getElementById('revPerson').value.trim();
  const tagsRaw = document.getElementById('revTags').value.trim();
  const tags = tagsRaw ? tagsRaw.split(/\s+/).map((t) => (t.startsWith('#') ? t : `#${t}`)) : [];
  const note = document.getElementById('revNote').value.trim();
  const pinQuick = document.getElementById('revPinQuick').checked;
  const receiptImg = draftReceiptImg || '';
  const targetCreatedAt = revCustomDateStr
    ? parseLocalDateStrToIso(revCustomDateStr)
    : (revDayOffset === -1 ? new Date(Date.now() - 86400000).toISOString() : new Date().toISOString());

  if (!amount || amount <= 0) {
    showToast('أدخل مبلغاً صحيحاً');
    return;
  }

  if (!editId && !skipDupCheck) {
    const dup = findRecentDuplicateTx(fund.id, type, amount, desc);
    if (dup) {
      promptDuplicateGuard(dup, () => window.saveReviewedEntry(true));
      return;
    }
  }

  let undoFn = null;
  if (editId) {
    const existing = appState.transactions.find((t) => t.id === editId);
    if (existing) {
      const prevSnap = { ...existing, tags: [...(existing.tags || [])] };
      const oldKey = normalizeArabic(existing.desc || '').toLowerCase().trim();
      const newDescClean = normalizeArabic(desc).toLowerCase().trim();
      if (oldKey && newDescClean && oldKey !== newDescClean && oldKey.split(/\s+/).length <= 3 && newDescClean.split(/\s+/).length <= 3) {
        if (!appState.voiceDict) appState.voiceDict = {};
        appState.voiceDict[oldKey] = desc;
      }
      const patch = { type, amount, desc, category, method, person, tags, note, receiptImg };
      if (revDateChanged) patch.createdAt = targetCreatedAt;
      Object.assign(existing, patch);
      undoFn = () => {
        const cur = appState.transactions.find((t) => t.id === editId);
        if (cur) Object.assign(cur, prevSnap);
        saveState();
        renderAll();
        showToast('تم التراجع عن التعديل');
      };
    }
  } else {
    const newId = 'tx_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5);
    appState.transactions.unshift({
      id: newId,
      fundId: fund.id,
      type,
      amount,
      paidAmount: 0,
      desc,
      category,
      method,
      person,
      tags,
      note,
      receiptImg,
      addedBy: fund.member || 'أنا',
      createdAt: targetCreatedAt
    });
    undoFn = () => {
      appState.transactions = appState.transactions.filter((t) => t.id !== newId);
      saveState();
      renderAll();
      showToast('تم التراجع عن الحفظ');
    };
  }

  appState.transactions.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());

  // Learn user's preferred category for this description (#6)
  if (type === 'expense' && desc && category) {
    const descKey = normalizeArabic(desc).toLowerCase().trim();
    if (descKey && descKey !== 'معامله') {
      if (!appState.catMemory) appState.catMemory = {};
      appState.catMemory[descKey] = category;
    }
  }

  if (pinQuick) {
    if (!appState.quickPins.some((q) => q.desc === desc && q.amount === amount)) {
      appState.quickPins.push({ id: 'qp_' + Date.now(), type, amount, desc, category, method });
    }
  }

  saveState();
  document.getElementById('smartTextInput').value = '';
  clearTxDraft();
  window.closeReviewBox();
  renderAll();
  playConfirmChime('save');
  triggerHaptic(12);
  const catAlert = checkCategoryBudgetAlert(fund, category, type);
  showToast(catAlert || (editId ? 'تم تحديث المعاملة' : 'تم حفظ المعاملة'), undoFn);
};

window.deleteTx = function (id) {
  const idx = appState.transactions.findIndex((t) => t.id === id);
  if (idx === -1) return;
  const removed = appState.transactions[idx];
  appState.transactions.splice(idx, 1);
  saveState();
  renderAll();
  playConfirmChime('undo');
  triggerHaptic(16);
  showToast('تم الحذف', () => {
    appState.transactions.splice(Math.min(idx, appState.transactions.length), 0, removed);
    saveState();
    renderAll();
    showToast('تم استرجاع المعاملة');
  });
};

window.repeatTx = function (id) {
  const src = appState.transactions.find((t) => t.id === id);
  if (!src) return;
  const repId = 'tx_rep_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5);
  appState.transactions.unshift({
    ...src,
    id: repId,
    paidAmount: 0,
    createdAt: new Date().toISOString()
  });
  saveState();
  renderAll();
  playConfirmChime('save');
  triggerHaptic(12);
  showToast(`تم تكرار "${src.desc}" (${formatIQD(src.amount)})`, () => {
    appState.transactions = appState.transactions.filter((t) => t.id !== repId);
    saveState();
    renderAll();
    showToast('تم التراجع عن التكرار');
  });
};

// --- QUICK RECURRING PINS ---
window.triggerQuickPin = function (id, skipDupCheck = false) {
  const qp = appState.quickPins.find((q) => q.id === id);
  if (!qp) return;
  const fund = getActiveFund();
  if (!skipDupCheck) {
    const dup = findRecentDuplicateTx(fund.id, qp.type, qp.amount, qp.desc);
    if (dup) {
      promptDuplicateGuard(dup, () => window.triggerQuickPin(id, true));
      return;
    }
  }
  const newId = 'tx_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5);
  appState.transactions.unshift({
    id: newId,
    fundId: fund.id,
    type: qp.type,
    amount: qp.amount,
    paidAmount: 0,
    desc: qp.desc,
    category: qp.category,
    method: qp.method || 'cash',
    person: '',
    tags: ['#متكرر'],
    note: '',
    addedBy: fund.member || 'أنا',
    createdAt: new Date().toISOString()
  });
  saveState();
  renderAll();
  playConfirmChime('save');
  showToast(`تم تسجيل "${qp.desc}" (${formatIQD(qp.amount)})`, () => {
    appState.transactions = appState.transactions.filter((t) => t.id !== newId);
    saveState();
    renderAll();
    showToast('تم التراجع عن التسجيل');
  });
};

window.removeQuickPin = function (id, evt) {
  if (evt) evt.stopPropagation();
  appState.quickPins = appState.quickPins.filter((q) => q.id !== id);
  saveState();
  renderQuickPins();
};

window.getTimeAwareShortcuts = function (hourOverride) {
  const h = typeof hourOverride === 'number' ? hourOverride : new Date().getHours();
  if (h >= 5 && h < 12) {
    return {
      period: 'صباح الخير',
      items: [
        { desc: 'ريوك', category: 'طعام ومشروبات', amount: 3000 },
        { desc: 'قهوة / شاي', category: 'طعام ومشروبات', amount: 2000 },
        { desc: 'خط / نقل', category: 'نقل ومواصلات', amount: 5000 }
      ]
    };
  }
  if (h >= 12 && h < 17) {
    return {
      period: 'وقت الغداء',
      items: [
        { desc: 'غداء', category: 'طعام ومشروبات', amount: 8000 },
        { desc: 'كافيه / عصير', category: 'طعام ومشروبات', amount: 4000 },
        { desc: 'تكسي', category: 'نقل ومواصلات', amount: 5000 }
      ]
    };
  }
  return {
    period: 'مساء الخير',
    items: [
      { desc: 'عشاء', category: 'طعام ومشروبات', amount: 8000 },
      { desc: 'مسواك', category: 'طعام ومشروبات', amount: 15000 },
      { desc: 'بانزين', category: 'نقل ومواصلات', amount: 20000 }
    ]
  };
};

window.triggerTimeShortcut = function (desc, amount, category) {
  window.openManualEntry();
  document.getElementById('revDesc').value = desc;
  document.getElementById('revAmount').value = amount || '';
  if (category) document.getElementById('revCat').value = category;
  document.getElementById('reviewBoxTitle').textContent = `اختصار سريع: ${desc}`;
  window.updateRevAmountHint();
  document.getElementById('revAmount').focus();
};

function attachQuickShortcutHold(container) {
  if (!container || typeof container.querySelectorAll !== 'function') return;
  container.querySelectorAll('.time-shortcut-chip').forEach((btn) => {
    let holdTimer = null;
    let didHoldSave = false;
    btn.addEventListener('pointerdown', () => {
      didHoldSave = false;
      holdTimer = setTimeout(() => {
        didHoldSave = true;
        const desc = btn.dataset.desc || '';
        const amt = Number(btn.dataset.amt) || 0;
        const cat = btn.dataset.cat || '';
        if (desc && amt > 0) {
          window.triggerAutoQuick(desc, amt, cat);
        }
      }, 420);
    });
    const cancelHold = () => {
      if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
    };
    btn.addEventListener('pointerup', cancelHold);
    btn.addEventListener('pointercancel', cancelHold);
    btn.addEventListener('click', (e) => {
      if (didHoldSave) {
        e.preventDefault();
        e.stopPropagation();
        didHoldSave = false;
      }
    });
  });
}

function renderQuickPins() {
  const row = document.getElementById('quickPinsRow');
  if (!row) return;
  const fund = getActiveFund();
  const pinnedHtml = appState.quickPins.map((q) => `
    <button class="quick-pin-btn" onclick="triggerQuickPin('${escapeHtml(q.id)}')" title="تسجيل بضغطة واحدة">
      <span>${escapeHtml(q.desc)} (${formatIQD(q.amount)})</span>
      <span class="unpin-x" onclick="removeQuickPin('${escapeHtml(q.id)}', event)" title="إزالة">×</span>
    </button>
  `).join('');

  // Auto-detect top 3 most-frequent expenses in this fund (excluding already pinned)
  const pinnedNames = new Set(appState.quickPins.map((q) => normalizeArabic(q.desc).toLowerCase()));
  const freq = {};
  const lastPriceByKey = {};
  for (const t of appState.transactions) {
    if (t.fundId !== fund.id || t.type !== 'expense' || !t.desc) continue;
    const key = normalizeArabic(t.desc).toLowerCase().trim();
    if (!key) continue;
    if (!lastPriceByKey[key]) lastPriceByKey[key] = t.amount;
    if (pinnedNames.has(key)) continue;
    if (!freq[key]) freq[key] = { count: 0, desc: t.desc, amount: t.amount, category: t.category };
    freq[key].count += 1;
  }
  const autoTop = Object.values(freq)
    .filter((x) => x.count >= 2)
    .sort((a, b) => b.count - a.count)
    .slice(0, 2);

  const autoNames = new Set(autoTop.map((a) => normalizeArabic(a.desc).toLowerCase()));
  const autoHtml = autoTop.map((a) => `
    <button class="quick-pin-btn" style="border-style:dashed;" onclick="triggerAutoQuick('${escapeHtml(a.desc)}', ${Number(a.amount)}, '${escapeHtml(a.category)}')" title="اختصار ذكي متكرر">
      <span>+ ${escapeHtml(a.desc)} (${formatIQD(a.amount)})</span>
    </button>
  `).join('');

  // Time-aware smart shortcuts (#5) - cap total suggested chips to 3
  const timeSlot = window.getTimeAwareShortcuts();
  const remainingSlots = Math.max(0, 3 - autoTop.length);
  const timeItems = timeSlot.items.filter((it) => {
    const k = normalizeArabic(it.desc).toLowerCase();
    return !pinnedNames.has(k) && !autoNames.has(k);
  }).slice(0, remainingSlots);
  const timeHtml = timeItems.map((it) => {
    const k = normalizeArabic(it.desc).toLowerCase();
    const suggestedAmt = lastPriceByKey[k] || it.amount;
    return `
      <button class="quick-pin-btn time-shortcut-chip" data-desc="${escapeHtml(it.desc)}" data-amt="${Number(suggestedAmt)}" data-cat="${escapeHtml(it.category)}" style="border-color:rgba(16,185,129,0.28); background:rgba(16,185,129,0.06);" onclick="triggerTimeShortcut(this.dataset.desc, Number(this.dataset.amt), this.dataset.cat)" title="ضغطة للتعديل أو مطولاً للحفظ السريع (${escapeHtml(timeSlot.period)})">
        <span>${escapeHtml(it.desc)}</span>
      </button>
    `;
  }).join('');

  row.innerHTML = pinnedHtml + autoHtml + timeHtml;
  attachQuickShortcutHold(row);
}

// --- QUICK FINANCIAL NOTES & REMINDERS (#6) ---
function renderQuickNotes() {
  const strip = document.getElementById('quickNotesStrip');
  if (!strip) return;
  const fund = getActiveFund();
  const activeNotes = (appState.notes || []).filter((n) => n.fundId === fund.id && !n.done);
  if (!activeNotes.length) {
    strip.innerHTML = '';
    strip.style.marginTop = '0';
    return;
  }
  strip.style.marginTop = '8px';
  const itemsHtml = activeNotes.slice(0, 3).map((n) => `
    <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; padding:6px 10px; border-radius:10px; background:var(--surface-elevated); border:1px solid var(--border); font-size:0.8rem;">
      <div style="display:flex; align-items:center; gap:7px; min-width:0; flex:1;">
        <input type="checkbox" onchange="toggleFinancialNote('${escapeHtml(n.id)}')" title="تم الإنجاز" style="cursor:pointer;" />
        <span style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(n.text)}${n.amount > 0 ? ` <strong style="color:var(--accent);">(${formatIQD(n.amount)})</strong>` : ''}</span>
      </div>
      <div style="display:flex; gap:4px; flex-shrink:0;">
        <button type="button" class="icon-btn" style="padding:2px 7px; font-size:0.72rem; color:var(--accent);" onclick="convertNoteToTx('${escapeHtml(n.id)}')" title="تسجيل كمعاملة">تسجيل</button>
        <button type="button" class="icon-btn" style="padding:2px 6px; font-size:0.72rem; color:var(--danger);" onclick="deleteFinancialNote('${escapeHtml(n.id)}')" title="حذف">✕</button>
      </div>
    </div>
  `).join('');
  strip.innerHTML = `
    <div style="display:flex; flex-direction:column; gap:6px;">
      <div style="display:flex; justify-content:space-between; align-items:center; font-size:0.76rem; color:var(--muted);">
        <span>ملاحظات وتذكيرات (${activeNotes.length})</span>
        <button type="button" class="icon-btn" style="padding:2px 8px; font-size:0.72rem;" onclick="openNotesModal()">+ إضافة / الكل</button>
      </div>
      ${itemsHtml}
    </div>
  `;
}

window.openNotesModal = function () {
  renderNotesModalList();
  window.openModal('notesModal');
};

function renderNotesModalList() {
  const box = document.getElementById('notesModalList');
  if (!box) return;
  const fund = getActiveFund();
  const list = (appState.notes || []).filter((n) => n.fundId === fund.id);
  if (!list.length) {
    box.innerHTML = '<div style="font-size:0.82rem; color:var(--muted);">لا توجد ملاحظات أو تذكيرات مالية بعد.</div>';
    return;
  }
  box.innerHTML = list.map((n) => `
    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:8px 10px; border:1px solid var(--border); border-radius:10px; margin-bottom:6px; font-size:0.84rem; opacity:${n.done ? '0.55' : '1'};">
      <div style="display:flex; align-items:center; gap:8px; min-width:0; flex:1;">
        <input type="checkbox" ${n.done ? 'checked' : ''} onchange="toggleFinancialNote('${escapeHtml(n.id)}')" />
        <span style="text-decoration:${n.done ? 'line-through' : 'none'};">${escapeHtml(n.text)}${n.amount > 0 ? ` · <strong>${formatIQD(n.amount)}</strong>` : ''}</span>
      </div>
      <div style="display:flex; gap:5px;">
        ${!n.done ? `<button type="button" class="icon-btn" style="padding:3px 8px; font-size:0.74rem; color:var(--accent);" onclick="convertNoteToTx('${escapeHtml(n.id)}'); closeModal('notesModal');">تسجيل</button>` : ''}
        <button type="button" class="icon-btn" style="padding:3px 8px; font-size:0.74rem; color:var(--danger);" onclick="deleteFinancialNote('${escapeHtml(n.id)}')">✕</button>
      </div>
    </div>
  `).join('');
}

window.createFinancialNote = function () {
  const textEl = document.getElementById('noteTextInput');
  const amtEl = document.getElementById('noteAmountInput');
  const text = (textEl?.value || '').trim();
  const amount = Math.max(0, parseFloat(amtEl?.value) || 0);
  if (!text) { showToast('اكتب نص الملاحظة أولاً'); return; }
  if (!appState.notes) appState.notes = [];
  appState.notes.unshift({
    id: 'note_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5),
    fundId: getActiveFund().id,
    text,
    amount,
    done: false,
    createdAt: new Date().toISOString()
  });
  saveState();
  if (textEl) textEl.value = '';
  if (amtEl) amtEl.value = '';
  renderNotesModalList();
  renderQuickNotes();
  showToast('تم حفظ الملاحظة');
};

window.toggleFinancialNote = function (id) {
  const n = (appState.notes || []).find((x) => x.id === id);
  if (!n) return;
  n.done = !n.done;
  saveState();
  renderNotesModalList();
  renderQuickNotes();
};

window.deleteFinancialNote = function (id) {
  appState.notes = (appState.notes || []).filter((x) => x.id !== id);
  saveState();
  renderNotesModalList();
  renderQuickNotes();
};

window.convertNoteToTx = function (id) {
  const n = (appState.notes || []).find((x) => x.id === id);
  if (!n) return;
  window.openManualEntry();
  document.getElementById('revDesc').value = n.text;
  if (n.amount > 0) document.getElementById('revAmount').value = n.amount;
  document.getElementById('revCat').value = suggestCategory(n.text, 'expense');
  document.getElementById('reviewBoxTitle').textContent = 'تحويل الملاحظة لمعاملة';
  n.done = true;
  saveState();
  renderQuickNotes();
  document.getElementById('reviewBox').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
};

window.triggerAutoQuick = function (desc, amount, category, skipDupCheck = false) {
  const fund = getActiveFund();
  if (!skipDupCheck) {
    const dup = findRecentDuplicateTx(fund.id, 'expense', amount, desc);
    if (dup) {
      promptDuplicateGuard(dup, () => window.triggerAutoQuick(desc, amount, category, true));
      return;
    }
  }
  const newId = 'tx_auto_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5);
  appState.transactions.unshift({
    id: newId,
    fundId: fund.id,
    type: 'expense',
    amount: Number(amount) || 0,
    paidAmount: 0,
    desc,
    category: category || suggestCategory(desc, 'expense'),
    method: 'cash',
    person: '',
    tags: [],
    note: '',
    addedBy: fund.member || 'أنا',
    createdAt: new Date().toISOString()
  });
  saveState();
  renderAll();
  playConfirmChime('save');
  triggerHaptic(12);
  showToast(`تم تسجيل "${desc}" (${formatIQD(amount)})`, () => {
    appState.transactions = appState.transactions.filter((t) => t.id !== newId);
    saveState();
    renderAll();
    showToast('تم التراجع عن التسجيل');
  });
};

window.updatePriceMemoryHint = function (rawText) {
  const box = document.getElementById('priceMemoryHint');
  if (!box) return;
  const q = normalizeArabic(String(rawText || '')).toLowerCase().trim();
  if (q.length < 2) {
    box.classList.add('hidden');
    return;
  }
  const cleanQ = q.replace(/\d+/g, '').replace(/\s+/g, ' ').trim();
  if (cleanQ.length < 2) {
    box.classList.add('hidden');
    return;
  }
  const fund = getActiveFund();
  const prev = appState.transactions.find(
    (t) => t.fundId === fund.id && t.type === 'expense' && normalizeArabic(t.desc).toLowerCase().includes(cleanQ)
  );
  if (prev) {
    box.textContent = `ذاكرة الأسعار: آخر مرة سجلت "${prev.desc}" بـ ${formatIQD(prev.amount)}`;
    box.classList.remove('hidden');
  } else {
    box.classList.add('hidden');
  }
};

// --- BUDGET, TRANSFERS & WHATSAPP SUMMARY ---
window.openBudgetModal = function () {
  const fund = getActiveFund();
  document.getElementById('budgetInput').value = fund.budget || '';
  window.openModal('budgetModal');
};

window.saveBudget = function () {
  const fund = getActiveFund();
  fund.budget = Math.max(0, parseFloat(document.getElementById('budgetInput').value) || 0);
  saveState();
  window.closeModal('budgetModal');
  renderAll();
  showToast('تم حفظ سقف الميزانية');
};

window.openTransferModal = function () {
  if (appState.funds.length < 2) {
    showToast('أضف صندوقاً ثانياً أولاً للتحويل بين الصناديق');
    return;
  }
  const opts = appState.funds.map((f) => `<option value="${escapeHtml(f.id)}">${escapeHtml(f.name)}</option>`).join('');
  document.getElementById('trFromFund').innerHTML = opts;
  document.getElementById('trToFund').innerHTML = opts;
  document.getElementById('trFromFund').value = appState.activeFundId;
  const other = appState.funds.find((f) => f.id !== appState.activeFundId);
  if (other) document.getElementById('trToFund').value = other.id;
  document.getElementById('trAmount').value = '';
  window.openModal('transferModal');
};

window.confirmTransfer = function () {
  const fromId = document.getElementById('trFromFund').value;
  const toId = document.getElementById('trToFund').value;
  const amount = parseFloat(document.getElementById('trAmount').value);
  if (fromId === toId) { showToast('اختر صندوقين مختلفين'); return; }
  if (!amount || amount <= 0) { showToast('أدخل مبلغاً صحيحاً'); return; }
  const fromFund = appState.funds.find((f) => f.id === fromId);
  const toFund = appState.funds.find((f) => f.id === toId);
  const nowIso = new Date().toISOString();
  appState.transactions.unshift(
    {
      id: 'tx_' + Date.now() + '_1', fundId: fromId, type: 'expense', amount, paidAmount: 0,
      desc: `تحويل إلى ${toFund?.name || 'صندوق'}`, category: 'ديون وتسويات', person: '', tags: ['#تحويل'],
      note: '', addedBy: fromFund?.member || 'أنا', createdAt: nowIso
    },
    {
      id: 'tx_' + Date.now() + '_2', fundId: toId, type: 'income', amount, paidAmount: 0,
      desc: `تحويل من ${fromFund?.name || 'صندوق'}`, category: 'ديون وتسويات', person: '', tags: ['#تحويل'],
      note: '', addedBy: toFund?.member || 'أنا', createdAt: nowIso
    }
  );
  saveState();
  window.closeModal('transferModal');
  renderAll();
  showToast('تم التحويل بين الصناديق');
};

window.copyWhatsAppSummary = async function () {
  const fund = getActiveFund();
  const sum = computeFundSummary(fund.id);
  const weekAgo = Date.now() - 7 * 24 * 3600 * 1000;
  const weekExp = sum.list.filter((t) => t.type === 'expense' && new Date(t.createdAt).getTime() >= weekAgo).reduce((s, t) => s + t.amount, 0);
  const activeDebts = sum.list.filter((t) => (t.type === 'lent' || t.type === 'borrowed') && t.amount > (t.paidAmount || 0));

  let lines = [
    `*ملخص صندوق: ${fund.name}*`,
    `الرصيد الحالي: *${formatIQD(sum.balance)}*`,
    `الدخل: ${formatIQD(sum.income)}`,
    `مصاريف آخر 7 أيام: ${formatIQD(weekExp)}`,
    `لك (ديون): ${formatIQD(sum.lent)} | عليك: ${formatIQD(sum.borrowed)}`
  ];
  if (activeDebts.length) {
    lines.push('', '*الديون المفتوحة:*');
    for (const d of activeDebts.slice(0, 6)) {
      const rem = d.amount - (d.paidAmount || 0);
      lines.push(`• ${d.type === 'lent' ? 'أقرضت' : 'اقترضت من'} ${d.person || d.desc}: ${formatIQD(rem)}`);
    }
  }
  await copyTextSafe(lines.join('\n'));
  showToast('تم نسخ ملخص الواتساب');
};

// --- DEBTS & PARTIAL PAYMENTS ---
window.openPayDebt = function (id) {
  const tx = appState.transactions.find((t) => t.id === id);
  if (!tx) return;
  const remaining = Math.max(0, tx.amount - (tx.paidAmount || 0));
  document.getElementById('payDebtId').value = id;
  document.getElementById('payDebtInfo').textContent = `${tx.type === 'lent' ? 'مقرض إلى' : 'مقترض من'} ${tx.person || tx.desc} — المتبقي: ${formatIQD(remaining)}`;
  document.getElementById('payDebtAmount').value = remaining;
  document.getElementById('payDebtRemaining').textContent = 'بعد التسديد: 0 د.ع';
  document.getElementById('payDebtAmount').oninput = () => {
    const val = parseFloat(document.getElementById('payDebtAmount').value) || 0;
    const left = Math.max(0, remaining - val);
    document.getElementById('payDebtRemaining').textContent = `المتبقي بعد الدفعة: ${formatIQD(left)}`;
  };
  window.openModal('payDebtModal');
};

window.confirmDebtPayment = function () {
  const id = document.getElementById('payDebtId').value;
  const pay = parseFloat(document.getElementById('payDebtAmount').value) || 0;
  const tx = appState.transactions.find((t) => t.id === id);
  if (!tx || pay <= 0) return;
  tx.paidAmount = Math.min(tx.amount, (tx.paidAmount || 0) + pay);
  saveState();
  window.closeModal('payDebtModal');
  renderAll();
  showToast('تم تسجيل الدفعة');
};

// --- BALANCE MATCHING ---
function computeFundSummary(fundId) {
  const list = appState.transactions.filter((t) => t.fundId === fundId);
  let income = 0, expense = 0, lent = 0, borrowed = 0;
  let cashBalance = 0, cardBalance = 0, hasCardActivity = false;
  for (const t of list) {
    const isCard = t.method === 'card';
    if (isCard) hasCardActivity = true;
    if (t.type === 'income') {
      income += t.amount;
      if (isCard) cardBalance += t.amount;
      else cashBalance += t.amount;
    } else if (t.type === 'expense') {
      expense += t.amount;
      if (isCard) cardBalance -= t.amount;
      else cashBalance -= t.amount;
    } else if (t.type === 'lent') {
      lent += Math.max(0, t.amount - (t.paidAmount || 0));
    } else if (t.type === 'borrowed') {
      borrowed += Math.max(0, t.amount - (t.paidAmount || 0));
    }
  }
  const balance = income - expense;
  return { income, expense, lent, borrowed, balance, cashBalance, cardBalance, hasCardActivity, list };
}

let editingStatType = 'income';

window.openEditStatModal = function (type) {
  editingStatType = type;
  const fund = getActiveFund();
  const sum = computeFundSummary(fund.id);
  const meta = {
    income: { title: 'تعديل الدخل', current: sum.income },
    expense: { title: 'تعديل المصاريف', current: sum.expense },
    lent: { title: 'تعديل القرض', current: sum.lent },
    borrowed: { title: 'تعديل الدين', current: sum.borrowed }
  }[type] || { title: 'تعديل', current: 0 };

  document.getElementById('editStatTitle').textContent = `${meta.title}`;
  document.getElementById('editStatCurrentInfo').textContent = `القيمة الحالية في "${fund.name}": ${formatIQD(meta.current)}`;
  const hintEl = document.getElementById('editStatResetHint');
  if (hintEl) {
    hintEl.classList.toggle('hidden', type !== 'income' && type !== 'expense');
  }
  document.getElementById('editStatAmountInput').value = meta.current;
  window.openModal('editStatModal');
  setTimeout(() => {
    const inp = document.getElementById('editStatAmountInput');
    if (inp && inp.focus) inp.focus();
  }, 50);
};

window.saveEditStat = function (zeroIt = false) {
  const fund = getActiveFund();
  const rawVal = zeroIt ? 0 : Math.max(0, parseFloat(document.getElementById('editStatAmountInput').value) || 0);
  const isCycleReset = editingStatType === 'income' || editingStatType === 'expense';
  if (isCycleReset) {
    // Archive old cycle by date and reset all income & expenses like a fresh payday
    archiveAndResetCycle(fund);
  } else {
    appState.transactions = appState.transactions.filter((t) => !(t.fundId === fund.id && t.type === editingStatType));
  }
  if (rawVal > 0) {
    const labelMap = { income: 'دخل', expense: 'مصاريف', lent: 'قرض', borrowed: 'دين' };
    const catMap = { income: 'دخل وراتب', expense: 'أخرى', lent: 'ديون وتسويات', borrowed: 'ديون وتسويات' };
    appState.transactions.unshift({
      id: 'tx_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5),
      fundId: fund.id,
      type: editingStatType,
      amount: rawVal,
      paidAmount: 0,
      desc: labelMap[editingStatType] || 'تعديل يدوي',
      category: catMap[editingStatType] || 'أخرى',
      person: '',
      tags: [],
      note: isCycleReset ? 'بداية حساب جديد' : 'تعديل يدوي',
      addedBy: fund.member || 'أنا',
      createdAt: new Date().toISOString()
    });
  }
  saveState();
  window.closeModal('editStatModal');
  window.renderAll();
  if (isCycleReset) {
    showToast(rawVal === 0 ? 'تم أرشفة الدورة وتصفير الحساب بالكامل' : `تم أرشفة الدورة وبدء حساب جديد (${formatIQD(rawVal)})`);
  } else {
    showToast(rawVal === 0 ? 'تم التصفير بنجاح' : `تم التعديل إلى ${formatIQD(rawVal)}`);
  }
};

window.openBalanceMatch = function () {
  const fund = getActiveFund();
  const sum = computeFundSummary(fund.id);
  document.getElementById('matchCurrentInfo').textContent = `الرصيد المسجل في "${fund.name}": ${formatIQD(sum.balance)}`;
  document.getElementById('actualPocketInput').value = sum.balance;
  window.openModal('balanceMatchModal');
};

window.applyBalanceMatch = function () {
  const fund = getActiveFund();
  const sum = computeFundSummary(fund.id);
  const actual = parseFloat(document.getElementById('actualPocketInput').value);
  if (Number.isNaN(actual)) return;
  const diff = actual - sum.balance;
  if (Math.abs(diff) < 0.01) {
    window.closeModal('balanceMatchModal');
    showToast('الرصيد مطابق تماماً');
    return;
  }
  appState.transactions.unshift({
    id: 'tx_' + Date.now(),
    fundId: fund.id,
    type: diff > 0 ? 'income' : 'expense',
    amount: Math.abs(diff),
    paidAmount: 0,
    desc: 'تسوية ومطابقة رصيد',
    category: 'ديون وتسويات',
    person: '',
    tags: ['#مطابقة'],
    note: `مطابقة من ${sum.balance} إلى ${actual}`,
    addedBy: fund.member || 'أنا',
    createdAt: new Date().toISOString()
  });
  saveState();
  window.closeModal('balanceMatchModal');
  renderAll();
  showToast('تمت مطابقة الرصيد');
};

// --- FUNDS & SHARING ---
window.switchFund = function (fundId) {
  appState.activeFundId = fundId;
  saveState();
  renderAll();
};

window.createFund = function () {
  const name = document.getElementById('newFundName').value.trim();
  const budget = Math.max(0, parseFloat(document.getElementById('newFundBudget').value) || 0);
  const member = document.getElementById('newFundMember').value.trim() || 'أنا';
  if (!name) { showToast('أدخل اسم الصندوق'); return; }
  const id = 'f_' + Date.now();
  appState.funds.push({
    id,
    name,
    member,
    budget,
    payday: 0,
    salaryAmount: 0,
    autoAddSalary: false,
    lastSalaryCycleKey: '',
    categoryBudgets: {}
  });
  appState.activeFundId = id;
  saveState();
  document.getElementById('newFundName').value = '';
  document.getElementById('newFundBudget').value = '';
  window.closeModal('newFundModal');
  renderAll();
  showToast('تم إنشاء الصندوق');
};

window.deleteFund = function (id) {
  if (appState.funds.length <= 1) {
    showToast('يجب بقاء صندوق واحد على الأقل');
    return;
  }
  appState.funds = appState.funds.filter((f) => f.id !== id);
  appState.transactions = appState.transactions.filter((t) => t.fundId !== id);
  if (appState.activeFundId === id) appState.activeFundId = appState.funds[0].id;
  saveState();
  renderAll();
  showToast('تم حذف الصندوق');
};

window.shareActiveFund = async function () {
  const fund = getActiveFund();
  const payload = {
    fund,
    transactions: appState.transactions.filter((t) => t.fundId === fund.id).slice(0, 60)
  };
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let bin = '';
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  const encoded = btoa(bin);
  const shareUrl = `${window.location.origin}${window.location.pathname}?fund=${encodeURIComponent(encoded)}`;
  await copyTextSafe(shareUrl);
  showToast('تم نسخ رابط مشاركة الصندوق');
};

// --- RENDERING ---
function renderFundSelector() {
  const sel = document.getElementById('activeFundSelect');
  sel.innerHTML = appState.funds.map((f) => `<option value="${escapeHtml(f.id)}" ${f.id === appState.activeFundId ? 'selected' : ''}>${escapeHtml(f.name)}</option>`).join('');
}

window.toggleTxFilters = function () {
  const drawer = document.getElementById('txFiltersDrawer');
  const btn = document.getElementById('txFilterToggleBtn');
  if (!drawer) return;
  const opening = drawer.classList.contains('hidden');
  drawer.classList.toggle('hidden', !opening);
  if (btn) btn.classList.toggle('active', opening);
};

let selectedCustomDate = '';

function getLocalDateKey(dOrIso) {
  const d = dOrIso ? new Date(dOrIso) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function getFundDayStats(fundId) {
  const map = {};
  for (const t of (appState.transactions || [])) {
    if (!t || t.fundId !== fundId) continue;
    const key = getLocalDateKey(t.createdAt);
    if (!key) continue;
    if (!map[key]) map[key] = { count: 0, exp: 0, inc: 0 };
    map[key].count += 1;
    if (t.type === 'expense') map[key].exp += Number(t.amount) || 0;
    if (t.type === 'income') map[key].inc += Number(t.amount) || 0;
  }
  return map;
}

function closeQuickPopovers() {
  document.getElementById('qfDatePopover')?.classList.add('hidden');
  document.getElementById('qfMethodPopover')?.classList.add('hidden');
}

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('click', (e) => {
    if (!e?.target?.closest || !e.target.closest('#txQuickBarWrap')) {
      closeQuickPopovers();
    }
  });
}

function updateCustomDayStatusUi(dayStats, dateKey) {
  const statusEl = document.getElementById('qfCustomDateStatus');
  if (!statusEl) return;
  if (!dateKey) {
    statusEl.classList.add('hidden');
    statusEl.classList.remove('recorded');
    statusEl.textContent = '';
    return;
  }
  const info = dayStats[dateKey] || { count: 0, exp: 0, inc: 0 };
  statusEl.classList.remove('hidden');
  if (info.count > 0) {
    statusEl.classList.add('recorded');
    const extra = info.exp > 0 ? ` · صرف: ${formatIQD(info.exp)}` : (info.inc > 0 ? ` · دخل: ${formatIQD(info.inc)}` : '');
    statusEl.textContent = `✓ مسجل بهذا اليوم: ${info.count} معاملات${extra}`;
  } else {
    statusEl.classList.remove('recorded');
    statusEl.textContent = `ما مسجل أي معاملة بتاريخ ${dateKey}`;
  }
}

window.renderQuickDatePopover = function () {
  const fund = getActiveFund();
  const dayStats = getFundDayStats(fund.id);
  const today = new Date();
  const todayKey = getLocalDateKey(today);
  const yestDate = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  const yestKey = getLocalDateKey(yestDate);
  const weekAgoMs = Date.now() - 7 * 24 * 3600 * 1000;
  const weekCount = (appState.transactions || []).filter((t) => t.fundId === fund.id && new Date(t.createdAt).getTime() >= weekAgoMs).length;
  const totalCount = (appState.transactions || []).filter((t) => t.fundId === fund.id).length;

  const df = document.getElementById('txDateFilter')?.value || 'all';
  const presetsEl = document.getElementById('qfDatePresets');
  if (presetsEl) {
    const tInfo = dayStats[todayKey]?.count || 0;
    const yInfo = dayStats[yestKey]?.count || 0;
    const presets = [
      { id: 'all', label: 'كل الأوقات', meta: `${totalCount} معاملة`, has: totalCount > 0 },
      { id: 'today', label: 'اليوم', meta: tInfo > 0 ? `✓ ${tInfo} مسجل` : 'ماكو تسجيل', has: tInfo > 0 },
      { id: 'yesterday', label: 'أمس', meta: yInfo > 0 ? `✓ ${yInfo} مسجل` : 'ماكو تسجيل', has: yInfo > 0 },
      { id: 'week', label: 'هذا الأسبوع', meta: `${weekCount} معاملة`, has: weekCount > 0 }
    ];
    presetsEl.innerHTML = presets.map((p) => {
      const active = !selectedCustomDate && df === p.id;
      return `
        <button type="button" class="qf-preset-btn${active ? ' active' : ''}" onclick="setQuickDatePreset('${p.id}')">
          <span>${p.label}</span>
          <span class="qf-preset-meta${p.has ? ' has-tx' : ''}">${p.meta}</span>
        </button>
      `;
    }).join('');
  }

  const stripEl = document.getElementById('qfRecentDaysStrip');
  if (stripEl) {
    const shortWeekdays = ['أحد', 'إثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'];
    const daysHtml = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
      const key = getLocalDateKey(d);
      const hasTx = (dayStats[key]?.count || 0) > 0;
      const isAct = selectedCustomDate === key || (!selectedCustomDate && ((i === 0 && df === 'today') || (i === 1 && df === 'yesterday')));
      const shortLbl = i === 0 ? 'اليوم' : (i === 1 ? 'أمس' : shortWeekdays[d.getDay()]);
      daysHtml.push(`
        <button type="button" class="qf-day-dot-btn${isAct ? ' active' : ''}" onclick="applyCustomDateFilter('${key}')" title="${key} (${hasTx ? `مسجل ${dayStats[key].count}` : 'ماكو تسجيل'})">
          <span>${escapeHtml(shortLbl)}</span>
          <span dir="ltr">${d.getDate()}</span>
          <span class="qf-day-dot${hasTx ? ' recorded' : ''}"></span>
        </button>
      `);
    }
    stripEl.innerHTML = daysHtml.join('');
  }

  const dateInp = document.getElementById('qfCustomDateInput');
  if (dateInp) dateInp.value = selectedCustomDate || '';
  const dateLbl = document.getElementById('qfCustomDateLabel');
  if (dateLbl) {
    dateLbl.textContent = selectedCustomDate || 'اختر من التقويم';
    dateLbl.setAttribute?.('dir', selectedCustomDate ? 'ltr' : 'rtl');
  }
  updateCustomDayStatusUi(dayStats, selectedCustomDate);
};

window.toggleQuickPopover = function (kind, evt) {
  if (evt && typeof evt.stopPropagation === 'function') evt.stopPropagation();
  const datePop = document.getElementById('qfDatePopover');
  const methodPop = document.getElementById('qfMethodPopover');
  if (kind === 'date') {
    if (methodPop) methodPop.classList.add('hidden');
    if (datePop) {
      const willOpen = datePop.classList.contains('hidden');
      if (willOpen) window.renderQuickDatePopover();
      datePop.classList.toggle('hidden', !willOpen);
    }
  } else if (kind === 'method') {
    if (datePop) datePop.classList.add('hidden');
    if (methodPop) {
      const willOpen = methodPop.classList.contains('hidden');
      const curMethod = document.getElementById('txMethodFilter')?.value || 'all';
      methodPop.querySelectorAll('.qf-menu-item').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset?.method === curMethod);
      });
      methodPop.classList.toggle('hidden', !willOpen);
    }
  }
  triggerHaptic(6);
};

window.setQuickDatePreset = function (preset) {
  selectedCustomDate = '';
  const dateInp = document.getElementById('qfCustomDateInput');
  if (dateInp) dateInp.value = '';
  const df = document.getElementById('txDateFilter');
  if (df) df.value = preset || 'all';
  closeQuickPopovers();
  triggerHaptic(8);
  window.renderTransactions();
};

window.applyCustomDateFilter = function (dateStr) {
  const val = String(dateStr || '').trim();
  if (!val) {
    window.setQuickDatePreset('all');
    return;
  }
  selectedCustomDate = val;
  const df = document.getElementById('txDateFilter');
  if (df) df.value = 'all';
  window.renderQuickDatePopover();
  triggerHaptic(8);
  window.renderTransactions();
};

window.setQuickMethodFilter = function (method) {
  const mf = document.getElementById('txMethodFilter');
  if (mf) mf.value = method || 'all';
  closeQuickPopovers();
  triggerHaptic(8);
  window.renderTransactions();
};

window.clearTxFilters = function () {
  selectedCustomDate = '';
  const dateInp = document.getElementById('qfCustomDateInput');
  if (dateInp) dateInp.value = '';
  const s = document.getElementById('txSearch');
  const tf = document.getElementById('txTypeFilter');
  const df = document.getElementById('txDateFilter');
  const cf = document.getElementById('txCatFilter');
  const mf = document.getElementById('txMethodFilter');
  if (s) s.value = '';
  if (tf) tf.value = 'all';
  if (df) df.value = 'all';
  if (cf) cf.value = 'all';
  if (mf) mf.value = 'all';
  closeQuickPopovers();
  window.renderTransactions();
};

window.clearTxSearchInput = function () {
  const s = document.getElementById('txSearch');
  if (s) {
    s.value = '';
    s.focus();
  }
  window.renderTransactions();
};

window.toggleQuickFilterChip = function (qf) {
  const tf = document.getElementById('txTypeFilter');
  const df = document.getElementById('txDateFilter');
  const mf = document.getElementById('txMethodFilter');
  const s = document.getElementById('txSearch');
  if (qf === 'today' || qf === 'yesterday') {
    selectedCustomDate = '';
    if (df) df.value = df.value === qf ? 'all' : qf;
  } else if (qf === 'card' || qf === 'cash') {
    if (mf) mf.value = mf.value === qf ? 'all' : qf;
  } else if (qf === 'receipt') {
    if (tf) tf.value = tf.value === 'receipt' ? 'all' : 'receipt';
  } else if (qf === 'over25k') {
    if (s) s.value = s.value.trim() === '> 25000' ? '' : '> 25000';
  }
  closeQuickPopovers();
  triggerHaptic(8);
  window.renderTransactions();
};

window.jumpToTodayExpenses = function () {
  selectedCustomDate = '';
  const s = document.getElementById('txSearch');
  const tf = document.getElementById('txTypeFilter');
  const df = document.getElementById('txDateFilter');
  const cf = document.getElementById('txCatFilter');
  const mf = document.getElementById('txMethodFilter');
  if (s) s.value = '';
  if (tf) tf.value = 'expense';
  if (df) df.value = 'today';
  if (cf) cf.value = 'all';
  if (mf) mf.value = 'all';
  closeQuickPopovers();
  if (typeof window.setTabByName === 'function') window.setTabByName('tx');
  window.renderTransactions();
  document.getElementById('tab-tx')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
};

window.jumpFromSummaryStat = function (kind) {
  selectedCustomDate = '';
  closeQuickPopovers();
  if (kind === 'lent' || kind === 'borrowed') {
    if (typeof window.setTabByName === 'function') window.setTabByName('debts');
    document.getElementById('tab-debts')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }
  const s = document.getElementById('txSearch');
  const tf = document.getElementById('txTypeFilter');
  const df = document.getElementById('txDateFilter');
  const cf = document.getElementById('txCatFilter');
  const mf = document.getElementById('txMethodFilter');
  if (s) s.value = '';
  if (tf) tf.value = kind === 'income' ? 'income' : 'expense';
  if (df) df.value = 'all';
  if (cf) cf.value = 'all';
  if (mf) mf.value = 'all';
  if (typeof window.setTabByName === 'function') window.setTabByName('tx');
  window.renderTransactions();
  document.getElementById('tab-tx')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
};

window.jumpToMethodFilter = function (method) {
  const mf = document.getElementById('txMethodFilter');
  if (mf) mf.value = mf.value === method ? 'all' : method;
  closeQuickPopovers();
  if (typeof window.setTabByName === 'function') window.setTabByName('tx');
  window.renderTransactions();
  document.getElementById('tab-tx')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
};

let lastTopTxId = null;
let txBulkMode = false;
let selectedTxIds = new Set();
let lastFilteredTxIds = [];

function updateBulkActionBar() {
  const bar = document.getElementById('txBulkBar');
  const toggleBtn = document.getElementById('txBulkToggleBtn');
  const countEl = document.getElementById('txBulkCount');
  const targetSel = document.getElementById('txBulkTargetFund');
  if (toggleBtn) toggleBtn.classList.toggle('active', txBulkMode);
  if (!bar) return;
  bar.classList.toggle('hidden', !txBulkMode);
  if (countEl) countEl.textContent = `المحدد: ${selectedTxIds.size}`;
  if (targetSel && txBulkMode) {
    const otherFunds = (appState.funds || []).filter((f) => f.id !== appState.activeFundId);
    targetSel.innerHTML = otherFunds.length
      ? otherFunds.map((f) => `<option value="${escapeHtml(f.id)}">نقل إلى: ${escapeHtml(f.name)}</option>`).join('')
      : '<option value="">لا يوجد صندوق آخر</option>';
  }
}

window.toggleTxBulkMode = function (forceVal) {
  txBulkMode = typeof forceVal === 'boolean' ? forceVal : !txBulkMode;
  if (!txBulkMode) selectedTxIds.clear();
  updateBulkActionBar();
  window.renderTransactions();
};

window.toggleTxSelection = function (id) {
  if (!id) return;
  if (selectedTxIds.has(id)) selectedTxIds.delete(id);
  else selectedTxIds.add(id);
  updateBulkActionBar();
  window.renderTransactions();
};

window.selectAllFilteredTx = function () {
  if (!lastFilteredTxIds.length) return;
  const allSelected = lastFilteredTxIds.every((id) => selectedTxIds.has(id));
  if (allSelected) {
    selectedTxIds.clear();
  } else {
    lastFilteredTxIds.forEach((id) => selectedTxIds.add(id));
  }
  updateBulkActionBar();
  window.renderTransactions();
};

window.bulkDeleteSelectedTx = function () {
  if (!selectedTxIds.size) {
    showToast('اختر معاملة واحدة على الأقل');
    return;
  }
  const removedList = appState.transactions.filter((t) => selectedTxIds.has(t.id));
  const n = removedList.length;
  appState.transactions = appState.transactions.filter((t) => !selectedTxIds.has(t.id));
  selectedTxIds.clear();
  txBulkMode = false;
  saveState();
  renderAll();
  triggerHaptic(18);
  showToast(`تم حذف ${n} معاملات`, () => {
    appState.transactions = [...removedList, ...appState.transactions].sort(
      (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
    );
    saveState();
    renderAll();
    showToast(`تم استرجاع ${n} معاملات`);
  });
};

window.bulkMoveSelectedTx = function () {
  if (!selectedTxIds.size) {
    showToast('اختر معاملة واحدة على الأقل');
    return;
  }
  const targetId = document.getElementById('txBulkTargetFund')?.value;
  if (!targetId) {
    showToast('أنشئ صندوقاً آخر أولاً لنقل المعاملات إليه');
    return;
  }
  const targetFund = appState.funds.find((f) => f.id === targetId);
  let moved = 0;
  for (const t of appState.transactions) {
    if (selectedTxIds.has(t.id)) {
      t.fundId = targetId;
      moved++;
    }
  }
  selectedTxIds.clear();
  txBulkMode = false;
  saveState();
  renderAll();
  showToast(`تم نقل ${moved} معاملات إلى "${targetFund?.name || 'الصندوق'}"`);
};

window.openReceiptsGallery = function () {
  const s = document.getElementById('receiptGallerySearch');
  if (s) s.value = '';
  renderReceiptsGallery();
  window.openModal('receiptsGalleryModal');
};

window.renderReceiptsGallery = function () {
  const grid = document.getElementById('receiptsGalleryGrid');
  if (!grid) return;
  const fund = getActiveFund();
  const q = (document.getElementById('receiptGallerySearch')?.value || '').trim().toLowerCase();
  const items = appState.transactions.filter((t) => {
    if (t.fundId !== fund.id || !t.receiptImg) return false;
    if (!q) return true;
    return `${t.desc || ''} ${t.category || ''} ${t.note || ''} ${t.amount}`.toLowerCase().includes(q);
  });
  if (!items.length) {
    grid.innerHTML = '<div class="empty-state" style="grid-column:1/-1;">لا توجد صور وصلات أو فواتير محفوظة في هذا الصندوق.</div>';
    return;
  }
  grid.innerHTML = items.map((t) => {
    const dt = new Date(t.createdAt).toLocaleDateString('ar-IQ', { month: 'short', day: 'numeric' });
    return `
      <div class="receipt-gallery-card" onclick="viewTxReceipt('${escapeHtml(t.id)}')">
        <img src="${escapeHtml(t.receiptImg)}" alt="${escapeHtml(t.desc)}" loading="lazy" />
        <div class="receipt-gallery-info">
          <h4>${escapeHtml(t.desc || 'وصل')}</h4>
          <small>${formatIQD(t.amount)} · ${escapeHtml(dt)}</small>
        </div>
      </div>
    `;
  }).join('');
};

window.onTxDateFilterChange = function () {
  selectedCustomDate = '';
  const dateInp = document.getElementById('qfCustomDateInput');
  if (dateInp) dateInp.value = '';
  window.renderTransactions();
};

window.renderTransactions = function () {
  const fund = getActiveFund();
  const sum = computeFundSummary(fund.id);
  const receiptCount = sum.list.filter((t) => !!t.receiptImg).length;
  const galLbl = document.getElementById('txGalleryCountLabel');
  if (galLbl) galLbl.textContent = receiptCount > 0 ? `معرض الوصلات (${receiptCount})` : 'معرض الوصلات والفواتير المصورة';

  const rawQuery = (document.getElementById('txSearch')?.value || '').trim();
  const query = rawQuery.toLowerCase();
  const clearBtn = document.getElementById('txSearchClearBtn');
  if (clearBtn) clearBtn.classList.toggle('hidden', !rawQuery);

  const typeFilter = document.getElementById('txTypeFilter')?.value || 'all';
  const dateFilter = document.getElementById('txDateFilter')?.value || 'all';
  const catFilter = document.getElementById('txCatFilter')?.value || 'all';
  const methodFilter = document.getElementById('txMethodFilter')?.value || 'all';
  const hasDropdownFilters = Boolean(selectedCustomDate) || typeFilter !== 'all' || dateFilter !== 'all' || catFilter !== 'all' || methodFilter !== 'all';
  const filterBtn = document.getElementById('txFilterToggleBtn');
  const filterDrawer = document.getElementById('txFiltersDrawer');
  if (filterBtn) {
    filterBtn.classList.toggle('active', hasDropdownFilters || Boolean(filterDrawer && !filterDrawer.classList.contains('hidden')));
  }

  const now = new Date();
  const todayStr = now.toDateString();
  const todayKey = getLocalDateKey(now);
  const yestDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const yesterdayStr = yestDate.toDateString();
  const yestKey = getLocalDateKey(yestDate);

  const qfDateChip = document.getElementById('qfDateChip');
  const qfDateLabel = document.getElementById('qfDateLabel');
  if (qfDateChip && qfDateLabel) {
    let dLabel = 'اليوم';
    let dActive = false;
    if (selectedCustomDate) {
      dActive = true;
      if (selectedCustomDate === todayKey) dLabel = 'اليوم';
      else if (selectedCustomDate === yestKey) dLabel = 'أمس';
      else {
        const parts = selectedCustomDate.split('-');
        dLabel = parts.length === 3 ? `${Number(parts[2])}/${Number(parts[1])}` : selectedCustomDate;
      }
    } else if (dateFilter === 'today') { dActive = true; dLabel = 'اليوم'; }
    else if (dateFilter === 'yesterday') { dActive = true; dLabel = 'أمس'; }
    else if (dateFilter === 'week') { dActive = true; dLabel = 'هذا الأسبوع'; }
    else if (dateFilter === 'month') { dActive = true; dLabel = 'هذا الشهر'; }
    qfDateLabel.textContent = dLabel;
    qfDateChip.classList.toggle('active', dActive);
  }

  const qfMethodChip = document.getElementById('qfMethodChip');
  const qfMethodLabel = document.getElementById('qfMethodLabel');
  if (qfMethodChip && qfMethodLabel) {
    qfMethodLabel.textContent = methodFilter === 'card' ? 'بطاقة' : 'كاش';
    qfMethodChip.classList.toggle('active', methodFilter === 'card' || methodFilter === 'cash');
  }

  const qfReceiptChip = document.getElementById('qfReceiptChip');
  if (qfReceiptChip) {
    qfReceiptChip.classList.toggle('active', typeFilter === 'receipt');
  }

  const nowMs = now.getTime();
  const filtered = sum.list.filter((t) => {
    const txMethod = t.method === 'card' ? 'card' : 'cash';
    if (typeFilter === 'receipt' && !t.receiptImg) return false;
    if (typeFilter !== 'all' && typeFilter !== 'receipt' && t.type !== typeFilter) return false;
    if (catFilter !== 'all' && t.category !== catFilter) return false;
    if (methodFilter !== 'all' && txMethod !== methodFilter) return false;
    if (selectedCustomDate) {
      if (getLocalDateKey(t.createdAt) !== selectedCustomDate) return false;
    } else if (dateFilter !== 'all') {
      const txDate = new Date(t.createdAt);
      if (dateFilter === 'today' && txDate.toDateString() !== todayStr) return false;
      if (dateFilter === 'yesterday' && txDate.toDateString() !== yesterdayStr) return false;
      const ageDays = (nowMs - txDate.getTime()) / (1000 * 3600 * 24);
      if (dateFilter === 'week' && ageDays > 7) return false;
      if (dateFilter === 'month') {
        if (fund.payday > 0) {
          const range = getPaydayCycleRange(fund.payday, now);
          const ms = txDate.getTime();
          if (ms < range.startMs || ms >= range.endMs) return false;
        } else if (txDate.getMonth() !== now.getMonth() || txDate.getFullYear() !== now.getFullYear()) {
          return false;
        }
      }
    }
    if (query) {
      const amtFilter = parseAmountSearchQuery(query);
      const methodWords = txMethod === 'card' ? 'بطاقة بطاقه ماستر سوبر كي card' : 'كاش نقد cash';
      const hay = `${t.desc} ${t.category} ${t.person || ''} ${(t.tags || []).join(' ')} ${t.note || ''} ${methodWords}`.toLowerCase();
      if (amtFilter) {
        if (amtFilter.exact) {
          if (!amtFilter.test(t.amount) && !hay.includes(query)) return false;
        } else if (!amtFilter.test(t.amount)) {
          return false;
        }
      } else if (!hay.includes(query)) {
        return false;
      }
    }
    return true;
  });

  lastFilteredTxIds = filtered.map((t) => t.id);
  updateBulkActionBar();

  const summaryBar = document.getElementById('txSearchSummary');
  const isFiltered = Boolean(query || hasDropdownFilters);
  if (summaryBar) {
    if (isFiltered) {
      const fExp = filtered.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
      const fInc = filtered.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
      const parts = [];
      if (fExp > 0) parts.push(`مصاريف: ${formatIQD(fExp)}`);
      if (fInc > 0) parts.push(`دخل: ${formatIQD(fInc)}`);
      const emptyMsg = selectedCustomDate ? 'ما مسجل شي بهذا اليوم' : 'لا توجد نتائج مطابقة';
      const infoTxt = filtered.length ? (parts.join(' · ') || formatIQD(filtered.reduce((s, t) => s + t.amount, 0))) : emptyMsg;
      const titleTxt = selectedCustomDate
        ? `يوم ${selectedCustomDate} (${filtered.length} معاملات)`
        : `نتائج البحث (${filtered.length} معاملات)`;
      summaryBar.innerHTML = `<span>${titleTxt}</span><div style="display:flex; align-items:center; gap:8px;"><small>${infoTxt}</small><button type="button" class="icon-btn" style="padding:2px 8px; font-size:0.72rem;" onclick="clearTxFilters()">مسح</button></div>`;
      summaryBar.classList.remove('hidden');
    } else {
      summaryBar.classList.add('hidden');
    }
  }

  const box = document.getElementById('txList');
  if (!filtered.length) {
    if (selectedCustomDate) {
      box.innerHTML = `<div class="empty-state">ما مسجل أي معاملة بتاريخ ${escapeHtml(selectedCustomDate)}.</div>`;
    } else {
      box.innerHTML = isFiltered
        ? '<div class="empty-state">لا توجد معاملات مطابقة للبحث أو الفلتر المحدد.</div>'
        : '<div class="empty-state">لا توجد معاملات بعد — اضغط على المايك وتكلّم (مثلاً: شاورما بأربعة آلاف) أو أضف يدوياً.</div>';
    }
    return;
  }

  function getCategoryMeta(cat, type, desc = '') {
    const svg = (d) => `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
    const incomeIcon = svg('<line x1="12" y1="2" x2="12" y2="22"></line><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"></path>');
    const debtIcon = svg('<path d="M16 3h5v5"></path><path d="M8 21H3v-5"></path><path d="M21 3l-7 7"></path><path d="M3 21l7-7"></path>');
    const utensilsIcon = svg('<path d="M4 3v7a3 3 0 0 0 3 3h0a3 3 0 0 0 3-3V3"></path><path d="M7 3v18"></path><path d="M18 3v18"></path><path d="M18 3c-2.2 0-3.5 2-3.5 5v4h3.5"></path>');
    const coffeeIcon = svg('<path d="M18 8h1a4 4 0 0 1 0 8h-1"></path><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"></path><line x1="6" y1="2" x2="6" y2="4"></line><line x1="10" y1="2" x2="10" y2="4"></line><line x1="14" y1="2" x2="14" y2="4"></line>');
    const fuelIcon = svg('<path d="M3 22V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v17"></path><path d="M2 22h12"></path><rect x="6" y="6" width="4" height="4" rx="0.5"></rect><path d="M13 9h2a2 2 0 0 1 2 2v4a2 2 0 0 0 4 0V8l-3-3"></path><circle cx="19" cy="8" r="1"></circle>');
    const carIcon = svg('<path d="M5 17H3v-5l2-5h14l2 5v5h-2"></path><circle cx="7" cy="17" r="2"></circle><circle cx="17" cy="17" r="2"></circle><path d="M9 17h6"></path>');

    if (type === 'income') return { icon: incomeIcon, cls: 'income' };
    if (type === 'lent' || type === 'borrowed') return { icon: debtIcon, cls: 'debt' };

    const n = normalizeArabic(String(desc || '')).toLowerCase();
    if (/بانزين|بنزين|كاز|نفط|ديزل|وقود|محطه|تفويل|fuel|gas|petrol/.test(n)) {
      return { icon: fuelIcon, cls: 'fuel' };
    }
    if (/قهوه|كوفي|كابتشينو|اسبريسو|نسكافيه|لاتيه|موكا|جاي|شاي|هيل|coffee|tea|latte|cafe/.test(n)) {
      return { icon: coffeeIcon, cls: 'coffee' };
    }
    if (/عصير|ببسي|بيبسي|كولا|مشروب|سفن|ميرندا|طاقه|\bمي\b|\bماي\b|ماء|juice|water|pepsi|cola/.test(n)) {
      return { icon: svg('<path d="M6 8h12l-1.5 13h-9L6 8z"></path><path d="M4 8h16"></path><path d="M12 8l2-5h3"></path>'), cls: 'transport' };
    }
    if (/مسواك|سوبر\s*ماركت|ماركت|بقاله|اسواق|خضار|فواكه|grocery|market/.test(n)) {
      return { icon: svg('<circle cx="9" cy="20" r="1.5"></circle><circle cx="18" cy="20" r="1.5"></circle><path d="M2 3h3l2.4 11.2a2 2 0 0 0 2 1.6h8.7a2 2 0 0 0 2-1.6L21 7H6"></path>'), cls: 'food' };
    }
    if (/لفه|سندويش|شاورما|فلافل|كص|بركر|بيتزا|كباب|تكه|دولمه|برياني|تمن|مرق|مطعم|كافتيريا|غداء|عشاء|ريوك|فطور|صمون|خبز|سمك|دجاج|لحم|حلويات|بقلاوه|كيك|موطا|توترز|طلبات|اكل|طعام|food|lunch|dinner/.test(n)) {
      return { icon: utensilsIcon, cls: 'food' };
    }
    if (/كهرباء|مولده|امبير|وطنيه/.test(n)) {
      return { icon: svg('<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon>'), cls: 'bills' };
    }
    if (/انترنت|\bنت\b|واي\s*فاي|برج|راوتر|فيبر|wifi|internet/.test(n)) {
      return { icon: svg('<path d="M5 12.55a11 11 0 0 1 14.08 0"></path><path d="M1.42 9a16 16 0 0 1 21.16 0"></path><path d="M8.53 16.11a6 6 0 0 1 6.95 0"></path><circle cx="12" cy="20" r="1"></circle>'), cls: 'bills' };
    }
    if (/رصيد|كارت|اسيا|اسياسيل|\bزين\b|اثير|كورك|موبايل|هاتف|ايفون|شاحن|سماعه|شريحه/.test(n)) {
      return { icon: svg('<rect x="6" y="2" width="12" height="20" rx="2.5"></rect><line x1="11" y1="18" x2="13" y2="18"></line>'), cls: 'shopping' };
    }
    if (/ايجار|\bبيت\b|شقه|\bدار\b|اثاث|سكن/.test(n)) {
      return { icon: svg('<path d="M3 10.5L12 3l9 7.5"></path><path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5"></path><path d="M9 21v-6h6v6"></path>'), cls: 'bills' };
    }
    if (/حلاقه|حلاق|صالون/.test(n)) {
      return { icon: svg('<circle cx="6" cy="6" r="3"></circle><circle cx="6" cy="18" r="3"></circle><line x1="20" y1="4" x2="8.12" y2="15.88"></line><line x1="14.47" y1="14.48" x2="20" y2="20"></line><line x1="8.12" y1="8.12" x2="12" y2="12"></line>'), cls: 'shopping' };
    }
    if (/تكسي|تاكسي|كريم|\bبلي\b|اوبر|كيا|ستوته|توك\s*توك|سياره|غسل|كراج|بنجر|بنشر|صيانه|ميكانيك|بطاريه|تاير|دهن|نقل|\bخط\b|taxi|uber|car/.test(n)) {
      return { icon: carIcon, cls: 'transport' };
    }

    const map = {
      'طعام ومشروبات': { icon: utensilsIcon, cls: 'food' },
      'نقل ومواصلات': { icon: carIcon, cls: 'transport' },
      'فواتير واشتراكات': { icon: svg('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="8" y1="13" x2="16" y2="13"></line><line x1="8" y1="17" x2="13" y2="17"></line>'), cls: 'bills' },
      'صحة وعلاج': { icon: svg('<path d="M22 12h-4l-3 9L9 3l-3 9H2"></path>'), cls: 'health' },
      'سفر وترفيه': { icon: svg('<circle cx="12" cy="12" r="10"></circle><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"></polygon>'), cls: 'fun' },
      'تسوق وشخصي': { icon: svg('<path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"></path><line x1="3" y1="6" x2="21" y2="6"></line><path d="M16 10a4 4 0 0 1-8 0"></path>'), cls: 'shopping' },
      'دخل وراتب': { icon: incomeIcon, cls: 'income' },
      'ديون وتسويات': { icon: debtIcon, cls: 'debt' }
    };
    return map[cat] || { icon: svg('<circle cx="12" cy="12" r="9"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line>'), cls: 'other' };
  }

  const typeLabel = { expense: 'مصروف', income: 'دخل', lent: 'أقرضت', borrowed: 'اقترضت' };
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const oneDayMs = 24 * 3600 * 1000;
  const getDateBucket = (iso) => {
    const d = new Date(iso);
    const dMid = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const diffDays = Math.round((todayMidnight - dMid) / oneDayMs);
    if (diffDays <= 0) return 'اليوم';
    if (diffDays === 1) return 'أمس';
    if (diffDays <= 7) return 'هذا الأسبوع';
    return 'سابقاً';
  };

  const bucketExpenseTotals = {};
  for (const t of filtered) {
    if (t.type === 'expense') {
      const b = getDateBucket(t.createdAt);
      bucketExpenseTotals[b] = (bucketExpenseTotals[b] || 0) + t.amount;
    }
  }

  const newestId = filtered[0]?.id || null;
  const isNewTop = Boolean(newestId && lastTopTxId && newestId !== lastTopTxId);
  lastTopTxId = newestId;

  const formatCompactTxTime = (iso, bkt) => {
    const d = new Date(iso);
    if (bkt === 'اليوم') return `اليوم ${d.toLocaleTimeString('ar-IQ', { hour: '2-digit', minute: '2-digit' })}`;
    if (bkt === 'أمس') return `أمس ${d.toLocaleTimeString('ar-IQ', { hour: '2-digit', minute: '2-digit' })}`;
    return d.toLocaleDateString('ar-IQ', { month: 'short', day: 'numeric' });
  };

  let lastBucket = '';
  box.innerHTML = filtered.map((t, idx) => {
    const bucket = getDateBucket(t.createdAt);
    const bExp = bucketExpenseTotals[bucket] || 0;
    const headerHtml = bucket !== lastBucket
      ? `<div class="tx-date-header"><span>${bucket}</span>${bExp > 0 ? `<small>صرف: ${formatIQD(bExp)}</small>` : ''}</div>`
      : '';
    lastBucket = bucket;
    const dtCompact = formatCompactTxTime(t.createdAt, bucket);
    const dtFull = new Date(t.createdAt).toLocaleDateString('ar-IQ', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    const sign = t.type === 'income' ? '+' : (t.type === 'expense' ? '-' : '');
    const tagsHtml = (t.tags || []).map((tg) => `<span class="tag-chip">${escapeHtml(tg)}</span>`).join('');
    const meta = getCategoryMeta(t.category, t.type, t.desc);
    const animCls = (idx === 0 && isNewTop) ? ' tx-new' : '';
    const isSel = txBulkMode && selectedTxIds.has(t.id);
    const selCls = isSel ? ' tx-selected' : '';
    const cardClick = txBulkMode
      ? `toggleTxSelection('${escapeHtml(t.id)}')`
      : `if(!event.target.closest('button')) this.classList.toggle('expanded')`;
    return `
      ${headerHtml}
      <article class="tx-card${animCls}${selCls}" data-tx-id="${escapeHtml(t.id)}" onclick="${cardClick}">
        <div class="tx-main-row">
          <div class="tx-start">
            ${txBulkMode ? `<span class="tx-select-check" aria-hidden="true">${isSel ? '✓' : ''}</span>` : ''}
            <div class="tx-cat-icon ${meta.cls}" aria-hidden="true">${meta.icon}</div>
            <div class="tx-info">
              <h4>${escapeHtml(t.desc)} ${t.person ? `· <small style="color:var(--accent)">(${escapeHtml(t.person)})</small>` : ''}</h4>
              <div class="tx-meta">
                <span>${escapeHtml(dtCompact)}</span>
                ${t.method === 'card' ? '<span class="method-mini-tag">بطاقة</span>' : ''}
                ${tagsHtml}
              </div>
              ${t.note ? `<div style="font-size:0.76rem; color:var(--muted); margin-top:3px;">${escapeHtml(t.note)}</div>` : ''}
            </div>
          </div>
          <div class="tx-right">
            <div class="tx-amount ${t.type}">${formatSignedIQD(sign, t.amount)}</div>
          </div>
        </div>
        <div class="tx-expanded-meta">
          <span>${escapeHtml(typeLabel[t.type] || '')} · ${escapeHtml(t.category)} · ${t.method === 'card' ? 'بطاقة' : 'كاش'} · ${escapeHtml(dtFull)}</span>
        </div>
        <div class="tx-actions">
          ${t.receiptImg ? `<button class="icon-btn" style="padding:5px 12px; font-size:0.76rem; color:var(--accent);" onclick="viewTxReceipt('${escapeHtml(t.id)}')">عرض الوصل</button>` : ''}
          <button class="icon-btn" style="padding:5px 12px; font-size:0.76rem;" onclick="repeatTx('${escapeHtml(t.id)}')">تكرار</button>
          <button class="icon-btn" style="padding:5px 12px; font-size:0.76rem;" onclick="editTx('${escapeHtml(t.id)}')">تعديل</button>
          <button class="icon-btn" style="padding:5px 12px; font-size:0.76rem; color:var(--danger);" onclick="deleteTx('${escapeHtml(t.id)}')">حذف</button>
        </div>
      </article>
    `;
  }).join('');

  if (!txBulkMode) attachTxSwipeHandlers(box);
};

function attachTxSwipeHandlers(container) {
  if (!container || typeof container.querySelectorAll !== 'function') return;
  container.querySelectorAll('.tx-card[data-tx-id]').forEach((card) => {
    let sx = 0, sy = 0, dx = 0, swiping = false, edgeBlocked = false;
    card.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) return;
      sx = e.touches[0].clientX;
      sy = e.touches[0].clientY;
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 390;
      edgeBlocked = sx < 26 || sx > vw - 26;
      dx = 0;
      swiping = false;
    }, { passive: true });
    card.addEventListener('touchmove', (e) => {
      if (edgeBlocked || e.touches.length !== 1) return;
      const mx = e.touches[0].clientX - sx;
      const my = e.touches[0].clientY - sy;
      if (!swiping && Math.abs(mx) > 14 && Math.abs(mx) > Math.abs(my) * 1.3) {
        swiping = true;
        card.classList.add('swiping');
      }
      if (swiping) {
        if (e.cancelable) e.preventDefault();
        dx = Math.max(-110, Math.min(110, mx));
        card.style.transform = `translateX(${dx}px)`;
        card.style.opacity = String(Math.max(0.45, 1 - Math.abs(dx) / 180));
      }
    }, { passive: false });
    const resetCard = () => {
      card.classList.remove('swiping');
      card.style.transform = '';
      card.style.opacity = '';
    };
    card.addEventListener('touchend', () => {
      if (!swiping) return;
      const id = card.getAttribute('data-tx-id');
      resetCard();
      if (dx < -85 && id) {
        window.deleteTx(id);
      } else if (dx > 85 && id) {
        window.repeatTx(id);
      }
      swiping = false;
    });
    card.addEventListener('touchcancel', () => { resetCard(); swiping = false; });
  });
}

function renderDebts() {
  const fund = getActiveFund();
  const debts = appState.transactions.filter((t) => t.fundId === fund.id && (t.type === 'lent' || t.type === 'borrowed'));
  const box = document.getElementById('debtsList');
  if (!debts.length) {
    box.innerHTML = '<div class="empty-state">لا توجد ديون مسجلة في هذا الصندوق.</div>';
    return;
  }
  box.innerHTML = debts.map((t) => {
    const remaining = Math.max(0, t.amount - (t.paidAmount || 0));
    const settled = remaining <= 0;
    return `
      <article class="tx-card">
        <div class="tx-info">
          <h4>${t.type === 'lent' ? 'أقرضت:' : 'اقترضت من:'} ${escapeHtml(t.person || t.desc)}</h4>
          <div class="tx-meta">
            <span>الأصلي: ${formatIQD(t.amount)}</span>
            <span>· المسدد: ${formatIQD(t.paidAmount || 0)}</span>
          </div>
        </div>
        <div class="tx-right">
          <div class="tx-amount ${t.type}">${settled ? 'مسدد بالكامل' : `المتبقي: ${formatIQD(remaining)}`}</div>
          ${!settled ? `<button class="primary-btn" style="padding:6px 12px; font-size:0.76rem;" onclick="openPayDebt('${escapeHtml(t.id)}')">تسديد دفعة</button>` : ''}
        </div>
      </article>
    `;
  }).join('');
}

const STATS_PALETTE = ['#10b981', '#6366f1', '#f59e0b', '#fb7185', '#06b6d4', '#a855f7', '#38bdf8', '#f97316', '#94a3b8'];

function formatCompactIQD(num) {
  const n = Math.round(Number(num) || 0);
  if (n <= 0) return '0';
  if (n >= 1000000) return `${(n / 1000000).toFixed(1).replace(/\.0$/, '')}م`;
  if (n >= 1000) return `${Math.round(n / 1000)}ألف`;
  return String(n);
}

window.filterByStatsCategory = function (cat) {
  if (!cat) return;
  const cf = document.getElementById('txCatFilter');
  const tf = document.getElementById('txTypeFilter');
  if (cf) cf.value = cat;
  if (tf) tf.value = 'expense';
  window.setTabByName('tx');
  window.renderTransactions();
  showToast(`عرض مصاريف فئة: ${cat}`);
};

window.openCategoryBudgetsModal = function () {
  const fund = getActiveFund();
  const caps = (fund && fund.categoryBudgets) || {};
  const listEl = document.getElementById('catBudgetsInputsList');
  if (listEl) {
    listEl.innerHTML = getAllCategories().map((c) => `
      <div class="cat-budget-row">
        <span style="font-size:0.84rem; font-weight:700;">${escapeHtml(c)}</span>
        <input type="number" min="0" step="any" dir="ltr" class="field-input cat-budget-inp" data-cat="${escapeHtml(c)}" value="${Number(caps[c]) > 0 ? Number(caps[c]) : ''}" placeholder="بدون حد" />
      </div>
    `).join('');
  }
  window.openModal('catBudgetsModal');
};

window.saveCategoryBudgets = function () {
  const fund = getActiveFund();
  const next = {};
  document.querySelectorAll('#catBudgetsInputsList .cat-budget-inp').forEach((inp) => {
    const cat = inp.dataset.cat;
    const val = Math.max(0, parseFloat(inp.value) || 0);
    if (cat && val > 0) next[cat] = val;
  });
  fund.categoryBudgets = next;
  saveState();
  window.closeModal('catBudgetsModal');
  renderAll();
  showToast('تم حفظ سقوف الفئات');
};

function renderStats() {
  const fund = getActiveFund();
  const expenses = appState.transactions.filter((t) => t.fundId === fund.id && t.type === 'expense');
  const byCat = {};
  let totalExp = 0;
  for (const e of expenses) {
    byCat[e.category] = (byCat[e.category] || 0) + e.amount;
    totalExp += e.amount;
  }
  const caps = fund.categoryBudgets || {};
  for (const [cat, cap] of Object.entries(caps)) {
    if (Number(cap) > 0 && byCat[cat] === undefined) byCat[cat] = 0;
  }
  const sortedCats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);

  // SVG Donut Chart
  const radius = 64;
  const circ = 2 * Math.PI * radius;
  let offset = 0;
  const activeSlices = sortedCats.filter(([, amt]) => amt > 0);
  const donutCircles = totalExp > 0
    ? activeSlices.map(([cat, amt], idx) => {
        const color = STATS_PALETTE[idx % STATS_PALETTE.length];
        const sliceLen = (amt / totalExp) * circ;
        const circleHtml = `<circle cx="90" cy="90" r="${radius}" fill="none" stroke="${color}" stroke-width="22" stroke-dasharray="${sliceLen.toFixed(2)} ${Math.max(0, circ - sliceLen).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" style="cursor:pointer;" data-cat="${escapeHtml(cat)}" onclick="filterByStatsCategory(this.dataset.cat)"><title>${escapeHtml(cat)}: ${formatIQD(amt)}</title></circle>`;
        offset += sliceLen;
        return circleHtml;
      }).join('')
    : `<circle cx="90" cy="90" r="${radius}" fill="none" stroke="rgba(148,163,184,0.22)" stroke-width="22"></circle>`;

  const legendHtml = sortedCats.length
    ? sortedCats.map(([cat, amt], idx) => {
        const color = STATS_PALETTE[idx % STATS_PALETTE.length];
        const pct = totalExp ? Math.round((amt / totalExp) * 100) : 0;
        const cap = Number(caps[cat]) || 0;
        const capPct = cap > 0 ? Math.min(100, Math.round((amt / cap) * 100)) : 0;
        const rawCapPct = cap > 0 ? Math.round((amt / cap) * 100) : 0;
        const capColor = rawCapPct >= 100 ? 'var(--danger)' : (rawCapPct >= 80 ? 'var(--warn)' : '#10b981');
        return `
          <button type="button" class="stats-legend-item" data-cat="${escapeHtml(cat)}" onclick="filterByStatsCategory(this.dataset.cat)">
            <div class="stats-legend-top">
              <span><span class="stats-dot" style="background:${color};"></span>${escapeHtml(cat)} (${pct}%)</span>
              <strong>${formatIQD(amt)}</strong>
            </div>
            ${cap > 0 ? `
              <div style="font-size:0.7rem; color:${capColor}; margin-top:4px; display:flex; justify-content:space-between;">
                <span>السقف: ${formatIQD(cap)}</span>
                <span>${rawCapPct}%</span>
              </div>
              <div class="bar-track" style="height:5px; margin-top:3px;"><div class="bar-fill" style="width:${capPct}%; background:${capColor};"></div></div>
            ` : ''}
          </button>
        `;
      }).join('')
    : '<p style="color:var(--muted); font-size:0.86rem;">لا توجد مصاريف لعرض الإحصاءات.</p>';

  // 7-Day Daily Spending Bar Chart
  const now = new Date();
  const dayNames = ['أحد', 'إثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'];
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const startMs = d.getTime();
    const endMs = startMs + 24 * 3600 * 1000;
    const total = expenses
      .filter((e) => {
        const ms = new Date(e.createdAt).getTime();
        return ms >= startMs && ms < endMs;
      })
      .reduce((s, e) => s + e.amount, 0);
    days.push({ label: dayNames[d.getDay()], total, isToday: i === 0 });
  }
  const weekExp = days.reduce((s, d) => s + d.total, 0);
  const maxDay = Math.max(1, ...days.map((d) => d.total));
  const peakVal = Math.max(...days.map((d) => d.total));

  const barsHtml = days.map((d) => {
    const hPct = d.total > 0 ? Math.max(10, Math.round((d.total / maxDay) * 100)) : 4;
    const cls = d.total > 0 && d.total === peakVal && !d.isToday ? ' peak' : (d.isToday ? ' today' : '');
    return `
      <div class="stats-7day-bar-col">
        <span class="stats-7day-val">${formatCompactIQD(d.total)}</span>
        <div class="stats-7day-track">
          <div class="stats-7day-bar${cls}" style="height:${hPct}%;" title="${d.label}: ${formatIQD(d.total)}"></div>
        </div>
        <span class="stats-7day-day${d.isToday ? ' today' : ''}">${d.isToday ? 'اليوم' : d.label}</span>
      </div>
    `;
  }).join('');

  document.getElementById('statsGrid').innerHTML = `
    <div class="panel-box">
      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:12px;">
        <h3 style="margin-bottom:0;">توزيع المصاريف حسب الفئة</h3>
        <button type="button" class="icon-btn" style="padding:4px 9px; font-size:0.72rem;" onclick="openCategoryBudgetsModal()">+ سقف فئة</button>
      </div>
      <div class="stats-donut-wrap">
        <div class="stats-donut-svg-box">
          <svg viewBox="0 0 180 180" width="152" height="152" aria-label="رسم دائري لتوزيع المصاريف">
            <g transform="rotate(-90 90 90)">
              ${donutCircles}
            </g>
          </svg>
          <div class="stats-donut-center">
            <small>الإجمالي</small>
            <strong>${formatCompactIQD(totalExp)}</strong>
          </div>
        </div>
        <div class="stats-donut-legend">${legendHtml}</div>
      </div>
      <p style="font-size:0.72rem; color:var(--muted); margin-top:10px;">اضغط على أي فئة لعرض معاملاتها مباشرة.</p>
    </div>
    <div class="panel-box">
      <h3>صرف آخر 7 أيام</h3>
      <p style="font-size:0.86rem; color:var(--muted); margin-bottom:6px;">
        المجموع الأسبوعي: <strong style="font-size:1.15rem; color:var(--danger);">${formatIQD(weekExp)}</strong>
        · عدد المعاملات: <strong>${expenses.length}</strong>
      </p>
      <div class="stats-7day-chart">${barsHtml}</div>
    </div>
  `;
}

function renderFunds() {
  document.getElementById('fundsGrid').innerHTML = appState.funds.map((f) => {
    const sum = computeFundSummary(f.id);
    const active = f.id === appState.activeFundId;
    return `
      <div class="panel-box" style="${active ? 'border-color:var(--accent);' : ''}">
        <h3>${escapeHtml(f.name)}</h3>
        <div style="font-size:1.25rem; font-weight:900; margin-bottom:10px;">${formatIQD(sum.balance)}</div>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button class="primary-btn" style="padding:7px 14px; font-size:0.8rem;" onclick="switchFund('${escapeHtml(f.id)}')">${active ? 'نشط' : 'تفعيل'}</button>
          <button class="icon-btn" onclick="switchFund('${escapeHtml(f.id)}'); shareActiveFund();">مشاركة</button>
          ${appState.funds.length > 1 ? `<button class="icon-btn" style="color:var(--danger);" onclick="deleteFund('${escapeHtml(f.id)}')">حذف</button>` : ''}
        </div>
      </div>
    `;
  }).join('');
}

function clampMonthDay(year, month, day) {
  const lastDay = new Date(year, month + 1, 0).getDate();
  return new Date(year, month, Math.min(day, lastDay), 0, 0, 0, 0);
}

function getPaydayCycleRange(payday, refDate = new Date()) {
  const day = Math.min(30, Math.max(1, Number(payday) || 1));
  const y = refDate.getFullYear();
  const m = refDate.getMonth();
  let start = clampMonthDay(y, m, day);
  if (refDate < start) {
    start = clampMonthDay(y, m - 1, day);
  }
  const next = clampMonthDay(start.getFullYear(), start.getMonth() + 1, day);
  const daysLeft = Math.max(0, Math.ceil((next.getTime() - refDate.getTime()) / (1000 * 3600 * 24)));
  const cycleKey = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`;
  const nextDateLabel = next.toLocaleDateString('ar-IQ', { month: 'short', day: 'numeric' });
  return { startMs: start.getTime(), endMs: next.getTime(), cycleKey, daysLeft, nextDateLabel };
}

window.openPaydayModal = function () {
  const fund = getActiveFund();
  document.getElementById('paydayDayInput').value = fund.payday || '';
  document.getElementById('paydaySalaryInput').value = fund.salaryAmount || '';
  document.getElementById('paydayAutoAdd').checked = fund.payday ? !!fund.autoAddSalary : true;
  window.openModal('paydayModal');
};

window.savePaydaySettings = function () {
  const fund = getActiveFund();
  const rawDay = parseInt(document.getElementById('paydayDayInput').value, 10) || 0;
  fund.payday = rawDay > 0 ? Math.min(30, Math.max(1, rawDay)) : 0;
  fund.salaryAmount = Math.max(0, parseFloat(document.getElementById('paydaySalaryInput').value) || 0);
  fund.autoAddSalary = document.getElementById('paydayAutoAdd').checked;
  if (fund.payday > 0 && fund.salaryAmount > 0) {
    const range = getPaydayCycleRange(fund.payday);
    const alreadyLogged = appState.transactions.some(
      (t) => t.fundId === fund.id && t.type === 'income' && t.desc.includes(range.cycleKey)
    );
    if (!alreadyLogged) {
      fund.lastSalaryCycleKey = '';
    }
  }
  saveState();
  window.closeModal('paydayModal');
  checkPaydayCycle();
  window.renderAll();
  showToast('تم حفظ موعد الراتب');
};

function archiveAndResetCycle(fund, newCycleKey) {
  if (!appState.archives) appState.archives = [];
  const cycleTx = appState.transactions.filter(
    (t) => t.fundId === fund.id && (t.type === 'income' || t.type === 'expense')
  );
  if (!cycleTx.length) return;
  const income = cycleTx.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
  const expense = cycleTx.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
  const refDate = fund.lastSalaryCycleKey ? new Date(fund.lastSalaryCycleKey + 'T00:00:00') : new Date(cycleTx[cycleTx.length - 1].createdAt);
  const monthLabel = isNaN(refDate.getTime())
    ? (fund.lastSalaryCycleKey || 'دورة سابقة')
    : refDate.toLocaleDateString('ar-IQ', { year: 'numeric', month: 'long', day: 'numeric' });
  appState.archives.unshift({
    id: 'arch_' + Date.now(),
    fundId: fund.id,
    cycleKey: fund.lastSalaryCycleKey || '',
    label: monthLabel,
    archivedAt: new Date().toISOString(),
    income,
    expense,
    balance: income - expense,
    transactions: cycleTx
  });
  // Reset active cycle income & expenses (keep unsettled debts active)
  appState.transactions = appState.transactions.filter(
    (t) => !(t.fundId === fund.id && (t.type === 'income' || t.type === 'expense'))
  );
}

function renderArchives() {
  const box = document.getElementById('archivesList');
  if (!box) return;
  const fund = getActiveFund();
  const list = (appState.archives || []).filter((a) => a.fundId === fund.id);
  if (!list.length) {
    box.innerHTML = '<div style="font-size:0.84rem; color:var(--muted);">سيتم حفظ ملخص كل دورة/شهر هنا تلقائياً عند نزول الراتب الجديد.</div>';
    return;
  }
  box.innerHTML = list.map((a) => `
    <div class="archive-card" onclick="this.classList.toggle('expanded')">
      <div class="archive-head">
        <strong>دورة ${escapeHtml(a.label)}</strong>
        <span style="font-size:0.76rem; color:var(--muted);">${a.transactions.length} معاملة ▾</span>
      </div>
      <div class="archive-stats">
        <span style="color:var(--accent);">الدخل: ${formatIQD(a.income)}</span>
        <span style="color:var(--danger);">المصاريف: ${formatIQD(a.expense)}</span>
        <span style="color:var(--info);">الصافي: ${formatIQD(a.balance)}</span>
      </div>
      <div class="archive-tx-list">
        ${a.transactions.map((t) => `
          <div class="archive-tx-row">
            <span>${escapeHtml(t.desc)} <small style="color:var(--muted);">(${escapeHtml(t.category)})</small></span>
            <strong style="color:${t.type === 'income' ? 'var(--accent)' : 'var(--danger)'};">${t.type === 'income' ? '+' : '-'}${formatIQD(t.amount)}</strong>
          </div>
        `).join('')}
      </div>
    </div>
  `).join('');
}

function checkPaydayCycle() {
  const fund = getActiveFund();
  const chip = document.getElementById('paydayChipText');
  const banner = document.getElementById('paydayBanner');
  const rolloverEl = document.getElementById('paydayRolloverInfo');
  if (!fund.payday || fund.payday <= 0) {
    if (chip) chip.textContent = '';
    if (banner) banner.classList.add('hidden');
    return;
  }
  const range = getPaydayCycleRange(fund.payday);
  if (chip) {
    chip.textContent = range.daysLeft === 0
      ? `اليوم موعد الراتب (${range.nextDateLabel})`
      : `الراتب القادم: ${range.nextDateLabel} (باقي ${range.daysLeft} يوم)`;
  }

  const isNewCycle = fund.lastSalaryCycleKey !== range.cycleKey;
  if (isNewCycle) {
    if (fund.salaryAmount > 0 && banner) {
      const sum = computeFundSummary(fund.id);
      const leftover = sum.balance;
      const totalAfter = Math.max(0, leftover) + fund.salaryAmount;
      const bannerTxt = document.getElementById('paydayBannerText');
      if (bannerTxt) {
        bannerTxt.textContent = `دخلنا دورة راتب جديدة (${range.cycleKey}) — موعد استلام الراتب`;
      }
      if (rolloverEl) {
        rolloverEl.textContent = `المتبقي من الراتب السابق: ${formatIQD(leftover)} · الراتب الجديد: ${formatIQD(fund.salaryAmount)} · الإجمالي بعد الترحيل: ${formatIQD(totalAfter)}`;
      }
      banner.classList.remove('hidden');
    } else {
      fund.lastSalaryCycleKey = range.cycleKey;
      saveState();
      if (banner) banner.classList.add('hidden');
    }
  } else if (banner) {
    banner.classList.add('hidden');
  }
}

window.claimCycleSalary = function (carryOver = true) {
  const fund = getActiveFund();
  if (!fund.payday || !fund.salaryAmount) return;
  const range = getPaydayCycleRange(fund.payday);
  const sum = computeFundSummary(fund.id);
  const leftover = Math.max(0, sum.balance);

  if (fund.lastSalaryCycleKey) {
    archiveAndResetCycle(fund, range.cycleKey);
  }

  if (carryOver && leftover > 0) {
    appState.transactions.unshift({
      id: 'tx_roll_' + Date.now(),
      fundId: fund.id,
      type: 'income',
      amount: leftover,
      paidAmount: 0,
      desc: 'فائض مرحّل من الراتب السابق',
      category: 'دخل وراتب',
      person: '',
      tags: ['#ترحيل'],
      note: 'المتبقي من الدورة السابقة',
      addedBy: fund.member || 'أنا',
      createdAt: new Date().toISOString()
    });
  }

  appState.transactions.unshift({
    id: 'tx_sal_' + (Date.now() + 1),
    fundId: fund.id,
    type: 'income',
    amount: fund.salaryAmount,
    paidAmount: 0,
    desc: `راتب الدورة (${range.cycleKey})`,
    category: 'دخل وراتب',
    person: '',
    tags: ['#راتب'],
    note: '',
    addedBy: fund.member || 'أنا',
    createdAt: new Date().toISOString()
  });

  fund.lastSalaryCycleKey = range.cycleKey;
  saveState();
  window.renderAll();
  showToast(
    carryOver && leftover > 0
      ? `تم استلام الراتب وترحيل ${formatIQD(leftover)} من الدورة السابقة`
      : 'تم أرشفة الدورة السابقة وتسجيل الراتب الجديد'
  );
};

// --- MONTH COMPARISON (#4) ---
function renderMonthComparison() {
  const box = document.getElementById('monthCompareContent');
  if (!box) return;
  const fund = getActiveFund();
  const sum = computeFundSummary(fund.id);
  const archives = (appState.archives || []).filter((a) => a.fundId === fund.id);

  // Also compute previous calendar month from raw transactions if no archive
  const now = new Date();
  const prevMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const pYear = prevMonthDate.getFullYear();
  const pMonth = prevMonthDate.getMonth();
  const prevTx = appState.transactions.filter((t) => {
    if (t.fundId !== fund.id) return false;
    const d = new Date(t.createdAt);
    return d.getFullYear() === pYear && d.getMonth() === pMonth;
  });
  const prevFromTxExp = prevTx.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);

  const prevExpense = archives.length ? archives[0].expense : prevFromTxExp;
  const hasPrev = archives.length > 0 || prevTx.length > 0;

  // Busiest spending day of week in current cycle
  const dayNames = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const dayTotals = [0, 0, 0, 0, 0, 0, 0];
  for (const t of sum.list) {
    if (t.type === 'expense') dayTotals[new Date(t.createdAt).getDay()] += t.amount;
  }
  const maxDayIdx = dayTotals.indexOf(Math.max(...dayTotals));
  const busiestDayHtml = dayTotals[maxDayIdx] > 0
    ? `<div style="font-size:0.8rem; color:var(--muted); margin-top:6px;">أكثر يوم تصرف بي حالياً: <strong style="color:var(--text);">${dayNames[maxDayIdx]}</strong> (${formatIQD(dayTotals[maxDayIdx])})</div>`
    : '';

  if (!hasPrev) {
    box.innerHTML = `<div style="font-size:0.84rem; color:var(--muted);">تظهر المقارنة تلقائياً عند توفر معاملات من الشهر الفات أو أرشفة أول دورة.</div>${busiestDayHtml}`;
    return;
  }

  const diff = sum.expense - prevExpense;
  const pct = prevExpense > 0 ? Math.round((Math.abs(diff) / prevExpense) * 100) : 0;
  const badgeColor = diff <= 0 ? 'var(--accent)' : 'var(--danger)';
  const statusTxt = diff < 0
    ? `وفّرت ${formatIQD(Math.abs(diff))} (${pct}% أقل من الشهر الفات)`
    : (diff > 0 ? `زيادة ${formatIQD(diff)} (${pct}% أكثر من الشهر الفات)` : 'نفس مستوى الصرف تماماً');

  // Category delta when previous month transactions exist
  let catInsightHtml = '';
  if (prevTx.length) {
    const curCats = {};
    const prevCats = {};
    for (const t of sum.list) if (t.type === 'expense') curCats[t.category] = (curCats[t.category] || 0) + t.amount;
    for (const t of prevTx) if (t.type === 'expense') prevCats[t.category] = (prevCats[t.category] || 0) + t.amount;
    let topCat = '';
    let topDelta = 0;
    for (const c of new Set([...Object.keys(curCats), ...Object.keys(prevCats)])) {
      const d = (curCats[c] || 0) - (prevCats[c] || 0);
      if (Math.abs(d) > Math.abs(topDelta)) { topDelta = d; topCat = c; }
    }
    if (topCat && topDelta !== 0) {
      catInsightHtml = `<div style="font-size:0.8rem; color:var(--muted); margin-top:4px;">أبرز تغيّر بالفئات: <strong>${escapeHtml(topCat)}</strong> (${topDelta > 0 ? 'زيادة ' : 'توفير '}${formatIQD(Math.abs(topDelta))})</div>`;
    }
  }

  box.innerHTML = `
    <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-bottom:10px;">
      <div class="stat-box"><span>هذا الشهر</span><strong style="color:var(--text);">${formatIQD(sum.expense)}</strong></div>
      <div class="stat-box"><span>الشهر الفات</span><strong style="color:var(--muted);">${formatIQD(prevExpense)}</strong></div>
    </div>
    <div style="font-size:0.84rem; font-weight:800; color:${badgeColor};">${statusTxt}</div>
    ${catInsightHtml}
    ${busiestDayHtml}
  `;
}

// --- INSTALLMENTS & JAMIYAH TRACKER ---
function renderInstallments() {
  const box = document.getElementById('installmentsList');
  if (!box) return;
  const fund = getActiveFund();
  const list = (appState.installments || []).filter((i) => i.fundId === fund.id);
  if (!list.length) {
    box.innerHTML = '<div style="font-size:0.84rem; color:var(--muted);">لا توجد أقساط أو جمعيات مضافة بعد.</div>';
    return;
  }
  box.innerHTML = list.map((inst) => {
    const done = inst.paidMonths >= inst.totalMonths;
    const pct = inst.totalMonths > 0 ? Math.min(100, Math.round((inst.paidMonths / inst.totalMonths) * 100)) : 0;
    const remMonths = Math.max(0, inst.totalMonths - inst.paidMonths);
    const remAmount = remMonths * inst.monthlyAmount;
    return `
      <div class="installment-item">
        <div class="archive-head">
          <strong>${escapeHtml(inst.name)} (${inst.paidMonths}/${inst.totalMonths} شهر)</strong>
          <div style="display:flex; gap:6px;">
            ${!done ? `<button class="primary-btn" style="padding:4px 10px; font-size:0.74rem;" onclick="payInstallment('${escapeHtml(inst.id)}')">دفع قسط الشهر</button>` : '<span style="font-size:0.76rem; color:var(--accent); font-weight:700;">مكتمل</span>'}
            <button class="icon-btn" style="padding:4px 9px; font-size:0.74rem; color:var(--danger);" onclick="deleteInstallment('${escapeHtml(inst.id)}')">✕</button>
          </div>
        </div>
        <div style="font-size:0.8rem; color:var(--muted); margin:6px 0;">
          القسط الشهري: ${formatIQD(inst.monthlyAmount)} · المتبقي: ${formatIQD(remAmount)} (${remMonths} شهر)
        </div>
        <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
      </div>
    `;
  }).join('');
}

window.createInstallment = function () {
  const name = document.getElementById('instNameInput').value.trim();
  const monthlyAmount = Math.max(0, parseFloat(document.getElementById('instAmountInput').value) || 0);
  const totalMonths = Math.max(1, parseInt(document.getElementById('instMonthsInput').value, 10) || 1);
  const paidMonths = Math.min(totalMonths, Math.max(0, parseInt(document.getElementById('instPaidInput').value, 10) || 0));
  if (!name || monthlyAmount <= 0) { showToast('أدخل اسم القسط والمبلغ الشهري'); return; }
  if (!appState.installments) appState.installments = [];
  appState.installments.push({
    id: 'inst_' + Date.now(),
    fundId: getActiveFund().id,
    name,
    monthlyAmount,
    totalMonths,
    paidMonths
  });
  saveState();
  document.getElementById('instNameInput').value = '';
  document.getElementById('instAmountInput').value = '';
  document.getElementById('instMonthsInput').value = '';
  document.getElementById('instPaidInput').value = '';
  window.closeModal('installmentModal');
  window.renderAll();
  triggerHaptic(12);
  showToast('تمت إضافة القسط بنجاح');
};

window.payInstallment = function (id) {
  const inst = (appState.installments || []).find((i) => i.id === id);
  if (!inst || inst.paidMonths >= inst.totalMonths) return;
  const fund = getActiveFund();
  inst.paidMonths += 1;
  appState.transactions.unshift({
    id: 'tx_inst_' + Date.now(),
    fundId: fund.id,
    type: 'expense',
    amount: inst.monthlyAmount,
    paidAmount: 0,
    desc: `قسط: ${inst.name} (${inst.paidMonths}/${inst.totalMonths})`,
    category: 'فواتير واشتراكات',
    person: '',
    tags: ['#قسط'],
    note: '',
    addedBy: fund.member || 'أنا',
    createdAt: new Date().toISOString()
  });
  saveState();
  window.renderAll();
  triggerHaptic(14);
  showToast(`تم تسجيل دفعة "${inst.name}" (${inst.paidMonths}/${inst.totalMonths})`);
};

window.deleteInstallment = function (id) {
  appState.installments = (appState.installments || []).filter((i) => i.id !== id);
  saveState();
  window.renderAll();
  triggerHaptic(12);
  showToast('تم حذف القسط');
};

// --- SAVINGS GOALS / القاصة (#2) ---
function renderGoals() {
  const box = document.getElementById('goalsList');
  if (!box) return;
  const fund = getActiveFund();
  const goals = (appState.goals || []).filter((g) => g.fundId === fund.id);
  if (!goals.length) {
    box.innerHTML = '<div style="font-size:0.84rem; color:var(--muted);">لا توجد أهداف ادخار بعد — أضف هدفاً وابدأ التوفير.</div>';
    return;
  }
  box.innerHTML = goals.map((g) => {
    const pct = g.target > 0 ? Math.min(100, Math.round(((g.saved || 0) / g.target) * 100)) : 0;
    return `
      <div class="archive-card" style="cursor:default;">
        <div class="archive-head">
          <strong>${escapeHtml(g.name)} (${pct}%)</strong>
          <div style="display:flex; gap:6px;">
            <button class="primary-btn" style="padding:4px 10px; font-size:0.74rem;" onclick="openGoalDeposit('${escapeHtml(g.id)}')">+ إضافة</button>
            <button class="icon-btn" style="padding:4px 9px; font-size:0.74rem; color:var(--danger);" onclick="deleteGoal('${escapeHtml(g.id)}')">✕</button>
          </div>
        </div>
        <div style="font-size:0.8rem; color:var(--muted); margin:6px 0;">${formatIQD(g.saved || 0)} من ${formatIQD(g.target)}</div>
        <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
      </div>
    `;
  }).join('');
}

window.createGoal = function () {
  const name = document.getElementById('goalNameInput').value.trim();
  const target = Math.max(0, parseFloat(document.getElementById('goalTargetInput').value) || 0);
  if (!name || target <= 0) { showToast('أدخل اسم الهدف والمبلغ المطلوب'); return; }
  if (!appState.goals) appState.goals = [];
  appState.goals.unshift({
    id: 'goal_' + Date.now(),
    fundId: getActiveFund().id,
    name,
    target,
    saved: 0,
    createdAt: new Date().toISOString()
  });
  saveState();
  document.getElementById('goalNameInput').value = '';
  document.getElementById('goalTargetInput').value = '';
  window.closeModal('goalModal');
  window.renderAll();
  showToast('تمت إضافة الهدف للقاصة');
};

window.openGoalDeposit = function (id) {
  const g = (appState.goals || []).find((x) => x.id === id);
  if (!g) return;
  document.getElementById('goalAddId').value = id;
  document.getElementById('goalAddTitle').textContent = `إضافة إلى "${g.name}"`;
  document.getElementById('goalAddAmountInput').value = '';
  window.openModal('goalAddModal');
};

window.confirmGoalDeposit = function () {
  const id = document.getElementById('goalAddId').value;
  const amt = Math.max(0, parseFloat(document.getElementById('goalAddAmountInput').value) || 0);
  const g = (appState.goals || []).find((x) => x.id === id);
  if (!g || amt <= 0) { showToast('أدخل مبلغاً صحيحاً'); return; }
  const fund = getActiveFund();
  g.saved = (g.saved || 0) + amt;
  appState.transactions.unshift({
    id: 'tx_goal_' + Date.now(),
    fundId: fund.id,
    type: 'expense',
    amount: amt,
    paidAmount: 0,
    desc: `تحويل للقاصة: ${g.name}`,
    category: 'أخرى',
    person: '',
    tags: ['#قاصة'],
    note: '',
    addedBy: fund.member || 'أنا',
    createdAt: new Date().toISOString()
  });
  saveState();
  window.closeModal('goalAddModal');
  window.renderAll();
  showToast(`تم تحويل ${formatIQD(amt)} إلى القاصة`);
};

window.deleteGoal = function (id) {
  appState.goals = (appState.goals || []).filter((g) => g.id !== id);
  saveState();
  window.renderAll();
  showToast('تم حذف الهدف');
};

// --- RECURRING BILLS REMINDERS (#4) ---
function getCurrentMonthKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

window.openBillsModal = function () {
  renderBillsModalList();
  window.openModal('billsModal');
};

function renderBillsModalList() {
  const box = document.getElementById('billsModalList');
  if (!box) return;
  const fund = getActiveFund();
  const bills = (appState.bills || []).filter((b) => b.fundId === fund.id);
  if (!bills.length) {
    box.innerHTML = '<div style="font-size:0.82rem; color:var(--muted);">لا توجد فواتير ثابتة مضافة لهذا الصندوق.</div>';
    return;
  }
  const totalBills = bills.reduce((s, b) => s + (Number(b.amount) || 0), 0);
  box.innerHTML = `
    <div style="font-size:0.8rem; color:var(--accent); font-weight:800; margin-bottom:8px;">مجموع الفواتير الشهرية الثابتة: ${formatIQD(totalBills)}</div>
    ${bills.map((b) => `
      <div style="display:flex; justify-content:space-between; align-items:center; padding:8px 10px; border:1px solid var(--border); border-radius:10px; margin-bottom:6px; font-size:0.84rem;">
        <div><strong>${escapeHtml(b.name)}</strong> · ${formatIQD(b.amount)} <small style="color:var(--muted);">(يوم ${b.day})</small></div>
        <button class="icon-btn" style="padding:3px 8px; font-size:0.74rem; color:var(--danger);" onclick="deleteBill('${escapeHtml(b.id)}')">✕</button>
      </div>
    `).join('')}
  `;
}

window.createBill = function () {
  const name = document.getElementById('billNameInput').value.trim();
  const amount = Math.max(0, parseFloat(document.getElementById('billAmountInput').value) || 0);
  const day = Math.min(30, Math.max(1, parseInt(document.getElementById('billDayInput').value, 10) || 1));
  if (!name || amount <= 0) { showToast('أدخل اسم الفاتورة والمبلغ'); return; }
  if (!appState.bills) appState.bills = [];
  appState.bills.push({
    id: 'bill_' + Date.now(),
    fundId: getActiveFund().id,
    name,
    amount,
    day,
    lastPaidMonthKey: ''
  });
  saveState();
  document.getElementById('billNameInput').value = '';
  document.getElementById('billAmountInput').value = '';
  document.getElementById('billDayInput').value = '';
  renderBillsModalList();
  window.renderAll();
  showToast('تمت إضافة تذكير الفاتورة');
};

window.deleteBill = function (id) {
  appState.bills = (appState.bills || []).filter((b) => b.id !== id);
  saveState();
  renderBillsModalList();
  window.renderAll();
};

function getDueBillsForActiveFund() {
  const fund = getActiveFund();
  const todayDay = new Date().getDate();
  const mKey = getCurrentMonthKey();
  return (appState.bills || []).filter(
    (b) => b.fundId === fund.id && todayDay >= b.day && b.lastPaidMonthKey !== mKey
  );
}

function checkDueBills() {
  const banner = document.getElementById('dueBillsBanner');
  const txt = document.getElementById('dueBillsText');
  if (!banner || !txt) return;
  const due = getDueBillsForActiveFund();
  if (due.length) {
    const b = due[0];
    txt.textContent = `فاتورة مستحقة: ${b.name} (${formatIQD(b.amount)})`;
    banner.classList.remove('hidden');
    return;
  }
  const fund = getActiveFund();
  const todayDay = new Date().getDate();
  const mKey = getCurrentMonthKey();
  const upcoming = (appState.bills || []).find(
    (b) => b.fundId === fund.id && b.lastPaidMonthKey !== mKey && b.day > todayDay && (b.day - todayDay) <= 3
  );
  if (upcoming) {
    const diff = upcoming.day - todayDay;
    txt.textContent = `تذكير قريب (بعد ${diff === 1 ? 'يوم' : diff + ' أيام'}): ${upcoming.name} (${formatIQD(upcoming.amount)})`;
    banner.classList.remove('hidden');
    return;
  }
  banner.classList.add('hidden');
}

window.payNextDueBill = function () {
  const due = getDueBillsForActiveFund();
  let b = due[0];
  if (!b) {
    const fund = getActiveFund();
    const todayDay = new Date().getDate();
    const mKey = getCurrentMonthKey();
    b = (appState.bills || []).find(
      (x) => x.fundId === fund.id && x.lastPaidMonthKey !== mKey && x.day > todayDay && (x.day - todayDay) <= 3
    );
  }
  if (!b) return;
  const fund = getActiveFund();
  appState.transactions.unshift({
    id: 'tx_bill_' + Date.now(),
    fundId: fund.id,
    type: 'expense',
    amount: b.amount,
    paidAmount: 0,
    desc: b.name,
    category: 'فواتير واشتراكات',
    person: '',
    tags: ['#اشتراك'],
    note: 'فاتورة شهرية ثابتة',
    addedBy: fund.member || 'أنا',
    createdAt: new Date().toISOString()
  });
  b.lastPaidMonthKey = getCurrentMonthKey();
  saveState();
  window.renderAll();
  showToast(`تم تسجيل فاتورة "${b.name}" (${formatIQD(b.amount)})`);
};

window.dismissStorageNotice = function () {
  try { localStorage.setItem('atlas_notice_seen_v1', '1'); } catch {}
  window.closeModal('storageNoticeModal');
};

function renderBudgetBar(fund, list) {
  const wrap = document.getElementById('budgetWrap');
  const label = document.getElementById('budgetLabel');
  const track = document.getElementById('budgetTrack');
  const fill = document.getElementById('budgetFill');
  document.body.classList.remove('mood-warn', 'mood-over');
  if (!fund.budget || fund.budget <= 0) {
    if (wrap) wrap.classList.add('hidden');
    track.classList.add('hidden');
    return;
  }
  if (wrap) wrap.classList.remove('hidden');
  const now = new Date();
  const range = fund.payday > 0 ? getPaydayCycleRange(fund.payday, now) : null;
  const monthExp = list
    .filter((t) => {
      if (t.type !== 'expense') return false;
      const d = new Date(t.createdAt);
      if (range) return d.getTime() >= range.startMs && d.getTime() < range.endMs;
      return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    })
    .reduce((s, t) => s + t.amount, 0);

  const pct = Math.min(100, Math.round((monthExp / fund.budget) * 100));
  const periodTxt = range ? 'صرف هذه الدورة' : 'صرف هذا الشهر';
  label.textContent = `${periodTxt}: ${formatIQD(monthExp)} من ${formatIQD(fund.budget)} (${pct}%)`;
  track.classList.remove('hidden');
  fill.style.width = `${pct}%`;
  fill.classList.remove('warn', 'over');
  if (monthExp >= fund.budget) {
    fill.classList.add('over');
    document.body.classList.add('mood-over');
  } else if (pct >= 80) {
    fill.classList.add('warn');
    document.body.classList.add('mood-warn');
  }
}

function renderCycleReport() {
  const box = document.getElementById('cycleReportContent');
  if (!box) return;
  const fund = getActiveFund();
  const sum = computeFundSummary(fund.id);
  const exps = sum.list.filter((t) => t.type === 'expense');
  if (!exps.length && sum.income === 0) {
    box.innerHTML = '<div style="font-size:0.84rem; color:var(--muted);">سجّل أول دخلك أو مصاريفك ليظهر تقرير الدورة هنا.</div>';
    return;
  }
  const savingsRate = sum.income > 0 ? Math.max(-100, Math.round(((sum.income - sum.expense) / sum.income) * 100)) : 0;
  const byDay = {};
  const byCat = {};
  for (const t of exps) {
    const dayKey = new Date(t.createdAt).toLocaleDateString('ar-IQ', { weekday: 'short', month: 'short', day: 'numeric' });
    byDay[dayKey] = (byDay[dayKey] || 0) + t.amount;
    byCat[t.category] = (byCat[t.category] || 0) + t.amount;
  }
  const topDay = Object.entries(byDay).sort((a, b) => b[1] - a[1])[0];
  const topCat = Object.entries(byCat).sort((a, b) => b[1] - a[1])[0];
  const topCatPct = topCat && sum.expense > 0 ? Math.round((topCat[1] / sum.expense) * 100) : 0;

  const top3 = [...exps].sort((a, b) => b.amount - a.amount).slice(0, 3);
  const denom = sum.income > 0 ? sum.income : sum.expense;
  const denomLabel = sum.income > 0 ? 'من الدخل' : 'من المصاريف';
  const top3Html = top3.length ? `
    <div style="margin-top:12px; padding-top:10px; border-top:1px solid var(--border);">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
        <strong style="font-size:0.84rem;">أعلى 3 مصاريف بالدورة</strong>
        <button type="button" class="icon-btn" style="padding:3px 9px; font-size:0.74rem;" onclick="copyTop3Report()">نسخ التقرير</button>
      </div>
      <div style="display:flex; flex-direction:column; gap:6px;">
        ${top3.map((t, idx) => {
          const sharePct = denom > 0 ? Math.round((t.amount / denom) * 100) : 0;
          return `
            <div class="stats-cycle-top3-row">
              <span><strong>${idx + 1}.</strong> ${escapeHtml(t.desc)} <small style="color:var(--muted);">(${escapeHtml(t.category)})</small></span>
              <span><strong>${formatIQD(t.amount)}</strong> <small style="color:var(--muted);">· ${sharePct}% ${denomLabel}</small></span>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  ` : '';

  box.innerHTML = `
    <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(145px, 1fr)); gap:8px;">
      <div class="stat-box"><span>نسبة التوفير</span><strong style="color:${savingsRate >= 0 ? 'var(--accent)' : 'var(--danger)'}">${savingsRate}%</strong></div>
      <div class="stat-box"><span>أعلى فئة صرف</span><strong>${topCat ? `${escapeHtml(topCat[0])} (${topCatPct}%)` : '—'}</strong></div>
      <div class="stat-box"><span>أكثر يوم صرفاً</span><strong>${topDay ? `${escapeHtml(topDay[0])} · ${formatIQD(topDay[1])}` : '—'}</strong></div>
      <div class="stat-box"><span>عدد المعاملات</span><strong>${sum.list.length}</strong></div>
    </div>
    ${top3Html}
  `;
}

window.copyTop3Report = function () {
  const fund = getActiveFund();
  const sum = computeFundSummary(fund.id);
  const top3 = sum.list.filter((t) => t.type === 'expense').sort((a, b) => b.amount - a.amount).slice(0, 3);
  if (!top3.length) { showToast('لا توجد مصاريف لنسخها'); return; }
  const denom = sum.income > 0 ? sum.income : sum.expense;
  const lines = [
    `تقرير أعلى 3 مصاريف — ${fund.name}:`,
    ...top3.map((t, i) => `${i + 1}. ${t.desc}: ${formatIQD(t.amount)} (${denom > 0 ? Math.round((t.amount / denom) * 100) : 0}%)`),
    `إجمالي المصاريف: ${formatIQD(sum.expense)}`
  ];
  const txt = lines.join('\n');
  if (navigator?.clipboard?.writeText) {
    navigator.clipboard.writeText(txt).then(() => showToast('تم نسخ تقرير أعلى 3 مصاريف')).catch(() => showToast(txt));
  } else {
    showToast('تم تجهيز التقرير');
  }
};

window.toggleMinimalMode = function () {
  document.body.classList.toggle('minimal-mode');
  const isMin = document.body.classList.contains('minimal-mode');
  try { localStorage.setItem('mahfaztak_minimal', isMin ? '1' : '0'); } catch {}
  if (isMin && typeof window.setTabByName === 'function') window.setTabByName('tx');
  triggerHaptic(8);
  showToast(isMin ? 'تم تفعيل الوضع البسيط (آخر 3 معاملات)' : 'تم إرجاع الواجهة الكاملة');
};

window.togglePrivacyMode = function () {
  document.body.classList.toggle('privacy-mode');
  const isPrivate = document.body.classList.contains('privacy-mode');
  try { localStorage.setItem('mahfaztak_privacy', isPrivate ? '1' : '0'); } catch {}
  const btn = document.getElementById('privacyToggleBtn');
  if (btn) {
    btn.innerHTML = isPrivate
      ? '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>'
      : '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>';
  }
  triggerHaptic(8);
  showToast(isPrivate ? 'تم تفعيل وضع الخصوصية' : 'تم إظهار الأرقام');
};

try {
  if (localStorage.getItem('mahfaztak_privacy') === '1') {
    document.body.classList.add('privacy-mode');
  }
  if (localStorage.getItem('mahfaztak_minimal') === '1') {
    document.body.classList.add('minimal-mode');
  }
} catch {}

// --- WHERE DID YOUR SALARY GO? INFOGRAPHIC (#4) ---
function renderSalaryFlow() {
  const box = document.getElementById('salaryFlowContent');
  if (!box) return;
  const fund = getActiveFund();
  const sum = computeFundSummary(fund.id);
  const totalIn = sum.income > 0 ? sum.income : sum.expense;
  if (totalIn <= 0) {
    box.innerHTML = '<div style="font-size:0.84rem; color:var(--muted);">سجّل دخلك أو مصاريفك ليظهر مسار الراتب هنا.</div>';
    return;
  }

  const byCat = {};
  for (const t of sum.list) {
    if (t.type === 'expense') byCat[t.category] = (byCat[t.category] || 0) + t.amount;
  }
  const palette = ['#f43f5e', '#f59e0b', '#3b82f6', '#a855f7', '#ec4899', '#14b8a6', '#64748b'];
  const flows = Object.entries(byCat)
    .sort((a, b) => b[1] - a[1])
    .map(([name, val], idx) => ({
      name,
      val,
      color: palette[idx % palette.length],
      pct: Math.round((val / totalIn) * 100)
    }));

  if (sum.lent > 0) {
    flows.push({ name: 'قروض أعطيتها', val: sum.lent, color: '#0ea5e9', pct: Math.round((sum.lent / totalIn) * 100) });
  }
  const saved = Math.max(0, sum.income - sum.expense - sum.lent);
  if (sum.income > 0 && saved > 0) {
    flows.push({ name: 'المتبقي / التوفير', val: saved, color: '#10b981', pct: Math.round((saved / totalIn) * 100) });
  }

  const barSegs = flows.map((f) => {
    const w = Math.max(2, Math.min(100, (f.val / totalIn) * 100));
    return `<div title="${escapeHtml(f.name)}: ${formatIQD(f.val)}" style="width:${w}%; background:${f.color}; height:100%;"></div>`;
  }).join('');

  const rowsHtml = flows.map((f) => `
    <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; font-size:0.8rem; padding:4px 0;">
      <div style="display:flex; align-items:center; gap:7px; min-width:0;">
        <span style="width:10px; height:10px; border-radius:50%; background:${f.color}; flex-shrink:0;"></span>
        <span style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(f.name)}</span>
      </div>
      <div style="display:flex; align-items:center; gap:8px; flex-shrink:0;">
        <strong>${formatIQD(f.val)}</strong>
        <span style="min-width:34px; text-align:left; color:var(--muted); font-weight:700;">${f.pct}%</span>
      </div>
    </div>
  `).join('');

  box.innerHTML = `
    <div style="font-size:0.78rem; color:var(--muted); margin-bottom:8px;">
      ${sum.income > 0 ? `إجمالي الدخل: <strong style="color:var(--text);">${formatIQD(sum.income)}</strong>` : `إجمالي المصاريف: <strong style="color:var(--text);">${formatIQD(sum.expense)}</strong>`}
    </div>
    <div style="display:flex; height:12px; border-radius:999px; overflow:hidden; background:var(--surface-elevated); margin-bottom:12px; gap:1px;">
      ${barSegs}
    </div>
    <div style="display:flex; flex-direction:column; gap:3px;">
      ${rowsHtml}
    </div>
  `;
}

let lastRenderedBalance = null;
let balanceAnimRaf = null;

function animateBalanceTo(target) {
  const el = document.getElementById('balanceDisplay');
  if (!el) return;
  const card = document.querySelector('.summary-card');
  if (lastRenderedBalance === null || lastRenderedBalance === target || typeof requestAnimationFrame !== 'function') {
    lastRenderedBalance = target;
    el.textContent = formatIQD(target);
    return;
  }
  const from = lastRenderedBalance;
  lastRenderedBalance = target;
  if (card) {
    card.classList.remove('pulse-income', 'pulse-expense');
    card.classList.add(target > from ? 'pulse-income' : 'pulse-expense');
    setTimeout(() => card.classList.remove('pulse-income', 'pulse-expense'), 650);
  }
  if (balanceAnimRaf) cancelAnimationFrame(balanceAnimRaf);
  const start = performance.now ? performance.now() : Date.now();
  const duration = 420;
  const step = (now) => {
    const t = Math.min(1, ((now || Date.now()) - start) / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    el.textContent = formatIQD(Math.round(from + (target - from) * eased));
    if (t < 1) {
      balanceAnimRaf = requestAnimationFrame(step);
    } else {
      el.textContent = formatIQD(target);
      balanceAnimRaf = null;
    }
  };
  balanceAnimRaf = requestAnimationFrame(step);
}

function updateFloatingMicToggleBtn() {
  const btn = document.getElementById('floatingMicToggleBtn');
  if (!btn) return;
  const hidden = document.body.classList.contains('hide-floating-mic');
  btn.textContent = hidden ? 'المايك العائم: مخفي (اضغط للإظهار)' : 'المايك العائم: ظاهر (اضغط للإخفاء)';
}

window.toggleFloatingMic = function () {
  document.body.classList.toggle('hide-floating-mic');
  const hidden = document.body.classList.contains('hide-floating-mic');
  try { localStorage.setItem('mahfaztak_hide_fab', hidden ? '1' : '0'); } catch {}
  updateFloatingMicToggleBtn();
  triggerHaptic(8);
  showToast(hidden ? 'تم إخفاء المايك العائم' : 'تم إظهار المايك العائم');
};

try {
  if (localStorage.getItem('mahfaztak_hide_fab') === '1') {
    document.body.classList.add('hide-floating-mic');
  }
  updateFloatingMicToggleBtn();
} catch {}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  window.addEventListener('scroll', () => {
    const hdr = document.querySelector('.top-header');
    if (hdr) hdr.classList.toggle('scrolled', (window.scrollY || 0) > 16);
  }, { passive: true });
}

// --- FIXED COMMITMENTS & SUBSCRIPTIONS RADAR (#5) ---
function renderCommitmentsRadar() {
  const box = document.getElementById('commitmentsRadarContent');
  if (!box) return;
  const fund = getActiveFund();
  const sum = computeFundSummary(fund.id);
  const mKey = getCurrentMonthKey();

  const bills = (appState.bills || []).filter((b) => b.fundId === fund.id);
  const activeInst = (appState.installments || []).filter((i) => i.fundId === fund.id && i.paidMonths < i.totalMonths);

  if (!bills.length && !activeInst.length) {
    box.innerHTML = '<div style="font-size:0.84rem; color:var(--muted);">أضف فواتيرك الثابتة (مولدة، إنترنت، إيجار) أو أقساطك ليحسب الرادار صافي فلوسك الحرّة تلقائياً.</div>';
    return;
  }

  const billsTotal = bills.reduce((s, b) => s + (Number(b.amount) || 0), 0);
  const paidBills = bills.filter((b) => b.lastPaidMonthKey === mKey).reduce((s, b) => s + (Number(b.amount) || 0), 0);
  const remBills = Math.max(0, billsTotal - paidBills);
  const instTotal = activeInst.reduce((s, i) => s + (Number(i.monthlyAmount) || 0), 0);
  const totalFixed = billsTotal + instTotal;

  const incomeBase = sum.income > 0 ? sum.income : (fund.salaryAmount > 0 ? fund.salaryAmount : 0);
  const ratioPct = incomeBase > 0 ? Math.min(100, Math.round((totalFixed / incomeBase) * 100)) : 0;
  const freeDisposable = incomeBase > 0 ? Math.max(0, incomeBase - totalFixed) : Math.max(0, sum.balance - remBills);
  const barColor = ratioPct >= 70 ? 'over' : (ratioPct >= 45 ? 'warn' : '');

  box.innerHTML = `
    <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(145px, 1fr)); gap:8px; margin-bottom:10px;">
      <div class="stat-box"><span>إجمالي الالتزامات الشهرية</span><strong style="color:var(--warn);">${formatIQD(totalFixed)}</strong></div>
      <div class="stat-box"><span>نسبة من الدخل</span><strong>${incomeBase > 0 ? `${ratioPct}%` : '—'}</strong></div>
      <div class="stat-box"><span>صافي الفلوس الحرّة</span><strong style="color:var(--accent);">${formatIQD(freeDisposable)}</strong></div>
    </div>
    ${incomeBase > 0 ? `<div class="bar-track" style="margin-bottom:8px;"><div class="bar-fill ${barColor}" style="width:${ratioPct}%"></div></div>` : ''}
    <div style="font-size:0.78rem; color:var(--muted); display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px;">
      <span>فواتير: ${formatIQD(billsTotal)} · أقساط: ${formatIQD(instTotal)}</span>
      <span>${remBills > 0 ? `متبقي فواتير هذا الشهر: ${formatIQD(remBills)}` : 'فواتير هذا الشهر مدفوعة بالكامل'}</span>
    </div>
  `;
}

function normalizeDigitsForSearch(str) {
  return String(str || '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/,/g, '')
    .trim();
}

function parseSearchAmountValue(token) {
  const s = normalizeDigitsForSearch(token).toLowerCase();
  const m = s.match(/^(\d+(?:\.\d+)?)\s*(k|الف|ألف|مليون)?$/i);
  if (!m) return null;
  let num = parseFloat(m[1]);
  if (!Number.isFinite(num)) return null;
  const unit = m[2] || '';
  if (unit === 'k' || unit === 'الف' || unit === 'ألف') num *= 1000;
  else if (unit === 'مليون') num *= 1000000;
  return Math.round(num);
}

function parseAmountSearchQuery(rawQuery) {
  const q = normalizeDigitsForSearch(rawQuery).toLowerCase();
  if (!q) return null;

  const rangeMatch = q.match(/^(?:من\s+)?(\d+(?:\.\d+)?\s*(?:k|الف|ألف|مليون)?)\s*(?:-|–|—|الى|إلى)\s*(\d+(?:\.\d+)?\s*(?:k|الف|ألف|مليون)?)$/i);
  if (rangeMatch) {
    const a = parseSearchAmountValue(rangeMatch[1]);
    const b = parseSearchAmountValue(rangeMatch[2]);
    if (a !== null && b !== null) {
      const min = Math.min(a, b);
      const max = Math.max(a, b);
      return { exact: false, test: (amt) => amt >= min && amt <= max };
    }
  }

  const opMatch = q.match(/^(>=|<=|>|<|فوق|اكثر\s+من|أكثر\s+من|اقل\s+من|أقل\s+من|تحت)\s*(\d+(?:\.\d+)?\s*(?:k|الف|ألف|مليون)?)$/i);
  if (opMatch) {
    const op = opMatch[1].replace(/\s+/g, ' ');
    const val = parseSearchAmountValue(opMatch[2]);
    if (val !== null) {
      if (op === '>=') return { exact: false, test: (amt) => amt >= val };
      if (op === '<=') return { exact: false, test: (amt) => amt <= val };
      if (op === '>' || op === 'فوق' || op === 'اكثر من' || op === 'أكثر من') return { exact: false, test: (amt) => amt > val };
      if (op === '<' || op === 'اقل من' || op === 'أقل من' || op === 'تحت') return { exact: false, test: (amt) => amt < val };
    }
  }

  const exactVal = parseSearchAmountValue(q);
  if (exactVal !== null) {
    return { exact: true, test: (amt) => amt === exactVal };
  }

  return null;
}

function getNightDismissKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

window.renderNightReminder = function (hourOverride) {
  const strip = document.getElementById('nightReminderStrip');
  if (!strip) return;
  const setStripVisible = (show) => {
    strip.hidden = !show;
    strip.classList.toggle('hidden', !show);
  };
  const hour = typeof hourOverride === 'number' ? hourOverride : new Date().getHours();
  if (hour < 21) {
    setStripVisible(false);
    return;
  }
  try {
    if (localStorage.getItem('mahfaztak_night_dismissed') === getNightDismissKey()) {
      setStripVisible(false);
      return;
    }
  } catch {}
  const fund = getActiveFund();
  const sum = computeFundSummary(fund.id);
  const todayStr = new Date().toDateString();
  const todayCount = sum.list.filter((t) => new Date(t.createdAt).toDateString() === todayStr).length;
  setStripVisible(todayCount === 0);
};

window.dismissNightReminder = function () {
  try {
    localStorage.setItem('mahfaztak_night_dismissed', getNightDismissKey());
  } catch {}
  const strip = document.getElementById('nightReminderStrip');
  if (strip) {
    strip.hidden = true;
    strip.classList.add('hidden');
  }
};

window.startVoiceFromNightReminder = function () {
  window.dismissNightReminder();
  if (typeof window.toggleVoiceInput === 'function') {
    window.toggleVoiceInput();
  } else {
    const btn = document.getElementById('micBtn') || document.getElementById('bnavMicBtn');
    if (btn) btn.click();
  }
};

window.renderAll = function () {
  populateCategorySelects();
  renderFundSelector();
  renderQuickPins();
  renderQuickNotes();
  checkPaydayCycle();
  const fund = getActiveFund();
  const sum = computeFundSummary(fund.id);
  document.getElementById('fundSubtitle').textContent = `رصيد "${fund.name}"`;
  animateBalanceTo(sum.balance);
  document.getElementById('incomeTotal').textContent = formatIQD(sum.income);
  document.getElementById('expenseTotal').textContent = formatIQD(sum.expense);
  document.getElementById('lentTotal').textContent = formatIQD(sum.lent);
  document.getElementById('borrowedTotal').textContent = formatIQD(sum.borrowed);
  renderBudgetBar(fund, sum.list);
  renderCycleReport();
  renderSalaryFlow();
  renderCommitmentsRadar();
  renderMonthComparison();
  renderInstallments();
  renderGoals();
  renderArchives();
  checkDueBills();

  const todayStr = new Date().toDateString();
  const todaySpent = sum.list
    .filter((t) => t.type === 'expense' && new Date(t.createdAt).toDateString() === todayStr)
    .reduce((s, t) => s + t.amount, 0);
  const todaySpentEl = document.getElementById('todaySpentPulse');
  if (todaySpentEl) todaySpentEl.textContent = formatIQD(todaySpent);

  const ccStrip = document.getElementById('cashCardSplitStrip');
  if (ccStrip) {
    if (sum.hasCardActivity) {
      ccStrip.hidden = false;
      ccStrip.classList.remove('hidden');
      ccStrip.innerHTML = `<button type="button" class="cash-card-chip-btn" onclick="jumpToMethodFilter('cash')" title="تصفية معاملات الكاش">كاش: <strong>${formatIQD(sum.cashBalance)}</strong></button><span class="cash-card-dot">·</span><button type="button" class="cash-card-chip-btn" onclick="jumpToMethodFilter('card')" title="تصفية معاملات البطاقة">بطاقة: <strong>${formatIQD(sum.cardBalance)}</strong></button>`;
    } else {
      ccStrip.hidden = true;
      ccStrip.classList.add('hidden');
      ccStrip.innerHTML = '';
    }
  }
  renderNightReminder();

  const todayLimitEl = document.getElementById('todayLimitPulse');
  const dailyEl = document.getElementById('dailyAllowanceText');
  if (dailyEl) {
    if (fund.payday > 0) {
      const range = getPaydayCycleRange(fund.payday);
      const days = Math.max(1, range.daysLeft);
      dailyEl.classList.remove('hidden', 'warn');
      if (sum.balance > 0) {
        const perDay = Math.floor(sum.balance / days);
        dailyEl.textContent = `المتاح للصرف يومياً: ${formatIQD(perDay)} حتى يوم الراتب`;
        if (todayLimitEl) todayLimitEl.innerHTML = `المتاح لليوم: <strong style="color:var(--accent);">${formatIQD(perDay)}</strong>`;
      } else {
        dailyEl.classList.add('warn');
        dailyEl.textContent = 'الرصيد منخفض — انتبه للصرف حتى يوم الراتب';
        if (todayLimitEl) todayLimitEl.innerHTML = `المتاح لليوم: <strong style="color:var(--danger);">0 د.ع</strong>`;
      }
    } else {
      dailyEl.classList.add('hidden');
      if (todayLimitEl) todayLimitEl.innerHTML = `الصافي: <strong>${formatIQD(sum.balance)}</strong>`;
    }
  }

  const debtsCount = sum.list.filter((t) => (t.type === 'lent' || t.type === 'borrowed') && t.amount > (t.paidAmount || 0)).length;
  document.getElementById('cnt-tx').textContent = sum.list.length;
  document.getElementById('cnt-debts').textContent = debtsCount;

  window.renderTransactions();
  renderDebts();
  renderStats();
  renderFunds();
};

window.addQuickAmount = function (delta) {
  const el = document.getElementById('revAmount');
  if (!el) return;
  const cur = evaluateAmountInput(el.value, revThousandsMode);
  const next = cur + delta;
  el.value = revThousandsMode && next >= 1000 && next % 1000 === 0 && (next / 1000) < 1000
    ? String(next / 1000)
    : String(next);
  window.updateRevAmountHint();
};

window.setTabByName = function (tab) {
  const tabOrder = ['tx', 'debts', 'stats', 'funds'];
  const idx = tabOrder.indexOf(tab);
  const topBtns = document.querySelectorAll('.tabs-bar .tab-btn');
  topBtns.forEach((b, i) => b.classList.toggle('active', i === idx));
  document.querySelectorAll('#mobileBottomNav .bnav-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tab);
  });
  tabOrder.forEach((t) => {
    document.getElementById(`tab-${t}`).classList.toggle('hidden', t !== tab);
  });
};

window.setTab = function (tab, btn) {
  window.setTabByName(tab);
  if (btn) {
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
  }
};

window.openModal = function (id) {
  const m = document.getElementById(id);
  if (m) m.classList.remove('hidden');
  syncFloatingMicVisibility();
};
window.closeModal = function (id) {
  const m = document.getElementById(id);
  if (m) m.classList.add('hidden');
  syncFloatingMicVisibility();
};

window.toggleTheme = function () {
  document.body.classList.toggle('light');
  const isLight = document.body.classList.contains('light');
  const btn = document.getElementById('themeToggleBtn');
  if (btn) {
    btn.innerHTML = isLight
      ? '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>'
      : '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"></path></svg>';
  }
};

// --- BACKUP & EXPORT ---
window.exportJsonBackup = function () {
  const blob = new Blob([JSON.stringify(appState, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `atlas-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  showToast('تم تحميل النسخة الاحتياطية');
};

window.importJsonBackup = function (e) {
  const file = e.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result);
      if (Array.isArray(data.funds) && Array.isArray(data.transactions)) {
        if (!Array.isArray(data.customCategories)) data.customCategories = [];
        data.funds.forEach((f) => {
          if (!f.categoryBudgets || typeof f.categoryBudgets !== 'object') f.categoryBudgets = {};
        });
        appState = data;
        saveState();
        renderAll();
        showToast('تم استيراد البيانات بنجاح');
      }
    } catch {
      showToast('ملف غير صالح');
    }
  };
  reader.readAsText(file);
};

window.exportCsv = function () {
  const fund = getActiveFund();
  const typeMap = { expense: 'مصروف', income: 'دخل', lent: 'قرض لك', borrowed: 'دين عليك' };
  const rows = [['التاريخ', 'النوع', 'المبلغ (د.ع)', 'الوصف', 'الفئة', 'الشخص', 'الملاحظة']];
  for (const t of appState.transactions.filter((x) => x.fundId === fund.id)) {
    const dt = new Date(t.createdAt).toLocaleString('ar-IQ');
    rows.push([dt, typeMap[t.type] || t.type, t.amount, t.desc, t.category, t.person || '', t.note || '']);
  }
  const csv = '\uFEFF' + rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `mahfaztak-${fund.name}.csv`;
  a.click();
  showToast('تم تصدير ملف Excel (CSV)');
};

window.exportPdfStatement = function () {
  const fund = getActiveFund();
  const sum = computeFundSummary(fund.id);
  const typeMap = { expense: 'مصروف', income: 'دخل', lent: 'قرض لك', borrowed: 'دين عليك' };
  const rowsHtml = sum.list.map((t) => {
    const dt = new Date(t.createdAt).toLocaleDateString('ar-IQ');
    const sign = t.type === 'income' ? '+' : '-';
    return `<tr>
      <td>${escapeHtml(dt)}</td>
      <td>${escapeHtml(typeMap[t.type] || t.type)}</td>
      <td>${escapeHtml(t.desc)}</td>
      <td>${escapeHtml(t.category)}</td>
      <td style="font-weight:700; color:${t.type === 'income' ? '#059669' : '#111827'};">${sign}${Number(t.amount).toLocaleString('en-US')} د.ع</td>
    </tr>`;
  }).join('');

  const html = `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><title>كشف حساب - ${escapeHtml(fund.name)}</title>
  <style>
    body { font-family: 'Cairo', Tahoma, Arial, sans-serif; padding: 28px; color: #111827; background: #fff; }
    .hdr { display:flex; justify-content:space-between; align-items:center; border-bottom:2px solid #10b981; padding-bottom:12px; margin-bottom:18px; }
    h1 { margin:0; font-size:22px; }
    .meta { color:#6b7280; font-size:13px; }
    .cards { display:grid; grid-template-columns:repeat(4,1fr); gap:10px; margin-bottom:18px; }
    .card { border:1px solid #e5e7eb; border-radius:10px; padding:10px 12px; }
    .card span { display:block; font-size:12px; color:#6b7280; }
    .card strong { font-size:16px; }
    table { width:100%; border-collapse:collapse; font-size:13px; }
    th, td { border:1px solid #e5e7eb; padding:8px 10px; text-align:right; }
    th { background:#f3f4f6; font-weight:700; }
    .foot { margin-top:20px; text-align:center; font-size:12px; color:#6b7280; }
    @media print { body { padding: 12px; } }
  </style></head><body>
  <div class="hdr">
    <div><h1>محفظتك — كشف حساب (${escapeHtml(fund.name)})</h1><div class="meta">تاريخ الإصدار: ${new Date().toLocaleDateString('ar-IQ')}</div></div>
    <div class="meta">عدد المعاملات: ${sum.list.length}</div>
  </div>
  <div class="cards">
    <div class="card"><span>الرصيد المتاح</span><strong>${formatIQD(sum.balance)}</strong></div>
    <div class="card"><span>إجمالي الدخل</span><strong style="color:#059669;">${formatIQD(sum.income)}</strong></div>
    <div class="card"><span>إجمالي المصاريف</span><strong style="color:#dc2626;">${formatIQD(sum.expense)}</strong></div>
    <div class="card"><span>صافي الديون</span><strong>${formatIQD(sum.lent - sum.borrowed)}</strong></div>
  </div>
  <table><thead><tr><th>التاريخ</th><th>النوع</th><th>الوصف</th><th>الفئة</th><th>المبلغ</th></tr></thead>
  <tbody>${rowsHtml || '<tr><td colspan="5" style="text-align:center;">لا توجد معاملات</td></tr>'}</tbody></table>
  <div class="foot">تم إنشاء الكشف بواسطة تطبيق محفظتك — فكرة وتطوير: مصطفى محمد</div>
  <script>window.onload = function(){ setTimeout(function(){ window.print(); }, 250); };<\/script>
  </body></html>`;

  const w = window.open('', '_blank');
  if (!w) {
    showToast('اسمح بفتح النوافذ المنبثقة لحفظ كشف PDF');
    return;
  }
  w.document.open();
  w.document.write(html);
  w.document.close();
};

// Check shared ?fund= link
try {
  const sharedParam = new URLSearchParams(window.location.search).get('fund');
  if (sharedParam) {
    const bin = atob(sharedParam);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const decoded = JSON.parse(new TextDecoder().decode(bytes));
    if (decoded.fund && Array.isArray(decoded.transactions)) {
      if (!appState.funds.some((f) => f.id === decoded.fund.id)) {
        appState.funds.push({ ...decoded.fund, budget: Number(decoded.fund.budget) || 0 });
      }
      for (const tx of decoded.transactions) {
        if (!appState.transactions.some((x) => x.id === tx.id)) {
          appState.transactions.push(tx);
        }
      }
      appState.activeFundId = decoded.fund.id;
      saveState();
      history.replaceState(null, '', window.location.pathname);
    }
  }
} catch {}

// --- SHARE STATEMENT AS PNG IMAGE ---
let lastStatementDataUrl = '';

window.openShareStatementImage = async function () {
  const fund = getActiveFund();
  const sum = computeFundSummary(fund.id);
  if (!sum.list.length) {
    showToast('أضف معاملة واحدة على الأقل لتوليد الصورة');
    return;
  }
  if (document.fonts && document.fonts.ready) {
    try { await document.fonts.ready; } catch {}
  }

  const items = sum.list.slice(0, 25);
  const W = 1080;
  const headerH = 330;
  const rowH = 88;
  const footerH = 100;
  const H = Math.max(760, headerH + items.length * rowH + footerH);

  const canvas = document.getElementById('statementCanvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // Background
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#070b14');
  bg.addColorStop(1, '#0f172a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Outer border
  ctx.strokeStyle = 'rgba(16, 185, 129, 0.45)';
  ctx.lineWidth = 4;
  ctx.strokeRect(24, 24, W - 48, H - 48);

  // Header
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#10b981';
  ctx.font = "800 38px 'Cairo', sans-serif";
  ctx.fillText(`محفظتك · ${fund.name}`, W - 64, 92);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#94a3b8';
  ctx.font = "600 24px 'Cairo', sans-serif";
  ctx.fillText(new Date().toLocaleDateString('ar-IQ', { year: 'numeric', month: 'short', day: 'numeric' }), 64, 92);

  // Summary card
  ctx.fillStyle = 'rgba(24, 35, 58, 0.9)';
  ctx.fillRect(56, 126, W - 112, 165);
  ctx.strokeStyle = 'rgba(16, 185, 129, 0.35)';
  ctx.lineWidth = 2;
  ctx.strokeRect(56, 126, W - 112, 165);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#94a3b8';
  ctx.font = "700 24px 'Cairo', sans-serif";
  ctx.fillText('الرصيد الحالي', W - 88, 170);

  ctx.fillStyle = '#10b981';
  ctx.font = "900 46px 'Cairo', sans-serif";
  ctx.fillText(formatIQD(sum.balance), W - 88, 224);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#f8fafc';
  ctx.font = "700 24px 'Cairo', sans-serif";
  ctx.fillText(`الدخل: ${formatIQD(sum.income)}`, 88, 180);
  ctx.fillStyle = '#fb7185';
  ctx.fillText(`المصاريف: ${formatIQD(sum.expense)}`, 88, 224);
  if (sum.lent > 0 || sum.borrowed > 0) {
    ctx.fillStyle = '#38bdf8';
    ctx.fillText(`لك: ${formatIQD(sum.lent)} | عليك: ${formatIQD(sum.borrowed)}`, 88, 266);
  }

  // Rows
  let y = headerH;
  items.forEach((t, idx) => {
    ctx.fillStyle = idx % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(255,255,255,0.015)';
    ctx.fillRect(56, y, W - 112, rowH - 10);

    const sign = t.type === 'income' ? '+' : (t.type === 'expense' ? '-' : '');
    const color = t.type === 'income' ? '#10b981' : (t.type === 'expense' ? '#fb7185' : '#38bdf8');
    const dt = new Date(t.createdAt).toLocaleDateString('ar-IQ', { month: 'short', day: 'numeric' });

    ctx.textAlign = 'right';
    ctx.fillStyle = '#f8fafc';
    ctx.font = "700 26px 'Cairo', sans-serif";
    const title = t.person ? `${t.desc} (${t.person})` : t.desc;
    ctx.fillText(title.slice(0, 36), W - 84, y + 32);

    ctx.fillStyle = '#94a3b8';
    ctx.font = "600 19px 'Cairo', sans-serif";
    ctx.fillText(`${t.category} · ${dt}`, W - 84, y + 62);

    ctx.textAlign = 'left';
    ctx.fillStyle = color;
    ctx.font = "800 27px 'Cairo', sans-serif";
    ctx.fillText(`${sign}${formatIQD(t.amount)}`, 84, y + 46);

    y += rowH;
  });

  // Footer
  ctx.textAlign = 'center';
  ctx.fillStyle = '#64748b';
  ctx.font = "600 22px 'Cairo', sans-serif";
  const extra = sum.list.length > 25 ? ` · وعرض أحدث 25 من أصل ${sum.list.length} معاملة` : '';
  ctx.fillText(`محفظتك: تتبّع المصاريف والديون${extra}`, W / 2, H - 46);

  lastStatementDataUrl = canvas.toDataURL('image/png');
  document.getElementById('statementPreviewImg').src = lastStatementDataUrl;
  document.getElementById('statementDownloadLink').href = lastStatementDataUrl;
  document.getElementById('statementDownloadLink').download = `mahfaztak-${fund.name}-${new Date().toISOString().slice(0, 10)}.png`;
  window.openModal('shareImageModal');
};

window.shareGeneratedStatement = async function () {
  if (!lastStatementDataUrl) return;
  try {
    const res = await fetch(lastStatementDataUrl);
    const blob = await res.blob();
    const file = new File([blob], 'mahfaztak-statement.png', { type: 'image/png' });
    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ title: 'كشف المصاريف - محفظتك', files: [file] });
      return;
    }
  } catch {}
  document.getElementById('statementDownloadLink').click();
  showToast('تم حفظ الصورة للمشاركة');
};

window.createLiveSharedFund = async function () {
  const name = (document.getElementById('sharedFundNameInput')?.value || '').trim();
  const budget = Math.max(0, parseFloat(document.getElementById('sharedFundBudgetInput')?.value) || 0);
  if (!name) { showToast('أدخل اسم الصندوق المشترك'); return; }
  if (typeof window.cloudCreateSharedFund !== 'function') {
    showToast('المزامنة السحابية غير متوفرة');
    return;
  }
  const shareId = await window.cloudCreateSharedFund(name, budget);
  if (!shareId) return;
  appState.funds.push({
    id: shareId,
    name: `${name} (مشترك)`,
    member: 'أنا',
    budget,
    payday: 0,
    salaryAmount: 0,
    autoAddSalary: false,
    lastSalaryCycleKey: '',
    isShared: true
  });
  appState.activeFundId = shareId;
  saveState(true);
  if (typeof window.cloudWatchSharedFunds === 'function') {
    window.cloudWatchSharedFunds(window.__getSharedFundIds());
  }
  window.renderAll();
  const inviteEl = document.getElementById('sharedFundInviteOut');
  if (inviteEl) {
    const inviteUrl = `${window.location.origin}${window.location.pathname}?join=${encodeURIComponent(shareId)}`;
    inviteEl.innerHTML = `كود الدعوة: <strong>${escapeHtml(shareId)}</strong><br><button class="icon-btn" style="margin-top:8px;" onclick="copySharedInviteLink('${escapeHtml(shareId)}')">نسخ رابط الدعوة</button>`;
    inviteEl.classList.remove('hidden');
  }
  document.getElementById('sharedFundNameInput').value = '';
  document.getElementById('sharedFundBudgetInput').value = '';
  triggerHaptic(14);
  showToast('تم إنشاء الصندوق المشترك الحي');
};

window.joinLiveSharedFund = async function () {
  const code = (document.getElementById('sharedFundJoinInput')?.value || '').trim();
  if (!code) { showToast('أدخل كود الدعوة أولاً'); return; }
  if (typeof window.cloudJoinSharedFund !== 'function') {
    showToast('المزامنة السحابية غير متوفرة');
    return;
  }
  const data = await window.cloudJoinSharedFund(code);
  if (!data) { showToast('تعذر الانضمام — تأكد من الكود وتسجيل الدخول'); return; }
  if (!appState.funds.some((f) => f.id === data.id)) {
    appState.funds.push({
      id: data.id,
      name: `${data.name || 'صندوق مشترك'} (مشترك)`,
      member: 'أنا',
      budget: Number(data.budget) || 0,
      payday: 0,
      salaryAmount: 0,
      autoAddSalary: false,
      lastSalaryCycleKey: '',
      isShared: true
    });
  }
  if (Array.isArray(data.transactions)) {
    const others = appState.transactions.filter((t) => t.fundId !== data.id);
    appState.transactions = [...data.transactions, ...others];
  }
  appState.activeFundId = data.id;
  saveState(true);
  if (typeof window.cloudWatchSharedFunds === 'function') {
    window.cloudWatchSharedFunds(window.__getSharedFundIds());
  }
  window.closeModal('sharedFundModal');
  window.renderAll();
  triggerHaptic(14);
  showToast(`تم الانضمام إلى "${data.name || 'الصندوق المشترك'}"`);
};

window.copySharedInviteLink = async function (shareId) {
  const inviteUrl = `${window.location.origin}${window.location.pathname}?join=${encodeURIComponent(shareId)}`;
  await copyTextSafe(inviteUrl);
  showToast('تم نسخ رابط الدعوة للمشاركة');
};

window.copyQuickMicLink = async function () {
  const micUrl = `${window.location.origin}${window.location.pathname}?mic=1`;
  await copyTextSafe(micUrl);
  showToast('تم نسخ رابط المايك السريع — أضفه للشاشة الرئيسية');
};

let skipTxDraftRestore = false;
try {
  const urlParams = new URLSearchParams(window.location.search);
  const joinParam = urlParams.get('join');
  if (joinParam) {
    skipTxDraftRestore = true;
    const inp = document.getElementById('sharedFundJoinInput');
    if (inp) inp.value = joinParam;
    window.openModal('sharedFundModal');
    window.history.replaceState({}, '', window.location.pathname);
  }
  const sharedText = urlParams.get('shared_text') || urlParams.get('title');
  if (sharedText) {
    skipTxDraftRestore = true;
    const inp = document.getElementById('smartTextInput');
    if (inp) inp.value = sharedText.trim();
    window.history.replaceState({}, '', window.location.pathname);
    setTimeout(() => window.parseAndReview(), 150);
  }
  if (urlParams.get('mic') === '1') {
    skipTxDraftRestore = true;
    window.history.replaceState({}, '', window.location.pathname);
    setTimeout(() => {
      if (typeof window.toggleVoiceInput === 'function') window.toggleVoiceInput();
    }, 250);
  }
} catch {}

updateTtsMuteBtn();
const whisperChkInit = document.getElementById('whisperBoostToggle');
if (whisperChkInit) whisperChkInit.checked = !!whisperBoostMode;
populateCategorySelects();
window.renderAll();
bindTxDraftListeners();
if (!skipTxDraftRestore) restoreTxDraftIfAny();

if ('serviceWorker' in navigator && navigator.serviceWorker) {
  let swReloading = false;
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || swReloading) return;
    swReloading = true;
    window.location.reload();
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then((reg) => {
      try { reg.update(); } catch {}
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          try { reg.update(); } catch {}
        }
      });
    }).catch(() => {});
  });
}
