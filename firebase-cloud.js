import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js';
import { getFirestore, doc, getDoc, setDoc, updateDoc, arrayUnion, onSnapshot } from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js';

const standaloneUrl = new URL(window.location.href);
if (standaloneUrl.hostname === '127.0.0.1') {
  standaloneUrl.hostname = 'localhost';
  window.location.replace(standaloneUrl.toString());
}

export const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write'
};

let auth = null;
let db = null;
let unsubSnapshot = null;
const sharedUnsubs = new Map();
let lastWrittenIso = '';
const recentWrittenIsos = new Set();
const lastSharedWriteIso = new Map();
let cloudSupportsCustomCats = true;

function trackWrittenIso(iso) {
  recentWrittenIsos.add(iso);
  if (recentWrittenIsos.size > 15) {
    const first = recentWrittenIsos.values().next().value;
    if (first) recentWrittenIsos.delete(first);
  }
}

export function handleFirestoreError(error, operationType, path) {
  const u = auth?.currentUser;
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: u?.uid || null,
      email: u?.email || null,
      emailVerified: u?.emailVerified ?? null,
      isAnonymous: u?.isAnonymous ?? null,
      tenantId: u?.tenantId || null,
      providerInfo: (u?.providerData || []).map((p) => ({
        providerId: p.providerId,
        email: p.email
      }))
    }
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function showAuthFallbackLink() {
  const wrap = document.getElementById('cloudAuthFallback');
  if (!wrap) return;
  wrap.innerHTML = `<a href="${standaloneUrl.toString()}" target="_blank" rel="noopener noreferrer" class="icon-btn" style="text-decoration:none; color:var(--accent);">افتح في المتصفح لتسجيل الدخول</a>`;
  wrap.classList.remove('hidden');
}

function updateAuthUi(user) {
  const btn = document.getElementById('cloudAuthBtn');
  const outBtn = document.getElementById('cloudSignOutBtn');
  const fallback = document.getElementById('cloudAuthFallback');
  if (fallback) fallback.classList.add('hidden');

  if (user) {
    if (btn) {
      const label = (user.displayName || user.email || 'حسابك').split(' ')[0];
      btn.textContent = label;
      btn.title = `متصل بحساب: ${user.email || user.uid}`;
      btn.classList.add('signed-in');
    }
    if (outBtn) outBtn.classList.remove('hidden');
  } else {
    if (btn) {
      btn.textContent = 'دخول';
      btn.title = 'تسجيل الدخول بحساب Google لمزامنة بياناتك';
      btn.classList.remove('signed-in');
    }
    if (outBtn) outBtn.classList.add('hidden');
  }
}

async function writeWalletToCloud(user, stateSnapshot) {
  if (!db || !user) return;
  const path = `wallets/${user.uid}`;
  const updatedAt = new Date().toISOString();
  lastWrittenIso = updatedAt;
  trackWrittenIso(updatedAt);
  const basePayload = {
    ownerId: user.uid,
    activeFundId: String(stateSnapshot.activeFundId || 'f_home').slice(0, 80),
    funds: Array.isArray(stateSnapshot.funds) ? stateSnapshot.funds.slice(0, 20) : [],
    quickPins: Array.isArray(stateSnapshot.quickPins) ? stateSnapshot.quickPins.slice(0, 30) : [],
    transactions: Array.isArray(stateSnapshot.transactions) ? stateSnapshot.transactions.slice(0, 2000) : [],
    archives: Array.isArray(stateSnapshot.archives) ? stateSnapshot.archives.slice(0, 100) : [],
    goals: Array.isArray(stateSnapshot.goals) ? stateSnapshot.goals.slice(0, 50) : [],
    bills: Array.isArray(stateSnapshot.bills) ? stateSnapshot.bills.slice(0, 50) : [],
    installments: Array.isArray(stateSnapshot.installments) ? stateSnapshot.installments.slice(0, 50) : [],
    notes: Array.isArray(stateSnapshot.notes) ? stateSnapshot.notes.slice(0, 100) : [],
    voiceDict: (stateSnapshot.voiceDict && typeof stateSnapshot.voiceDict === 'object') ? stateSnapshot.voiceDict : {},
    catMemory: (stateSnapshot.catMemory && typeof stateSnapshot.catMemory === 'object') ? stateSnapshot.catMemory : {},
    updatedAt
  };
  const customCats = Array.isArray(stateSnapshot.customCategories) ? stateSnapshot.customCategories.slice(0, 50) : [];
  const payload = cloudSupportsCustomCats ? { ...basePayload, customCategories: customCats } : basePayload;
  try {
    await setDoc(doc(db, 'wallets', user.uid), payload);
  } catch (err) {
    const code = err?.code || '';
    const msg = String(err?.message || '');
    if (cloudSupportsCustomCats && (code === 'permission-denied' || msg.includes('permission'))) {
      cloudSupportsCustomCats = false;
      try {
        await setDoc(doc(db, 'wallets', user.uid), basePayload);
        return;
      } catch (retryErr) {
        lastWrittenIso = '';
        handleFirestoreError(retryErr, OperationType.WRITE, path);
        return;
      }
    }
    lastWrittenIso = '';
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function signInWithGoogle() {
  if (!auth) return null;
  if (window.self !== window.top) {
    showAuthFallbackLink();
  }
  try {
    const provider = new GoogleAuthProvider();
    const cred = await signInWithPopup(auth, provider);
    return cred.user;
  } catch (err) {
    const code = err?.code || '';
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/popup-closed-by-user' ||
      code === 'auth/cancelled-popup-request' ||
      code === 'auth/unauthorized-domain'
    ) {
      showAuthFallbackLink();
    }
    if (typeof window.showToast === 'function') {
      window.showToast('اضغط على "افتح في المتصفح لتسجيل الدخول" إذا لم يظهر مربع Google');
    }
    return null;
  }
}

export async function signOutCloud() {
  if (!auth) return;
  await signOut(auth);
  if (typeof window.showToast === 'function') {
    window.showToast('تم تسجيل الخروج');
  }
}

function clearSharedWatchers() {
  for (const unsub of sharedUnsubs.values()) {
    try { unsub(); } catch {}
  }
  sharedUnsubs.clear();
}

function watchSharedFunds(fundIds) {
  if (!db || !auth?.currentUser) return;
  const wanted = new Set(fundIds || []);
  for (const [id, unsub] of sharedUnsubs.entries()) {
    if (!wanted.has(id)) {
      try { unsub(); } catch {}
      sharedUnsubs.delete(id);
    }
  }
  for (const shareId of wanted) {
    if (sharedUnsubs.has(shareId)) continue;
    const path = `shared_funds/${shareId}`;
    const unsub = onSnapshot(
      doc(db, 'shared_funds', shareId),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data();
        if (data.updatedAt && data.updatedAt === lastSharedWriteIso.get(shareId)) return;
        if (typeof window.__applySharedFundUpdate === 'function') {
          window.__applySharedFundUpdate(shareId, data);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, path)
    );
    sharedUnsubs.set(shareId, unsub);
  }
}

window.cloudAuthSignIn = signInWithGoogle;
window.cloudAuthSignOut = signOutCloud;
window.cloudIsSignedIn = () => Boolean(auth?.currentUser);
window.cloudWatchSharedFunds = watchSharedFunds;

window.cloudSyncSave = async (stateSnapshot) => {
  if (!auth || !db) return;
  const user = auth.currentUser;
  if (!user) return;
  await writeWalletToCloud(user, stateSnapshot);
};

window.cloudCreateSharedFund = async (name, budget = 0) => {
  if (!auth || !db) return null;
  let user = auth.currentUser;
  if (!user) {
    user = await signInWithGoogle();
    if (!user) return null;
  }
  const shareId = 'sf_' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
  const path = `shared_funds/${shareId}`;
  const updatedAt = new Date().toISOString();
  lastSharedWriteIso.set(shareId, updatedAt);
  try {
    await setDoc(doc(db, 'shared_funds', shareId), {
      ownerId: user.uid,
      memberIds: [user.uid],
      name: String(name).slice(0, 80),
      budget: Number(budget) || 0,
      transactions: [],
      updatedAt
    });
    return shareId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
    return null;
  }
};

window.cloudJoinSharedFund = async (shareId) => {
  if (!auth || !db) return null;
  let user = auth.currentUser;
  if (!user) {
    user = await signInWithGoogle();
    if (!user) return null;
  }
  const cleanId = String(shareId || '').trim();
  if (!cleanId) return null;
  const path = `shared_funds/${cleanId}`;
  const updatedAt = new Date().toISOString();
  try {
    await updateDoc(doc(db, 'shared_funds', cleanId), {
      memberIds: arrayUnion(user.uid),
      updatedAt
    });
    const snap = await getDoc(doc(db, 'shared_funds', cleanId));
    return snap.exists() ? { id: cleanId, ...snap.data() } : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
    return null;
  }
};

window.cloudSyncSharedFund = async (fund, transactions) => {
  if (!auth?.currentUser || !db || !fund?.isShared) return;
  const path = `shared_funds/${fund.id}`;
  const updatedAt = new Date().toISOString();
  lastSharedWriteIso.set(fund.id, updatedAt);
  try {
    await updateDoc(doc(db, 'shared_funds', fund.id), {
      name: String(fund.name || 'صندوق مشترك').slice(0, 80),
      budget: Number(fund.budget) || 0,
      transactions: Array.isArray(transactions) ? transactions : [],
      updatedAt
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
};

async function initFirebase() {
  try {
    const res = await fetch('./firebase-applet-config.json');
    if (!res.ok) return;
    const firebaseConfig = await res.json();
    const app = initializeApp(firebaseConfig);
    auth = getAuth(app);
    db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

    onAuthStateChanged(auth, (user) => {
      if (unsubSnapshot) {
        unsubSnapshot();
        unsubSnapshot = null;
      }
      clearSharedWatchers();
      updateAuthUi(user);
      if (!user) return;

      let needsInitialLocalMerge = true;
      const path = `wallets/${user.uid}`;
      unsubSnapshot = onSnapshot(
        doc(db, 'wallets', user.uid),
        (snap) => {
          if (snap.metadata?.hasPendingWrites) return;
          if (snap.exists()) {
            const data = snap.data();
            if (data.updatedAt && (recentWrittenIsos.has(data.updatedAt) || (lastWrittenIso && data.updatedAt < lastWrittenIso))) return;
            const shouldMerge = needsInitialLocalMerge;
            needsInitialLocalMerge = false;
            if (typeof window.__applyCloudState === 'function') {
              const res = window.__applyCloudState(data, shouldMerge);
              if (shouldMerge && res?.mergedChanged && typeof window.__getAppStateSnapshot === 'function') {
                writeWalletToCloud(user, window.__getAppStateSnapshot());
              }
            }
          } else {
            needsInitialLocalMerge = false;
            if (typeof window.__getAppStateSnapshot === 'function') {
              writeWalletToCloud(user, window.__getAppStateSnapshot());
            }
          }
          if (typeof window.__getSharedFundIds === 'function') {
            watchSharedFunds(window.__getSharedFundIds());
          }
        },
        (err) => handleFirestoreError(err, OperationType.GET, path)
      );
    });
  } catch (err) {
    console.error('Firebase init error:', err);
  }
}

initFirebase();
