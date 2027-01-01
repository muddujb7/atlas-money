'use strict';

const STORAGE_KEY = 'atlas_money_v1';

const CURRENCY_SYMBOLS = {
  IQD: 'د.ع',
  USD: '$',
  EUR: '€',
  SAR: 'ر.س'
};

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
let currentTab = 'tx';
let recognition = null;
let isListening = false;

function defaultState() {
  return {
    activeFundId: 'f_home',
    funds: [
      { id: 'f_home', name: 'مصاريف البيت', currency: 'IQD', member: 'أنا' },
      { id: 'f_work', name: 'العمل', currency: 'USD', member: 'أنا' }
    ],
    transactions: []
  };
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.funds) && parsed.funds.length) return parsed;
    }
  } catch {}
  return defaultState();
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(appState));
  } catch {}
}

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 1800);
}

function getActiveFund() {
  return appState.funds.find((f) => f.id === appState.activeFundId) || appState.funds[0];
}

function formatMoney(num, currencyCode) {
  const sym = CURRENCY_SYMBOLS[currencyCode] || currencyCode;
  const val = Number(num) || 0;
  return `${val.toLocaleString('en-US', { maximumFractionDigits: 2 })} ${sym}`;
}

// --- IRAQI & ARABIC SMART VOICE/TEXT PARSER ---
function normalizeArabic(s) {
  return String(s ?? '')
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .trim();
}

const WORD_NUMS = {
  'واحد': 1, 'واحده': 1, 'اثنين': 2, 'ثنين': 2, 'ثلاثه': 3, 'ثلاث': 3, 'تلاثه': 3,
  'اربعه': 4, 'اربع': 4, 'خمسه': 5, 'خمس': 5, 'سته': 6, 'ست': 6,
  'سبعه': 7, 'سبع': 7, 'ثمانيه': 8, 'ثمان': 8, 'تسعه': 9, 'تسع': 9,
  'عشره': 10, 'عشر': 10, 'احدعش': 11, 'اثنعش': 12, 'خمستعش': 15, 'خمسطعش': 15,
  'عشرين': 20, 'ثلاثين': 30, 'اربعين': 40, 'خمسين': 50, 'ستين': 60,
  'سبعين': 70, 'ثمانين': 80, 'تسعين': 90, 'ميه': 100, 'مائه': 100, 'ميتين': 200
};

function extractAmountFromText(raw) {
  const norm = normalizeArabic(raw).toLowerCase();

  // Special Iraqi fractions
  if (/مليون\s+ونص/.test(norm)) return 1500000;
  if (/نص\s+مليون/.test(norm)) return 500000;
  if (/ربع\s+مليون/.test(norm)) return 250000;
  if (/مليون/.test(norm)) {
    const mDigit = norm.match(/(\d+(?:\.\d+)?)\s*مليون/);
    if (mDigit) return Number(mDigit[1]) * 1000000;
    return 1000000;
  }

  // Numeric + الف / الاف / k (avoid \b on Arabic chars)
  const numK = norm.match(/(\d+(?:[.,]\d+)?)\s*(?:الف|الاف|k)(?:\s|$)/);
  if (numK) {
    const base = parseFloat(numK[1].replace(',', '.'));
    const half = /ونص/.test(norm) ? 500 : 0;
    return base * 1000 + half;
  }

  // Spoken word + الف (e.g. "بأربعة آلاف", "عشرين الف", "خمسة وعشرين الف")
  if (/الفين/.test(norm)) return 2000;
  const wordMatches = norm.match(/(?:^|\s|ب)([ا-ي]+)(?:\s+و\s*([ا-ي]+))?\s*(?:الف|الاف)(?:\s|$)/);
  if (wordMatches) {
    const w1 = WORD_NUMS[wordMatches[1]] || 0;
    const w2 = wordMatches[2] ? (WORD_NUMS[wordMatches[2]] || 0) : 0;
    const sum = w1 + w2;
    if (sum > 0) return sum * 1000;
  }
  if (/(?:^|\s)الف(?:\s|$)/.test(norm)) return /ونص/.test(norm) ? 1500 : 1000;

  // Plain numbers
  const plainNum = norm.match(/(\d+(?:[.,]\d+)?)/);
  if (plainNum) return parseFloat(plainNum[1].replace(',', '.'));

  // Standalone spoken word (e.g. "بعشرة" / "بخمسة")
  for (const [w, val] of Object.entries(WORD_NUMS)) {
    if (new RegExp(`(?:^|\\s|ب)${w}(?:\\s|$)`).test(norm)) {
      return val <= 100 ? val * 1000 : val;
    }
  }
  return 0;
}

function suggestCategory(desc, type) {
  const n = normalizeArabic(desc).toLowerCase();
  if (type === 'lent' || type === 'borrowed') return 'ديون وتسويات';
  if (type === 'income') return 'دخل وراتب';
  if (/شاورما|مطعم|غداء|عشاء|ريوك|فطور|قهوه|كوفي|صمون|خبز|سمك|دجاج|حلويات|بقاله|مسواك|عصير|shawarma|food|coffee|lunch/.test(n)) return 'طعام ومشروبات';
  if (/بنزين|تكسي|تاكسي|كيا|نقل|سياره|كراج|غسل|صيانه|fuel|taxi|uber/.test(n)) return 'نقل ومواصلات';
  if (/كارت|رصيد|اسيا|زين|كورك|انترنت|نت|كهرباء|مولده|ايجار|ماء|فاتوره/.test(n)) return 'فواتير واشتراكات';
  if (/دواء|صيدليه|دكتور|عياده|مستشفى|تحليل|علاج/.test(n)) return 'صحة وعلاج';
  if (/سفر|فندق|تذكره|سينما|ملعب|كوفي/.test(n)) return 'سفر وترفيه';
  if (/ملابس|حذاء|عطر|حلاقه|تسوق|مول|هاتف|موبايل/.test(n)) return 'تسوق وشخصي';
  return 'أخرى';
}

function parseSmartSentence(rawText) {
  const raw = String(rawText ?? '').trim();
  const norm = normalizeArabic(raw).toLowerCase();

  let type = 'expense';
  if (/اقترضت|تداينت|استلفت|دين\s+من/.test(norm)) type = 'borrowed';
  else if (/قرضت|داينت|سلفت|ادينت\s+ل/.test(norm)) type = 'lent';
  else if (/راتب|استلمت|اجاني|دخل|مكافاه|ارباح|حواله|قبضت|salary|income/.test(norm)) type = 'income';

  const amount = extractAmountFromText(raw);

  // Extract person for debts
  let person = '';
  if (type === 'lent' || type === 'borrowed') {
    const pMatch = norm.match(/(?:تداينت\s+من|اقترضت\s+من|استلفت\s+من|قرضت|داينت|سلفت)\s+([^\d\s]+)/);
    if (pMatch && !WORD_NUMS[pMatch[1]] && !['الف', 'الاف', 'مليون', 'دينار', 'دولار'].includes(pMatch[1])) {
      person = pMatch[1].trim();
    }
  }

  // Clean description by removing amount tokens
  const amountWords = Object.keys(WORD_NUMS).map((w) => `ب?${w}`).join('|');
  let desc = normalizeArabic(raw)
    .replace(/\d+(?:[.,]\d+)?\s*(?:الف|الاف|مليون|دينار|دولار|k)?/gi, '')
    .replace(new RegExp(`(?:^|\\s)(?:${amountWords}|الاف|الف|الفين|ونص|ربع|نص|مليون|دينار|دولار)(?=\\s|$)`, 'gi'), ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!desc) desc = type === 'income' ? 'دخل جديد' : (type === 'expense' ? 'مصروف' : (person ? `دين (${person})` : 'دين'));

  const category = suggestCategory(desc, type);
  return { type, amount, desc, category, person };
}

// --- VOICE RECOGNITION (ar-IQ) ---
window.toggleVoiceInput = function () {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    showToast('متصفحك لا يدعم الميكروفون — اكتب النص مباشرة بالمربع');
    return;
  }
  if (isListening && recognition) {
    recognition.stop();
    return;
  }
  recognition = new SR();
  recognition.lang = 'ar-IQ';
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;

  const btn = document.getElementById('micBtn');
  const statusEl = document.getElementById('voiceStatus');
  isListening = true;
  btn.classList.add('listening');
  document.getElementById('micLabel').textContent = 'استماع...';
  statusEl.classList.remove('hidden');

  recognition.onresult = (event) => {
    const transcript = event.results?.[0]?.[0]?.transcript || '';
    if (transcript) {
      document.getElementById('smartTextInput').value = transcript;
      window.parseAndReview();
    }
  };
  recognition.onerror = () => {
    showToast('تعذر التقاط الصوت — تأكد من إذن الميكروفون');
  };
  recognition.onend = () => {
    isListening = false;
    btn.classList.remove('listening');
    document.getElementById('micLabel').textContent = 'تكلّم';
    statusEl.classList.add('hidden');
  };
  recognition.start();
};

// --- REVIEW & SAVE ---
function populateCategorySelects() {
  const revCat = document.getElementById('revCat');
  const filterCat = document.getElementById('txCatFilter');
  if (revCat) {
    revCat.innerHTML = CATEGORIES.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
  }
  if (filterCat) {
    filterCat.innerHTML = `<option value="all">كل الفئات</option>` + CATEGORIES.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
  }
}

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
  document.getElementById('revType').value = parsed.type;
  document.getElementById('revAmount').value = parsed.amount || '';
  document.getElementById('revDesc').value = parsed.desc;
  document.getElementById('revCat').value = parsed.category;
  document.getElementById('revPerson').value = parsed.person || '';
  document.getElementById('revTags').value = '';
  document.getElementById('revNote').value = '';
  window.toggleReviewPerson();
  document.getElementById('reviewBox').classList.remove('hidden');
};

window.openManualEntry = function () {
  document.getElementById('revType').value = 'expense';
  document.getElementById('revAmount').value = '';
  document.getElementById('revDesc').value = '';
  document.getElementById('revCat').value = CATEGORIES[0];
  document.getElementById('revPerson').value = '';
  document.getElementById('revTags').value = '';
  document.getElementById('revNote').value = '';
  window.toggleReviewPerson();
  document.getElementById('reviewBox').classList.remove('hidden');
};

window.closeReviewBox = function () {
  document.getElementById('reviewBox').classList.add('hidden');
};

window.saveReviewedEntry = function () {
  const fund = getActiveFund();
  const type = document.getElementById('revType').value;
  const amount = parseFloat(document.getElementById('revAmount').value);
  const desc = document.getElementById('revDesc').value.trim() || 'معاملة';
  const category = document.getElementById('revCat').value;
  const person = document.getElementById('revPerson').value.trim();
  const tagsRaw = document.getElementById('revTags').value.trim();
  const tags = tagsRaw ? tagsRaw.split(/\s+/).map((t) => (t.startsWith('#') ? t : `#${t}`)) : [];
  const note = document.getElementById('revNote').value.trim();

  if (!amount || amount <= 0) {
    showToast('أدخل مبلغاً صحيحاً');
    return;
  }

  appState.transactions.unshift({
    id: 'tx_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5),
    fundId: fund.id,
    type,
    amount,
    paidAmount: 0,
    desc,
    category,
    person,
    tags,
    note,
    addedBy: fund.member || 'أنا',
    createdAt: new Date().toISOString()
  });

  saveState();
  document.getElementById('smartTextInput').value = '';
  window.closeReviewBox();
  renderAll();
  showToast('تم حفظ المعاملة ✓');
};

window.deleteTx = function (id) {
  appState.transactions = appState.transactions.filter((t) => t.id !== id);
  saveState();
  renderAll();
  showToast('تم الحذف');
};

// --- DEBTS & PARTIAL PAYMENTS ---
window.openPayDebt = function (id) {
  const tx = appState.transactions.find((t) => t.id === id);
  if (!tx) return;
  const fund = getActiveFund();
  const remaining = Math.max(0, tx.amount - (tx.paidAmount || 0));
  document.getElementById('payDebtId').value = id;
  document.getElementById('payDebtInfo').textContent = `${tx.type === 'lent' ? 'مقرض إلى' : 'مقترض من'} ${tx.person || tx.desc} — المتبقي: ${formatMoney(remaining, fund.currency)}`;
  document.getElementById('payDebtAmount').value = remaining;
  document.getElementById('payDebtRemaining').textContent = 'بعد التسديد: 0';
  document.getElementById('payDebtAmount').oninput = () => {
    const val = parseFloat(document.getElementById('payDebtAmount').value) || 0;
    const left = Math.max(0, remaining - val);
    document.getElementById('payDebtRemaining').textContent = `المتبقي بعد الدفعة: ${formatMoney(left, fund.currency)}`;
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
  showToast('تم تسجيل الدفعة ✓');
};

// --- BALANCE MATCHING ---
function computeFundSummary(fundId) {
  const list = appState.transactions.filter((t) => t.fundId === fundId);
  let income = 0, expense = 0, lent = 0, borrowed = 0;
  for (const t of list) {
    if (t.type === 'income') income += t.amount;
    else if (t.type === 'expense') expense += t.amount;
    else if (t.type === 'lent') lent += Math.max(0, t.amount - (t.paidAmount || 0));
    else if (t.type === 'borrowed') borrowed += Math.max(0, t.amount - (t.paidAmount || 0));
  }
  const balance = income - expense;
  return { income, expense, lent, borrowed, balance, list };
}

window.openBalanceMatch = function () {
  const fund = getActiveFund();
  const sum = computeFundSummary(fund.id);
  document.getElementById('matchCurrentInfo').textContent = `الرصيد المسجل في "${fund.name}": ${formatMoney(sum.balance, fund.currency)}`;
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
    showToast('الرصيد مطابق تماماً ✓');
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
  showToast('تمت مطابقة الرصيد ✓');
};

// --- FUNDS & SHARING ---
window.switchFund = function (fundId) {
  appState.activeFundId = fundId;
  saveState();
  renderAll();
};

window.createFund = function () {
  const name = document.getElementById('newFundName').value.trim();
  const currency = document.getElementById('newFundCurrency').value;
  const member = document.getElementById('newFundMember').value.trim() || 'أنا';
  if (!name) { showToast('أدخل اسم الصندوق'); return; }
  const id = 'f_' + Date.now();
  appState.funds.push({ id, name, currency, member });
  appState.activeFundId = id;
  saveState();
  document.getElementById('newFundName').value = '';
  window.closeModal('newFundModal');
  renderAll();
  showToast('تم إنشاء الصندوق ✓');
};

window.shareActiveFund = function () {
  const fund = getActiveFund();
  const payload = {
    fund,
    transactions: appState.transactions.filter((t) => t.fundId === fund.id).slice(0, 60)
  };
  const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
  const shareUrl = `${window.location.origin}${window.location.pathname}?fund=${encodeURIComponent(encoded)}`;
  navigator.clipboard?.writeText(shareUrl).catch(() => {});
  showToast('تم نسخ رابط مشاركة الصندوق 🔗');
};

// --- RENDERING ---
function renderFundSelector() {
  const sel = document.getElementById('activeFundSelect');
  sel.innerHTML = appState.funds.map((f) => `<option value="${escapeHtml(f.id)}" ${f.id === appState.activeFundId ? 'selected' : ''}>${escapeHtml(f.name)} (${escapeHtml(f.currency)})</option>`).join('');
}

window.renderTransactions = function () {
  const fund = getActiveFund();
  const sum = computeFundSummary(fund.id);
  const query = (document.getElementById('txSearch')?.value || '').trim().toLowerCase();
  const dateFilter = document.getElementById('txDateFilter')?.value || 'all';
  const catFilter = document.getElementById('txCatFilter')?.value || 'all';

  const now = Date.now();
  const filtered = sum.list.filter((t) => {
    if (catFilter !== 'all' && t.category !== catFilter) return false;
    if (dateFilter !== 'all') {
      const ageDays = (now - new Date(t.createdAt).getTime()) / (1000 * 3600 * 24);
      if (dateFilter === 'today' && ageDays > 1) return false;
      if (dateFilter === 'week' && ageDays > 7) return false;
      if (dateFilter === 'month' && ageDays > 30) return false;
    }
    if (query) {
      const hay = `${t.desc} ${t.category} ${t.person || ''} ${(t.tags || []).join(' ')} ${t.note || ''}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  const box = document.getElementById('txList');
  if (!filtered.length) {
    box.innerHTML = '<div class="empty-state">لا توجد معاملات بعد — اضغط 🎤 وتكلّم (مثلاً: شاورما بأربعة آلاف) أو أضف يدوياً.</div>';
    return;
  }

  const typeLabel = { expense: 'مصروف', income: 'دخل', lent: 'أقرضت', borrowed: 'اقترضت' };
  box.innerHTML = filtered.map((t) => {
    const dt = new Date(t.createdAt).toLocaleDateString('ar-IQ', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    const sign = t.type === 'income' ? '+' : (t.type === 'expense' ? '-' : '');
    const tagsHtml = (t.tags || []).map((tg) => `<span class="tag-chip">${escapeHtml(tg)}</span>`).join('');
    return `
      <article class="tx-card">
        <div class="tx-info">
          <h4>${escapeHtml(t.desc)} ${t.person ? `· <small style="color:var(--accent)">(${escapeHtml(t.person)})</small>` : ''}</h4>
          <div class="tx-meta">
            <span>${escapeHtml(typeLabel[t.type] || '')}</span>
            <span>· ${escapeHtml(t.category)}</span>
            <span>· ${escapeHtml(dt)}</span>
            <span>· بواسطة ${escapeHtml(t.addedBy || 'أنا')}</span>
            ${tagsHtml}
          </div>
          ${t.note ? `<div style="font-size:0.78rem; color:var(--muted); margin-top:4px;">📝 ${escapeHtml(t.note)}</div>` : ''}
        </div>
        <div class="tx-right">
          <div class="tx-amount ${t.type}">${sign}${formatMoney(t.amount, fund.currency)}</div>
          <button class="icon-btn" style="padding:4px 9px; font-size:0.74rem;" onclick="deleteTx('${escapeHtml(t.id)}')">حذف</button>
        </div>
      </article>
    `;
  }).join('');
};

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
            <span>الأصلي: ${formatMoney(t.amount, fund.currency)}</span>
            <span>· المسدد: ${formatMoney(t.paidAmount || 0, fund.currency)}</span>
          </div>
        </div>
        <div class="tx-right">
          <div class="tx-amount ${t.type}">${settled ? '✓ مسدد بالكامل' : `المتبقي: ${formatMoney(remaining, fund.currency)}`}</div>
          ${!settled ? `<button class="primary-btn" style="padding:6px 12px; font-size:0.76rem;" onclick="openPayDebt('${escapeHtml(t.id)}')">تسديد دفعة</button>` : ''}
        </div>
      </article>
    `;
  }).join('');
}

function renderStats() {
  const fund = getActiveFund();
  const expenses = appState.transactions.filter((t) => t.fundId === fund.id && t.type === 'expense');
  const byCat = {};
  let totalExp = 0;
  for (const e of expenses) {
    byCat[e.category] = (byCat[e.category] || 0) + e.amount;
    totalExp += e.amount;
  }
  const sortedCats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);

  const weekAgo = Date.now() - 7 * 24 * 3600 * 1000;
  const weekExp = expenses.filter((e) => new Date(e.createdAt).getTime() >= weekAgo).reduce((s, e) => s + e.amount, 0);

  document.getElementById('statsGrid').innerHTML = `
    <div class="panel-box">
      <h3>المصاريف حسب الفئة</h3>
      ${sortedCats.length ? sortedCats.map(([cat, amt]) => {
        const pct = totalExp ? Math.round((amt / totalExp) * 100) : 0;
        return `
          <div class="bar-row">
            <div class="bar-head"><span>${escapeHtml(cat)} (${pct}%)</span><span>${formatMoney(amt, fund.currency)}</span></div>
            <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
          </div>
        `;
      }).join('') : '<p style="color:var(--muted); font-size:0.86rem;">لا توجد مصاريف لعرض الإحصاءات.</p>'}
    </div>
    <div class="panel-box">
      <h3>ملخص الأسبوع</h3>
      <p style="font-size:0.9rem; color:var(--muted); line-height:1.9;">
        إجمالي مصاريف آخر 7 أيام:<br>
        <strong style="font-size:1.5rem; color:var(--danger);">${formatMoney(weekExp, fund.currency)}</strong>
      </p>
      <p style="font-size:0.85rem; color:var(--muted); margin-top:10px;">
        عدد المعاملات المسجلة: <strong>${expenses.length}</strong>
      </p>
    </div>
  `;
}

function renderFunds() {
  document.getElementById('fundsGrid').innerHTML = appState.funds.map((f) => {
    const sum = computeFundSummary(f.id);
    const active = f.id === appState.activeFundId;
    return `
      <div class="panel-box" style="${active ? 'border-color:var(--accent);' : ''}">
        <h3>${escapeHtml(f.name)} (${escapeHtml(f.currency)})</h3>
        <div style="font-size:1.25rem; font-weight:900; margin-bottom:10px;">${formatMoney(sum.balance, f.currency)}</div>
        <div style="display:flex; gap:8px;">
          <button class="primary-btn" style="padding:7px 14px; font-size:0.8rem;" onclick="switchFund('${escapeHtml(f.id)}')">${active ? '✓ نشط' : 'تفعيل'}</button>
          <button class="icon-btn" onclick="switchFund('${escapeHtml(f.id)}'); shareActiveFund();">🔗 مشاركة</button>
        </div>
      </div>
    `;
  }).join('');
}

window.renderAll = function () {
  renderFundSelector();
  const fund = getActiveFund();
  const sum = computeFundSummary(fund.id);
  document.getElementById('fundSubtitle').textContent = `رصيد "${fund.name}" (${fund.currency})`;
  document.getElementById('balanceDisplay').textContent = formatMoney(sum.balance, fund.currency);
  document.getElementById('incomeTotal').textContent = formatMoney(sum.income, fund.currency);
  document.getElementById('expenseTotal').textContent = formatMoney(sum.expense, fund.currency);
  document.getElementById('lentTotal').textContent = formatMoney(sum.lent, fund.currency);
  document.getElementById('borrowedTotal').textContent = formatMoney(sum.borrowed, fund.currency);

  const debtsCount = sum.list.filter((t) => (t.type === 'lent' || t.type === 'borrowed') && t.amount > (t.paidAmount || 0)).length;
  document.getElementById('cnt-tx').textContent = sum.list.length;
  document.getElementById('cnt-debts').textContent = debtsCount;

  window.renderTransactions();
  renderDebts();
  renderStats();
  renderFunds();
};

window.setTab = function (tab, btn) {
  currentTab = tab;
  document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
  btn.classList.add('active');
  ['tx', 'debts', 'stats', 'funds'].forEach((t) => {
    document.getElementById(`tab-${t}`).classList.toggle('hidden', t !== tab);
  });
};

window.openModal = function (id) { document.getElementById(id).classList.remove('hidden'); };
window.closeModal = function (id) { document.getElementById(id).classList.add('hidden'); };

window.toggleTheme = function () {
  document.body.classList.toggle('light');
  const isLight = document.body.classList.contains('light');
  document.getElementById('themeToggleBtn').textContent = isLight ? '🌙 ليلي' : '☀️ فاتح';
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
        appState = data;
        saveState();
        renderAll();
        showToast('تم استيراد البيانات بنجاح ✓');
      }
    } catch {
      showToast('ملف غير صالح');
    }
  };
  reader.readAsText(file);
};

window.exportCsv = function () {
  const fund = getActiveFund();
  const rows = [['التاريخ', 'النوع', 'المبلغ', 'الوصف', 'الفئة', 'الشخص', 'الملاحظة']];
  for (const t of appState.transactions.filter((x) => x.fundId === fund.id)) {
    rows.push([t.createdAt, t.type, t.amount, t.desc, t.category, t.person || '', t.note || '']);
  }
  const csv = '\uFEFF' + rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `atlas-${fund.name}.csv`;
  a.click();
  showToast('تم تصدير CSV ✓');
};

// Check shared ?fund= link
try {
  const sharedParam = new URLSearchParams(window.location.search).get('fund');
  if (sharedParam) {
    const decoded = JSON.parse(decodeURIComponent(escape(atob(sharedParam))));
    if (decoded.fund && Array.isArray(decoded.transactions)) {
      if (!appState.funds.some((f) => f.id === decoded.fund.id)) {
        appState.funds.push(decoded.fund);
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

populateCategorySelects();
window.renderAll();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
