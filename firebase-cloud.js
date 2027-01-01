import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js';
import { getFirestore, doc, setDoc, onSnapshot } from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js';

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
let lastWrittenIso = '';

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
      btn.textContent = 'تسجيل الدخول';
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
  const payload = {
    ownerId: user.uid,
    activeFundId: String(stateSnapshot.activeFundId || 'f_home'),
    funds: Array.isArray(stateSnapshot.funds) ? stateSnapshot.funds : [],
    quickPins: Array.isArray(stateSnapshot.quickPins) ? stateSnapshot.quickPins : [],
    transactions: Array.isArray(stateSnapshot.transactions) ? stateSnapshot.transactions : [],
    archives: Array.isArray(stateSnapshot.archives) ? stateSnapshot.archives : [],
    goals: Array.isArray(stateSnapshot.goals) ? stateSnapshot.goals : [],
    bills: Array.isArray(stateSnapshot.bills) ? stateSnapshot.bills : [],
    installments: Array.isArray(stateSnapshot.installments) ? stateSnapshot.installments : [],
    updatedAt
  };
  try {
    await setDoc(doc(db, 'wallets', user.uid), payload);
  } catch (err) {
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

window.cloudAuthSignIn = signInWithGoogle;
window.cloudAuthSignOut = signOutCloud;
window.cloudIsSignedIn = () => Boolean(auth?.currentUser);

window.cloudSyncSave = async (stateSnapshot) => {
  if (!auth || !db) return;
  let user = auth.currentUser;
  if (!user) {
    user = await signInWithGoogle();
    if (!user) return;
  }
  await writeWalletToCloud(user, stateSnapshot);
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
      updateAuthUi(user);
      if (!user) return;

      const path = `wallets/${user.uid}`;
      unsubSnapshot = onSnapshot(
        doc(db, 'wallets', user.uid),
        (snap) => {
          if (snap.exists()) {
            const data = snap.data();
            if (data.updatedAt && data.updatedAt === lastWrittenIso) return;
            if (typeof window.__applyCloudState === 'function') {
              window.__applyCloudState(data);
            }
          } else if (typeof window.__getAppStateSnapshot === 'function') {
            writeWalletToCloud(user, window.__getAppStateSnapshot());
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
