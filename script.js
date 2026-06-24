const API = 'http://127.0.0.1:5000/api';

let currentUser     = JSON.parse(localStorage.getItem('medUser') || 'null');
let currentUserType = null;
let medications     = [];
let verifyEmail     = '';
let selectedPatient = null;

const $ = (id) => document.getElementById(id);

// الشاشات — نفس IDs الموجودة في index.html
const screens = {
  welcome:       $('welcomeScreen'),
  choose:        $('chooseUserScreen'),
  login:         $('loginScreen'),
  signup:        $('signupScreen'),
  verify:        $('verifyScreen'),
  dashboard:     $('dashboardScreen'),
  medicalRecord: $('medicalRecordScreen'),
  patientDetail: $('patientDetailScreen'),
  settings:      $('settingsScreen'),
  chat:          $('chatScreen'),
};

const bottomNav = $('bottomNav');

// ── التنقل ─────────────────────────────────────────────────────────────────
const showScreen = (id) => {
  Object.values(screens).forEach(s => s.classList.remove('screen-active'));
  screens[id].classList.add('screen-active');
  // تحديث الـ nav — نفس data-screen في index.html
  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.screen === id + 'Screen');
  });
  window.scrollTo({ top: 0, behavior: 'smooth' });
};

// شريط التنقل السفلي
document.querySelectorAll('.nav-item').forEach(btn => {
  btn.addEventListener('click', async () => {
    if (!currentUser) { showScreen('choose'); return; }
    const raw = btn.dataset.screen.replace('Screen', '');
    if (raw === 'dashboard')     await loadDashboard();
    if (raw === 'medicalRecord') await loadMedicalRecord();
    showScreen(raw);
  });
});

// أزرار data-action
const routes = {
  goChooseUser:         () => showScreen('choose'),
  goDashboard:          () => currentUser ? loadDashboard() : showScreen('choose'),
  chooseCaregiver:      () => { currentUserType = 'caregiver'; prepareLogin('caregiver'); showScreen('login'); },
  choosePatient:        () => { currentUserType = 'patient';   prepareLogin('patient');   showScreen('login'); },
  openAddMed:           () => { selectedPatient = null; $('addMedModal').classList.add('show'); },
  closeModal:           () => $('addMedModal').classList.remove('show'),
  openLinkPatient:      () => $('linkPatientModal').classList.add('show'),
  closeLinkModal:       () => $('linkPatientModal').classList.remove('show'),
  openAddMedForPatient: () => $('addMedModal').classList.add('show'),
  backToDoctor:         () => { selectedPatient = null; loadDashboard(); },
};

document.querySelectorAll('[data-action]').forEach(btn => {
  btn.addEventListener('click', () => { if (routes[btn.dataset.action]) routes[btn.dataset.action](); });
});

// إغلاق الـ Modal عند النقر خارجه
document.querySelectorAll('.modal').forEach(modal => {
  modal.addEventListener('click', e => { if (e.target === modal) modal.classList.remove('show'); });
});

// ── نصوص تسجيل الدخول ─────────────────────────────────────────────────────
const prepareLogin = (type) => {
  $('loginTitle').textContent     = type === 'caregiver' ? 'تسجيل دخول الطبيب'       : 'تسجيل دخول المريض';
  $('loginSubtitle').textContent  = type === 'caregiver' ? 'تابع مرضاك وأضف الأدوية' : 'إدارة أدويتك وجدولك الصحي';
  $('signupTitle').textContent    = type === 'caregiver' ? 'تسجيل طبيب جديد'          : 'تسجيل مريض جديد';
  $('signupSubtitle').textContent = type === 'caregiver' ? 'أنشئ حسابك الطبي'         : 'أنشئ حسابك الصحي';
};

$('continueBtn').addEventListener('click', () => showScreen('choose'));
$('showSignup').addEventListener('click',  () => showScreen('signup'));
$('showLogin').addEventListener('click',   () => showScreen('login'));

// ── إنشاء حساب ─────────────────────────────────────────────────────────────
$('signupForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name     = $('signupName').value.trim();
  const email    = $('signupEmail').value.trim();
  const password = $('signupPassword').value.trim();
  const btn      = e.target.querySelector('[type=submit]');
  btn.textContent = '⏳ جاري الإرسال...';
  btn.disabled = true;
  try {
    const res  = await fetch(`${API}/signup`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email, password, type: currentUserType || 'patient' })
    });
    const data = await res.json();
    if (!res.ok) { alert(data.error); return; }
    verifyEmail = email;
    $('verifyMsg').textContent = `أرسلنا رمزاً من 6 أرقام إلى ${email}`;
    // في وضع التطوير (بدون SendGrid) يظهر الكود مباشرة
    if (data.dev_code) {
      alert(`رمز التحقق (وضع التطوير): ${data.dev_code}`);
    }
    showScreen('verify');
    e.target.reset();
  } catch { alert('تعذر الاتصال — تأكد أن app.py يعمل'); }
  finally { btn.textContent = 'إنشاء الحساب'; btn.disabled = false; }
});

// ── التحقق من الإيميل ──────────────────────────────────────────────────────
$('verifyForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const code = $('verifyCode').value.trim();
  try {
    const res  = await fetch(`${API}/verify-email`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: verifyEmail, code })
    });
    const data = await res.json();
    if (!res.ok) { alert(data.error); return; }
    alert('✅ تم التحقق! سجل دخولك الآن');
    showScreen('login');
  } catch { alert('تعذر الاتصال بالسيرفر'); }
});

// ── تسجيل الدخول ───────────────────────────────────────────────────────────
$('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email    = $('loginEmail').value.trim();
  const password = $('loginPassword').value.trim();
  const btn      = e.target.querySelector('[type=submit]');
  btn.textContent = '⏳ جاري الدخول...';
  btn.disabled = true;
  try {
    const res  = await fetch(`${API}/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    const data = await res.json();
    if (!res.ok) {
      if (data.need_verify) {
        verifyEmail = data.email;
        $('verifyMsg').textContent = `أرسلنا رمزاً إلى ${data.email}`;
        showScreen('verify');
        return;
      }
      alert(data.error); return;
    }
    currentUser = data;
    localStorage.setItem('medUser', JSON.stringify(currentUser));
    bottomNav.style.display = 'flex';
    requestNotificationPermission();
    
    // التحقق من إكمال السجل الطبي
    if (currentUser.type === 'patient') {
      const recordStatus = await fetch(`${API}/medical-record/${currentUser.id}/status`);
      const status = await recordStatus.json();
      if (!status.complete) {
        alert('⚠️ يرجى إكمال السجل الطبي أولاً');
        showScreen('medicalRecord');
        return;
      }
    }
    
    await loadDashboard();
    e.target.reset();
  } catch { alert('تعذر الاتصال — تأكد أن app.py يعمل'); }
  finally { btn.textContent = 'تسجيل الدخول'; btn.disabled = false; }
});

// ── تسجيل الخروج ───────────────────────────────────────────────────────────
$('logoutBtn').addEventListener('click', () => {
  currentUser = null;
  localStorage.removeItem('medUser');
  bottomNav.style.display = 'none';
  showScreen('welcome');
});

// ══════════════════════════════════════════════════════════
//  لوحة التحكم
// ══════════════════════════════════════════════════════════
const loadDashboard = async () => {
  if (!currentUser) { showScreen('choose'); return; }
  $('userNameDisplay').textContent = currentUser.name;

  if (currentUser.type === 'caregiver') {
    $('dashboardTitle').textContent      = 'لوحة تحكم الطبيب';
    $('patientMedSection').style.display = 'none';
    $('doctorSection').style.display     = 'block';
    await loadMyPatients();
  } else {
    $('dashboardTitle').textContent      = 'لوحة التحكم';
    $('patientMedSection').style.display = 'block';
    $('doctorSection').style.display     = 'none';
    await loadMyMedications();
  }
  showScreen('dashboard');
};

// ── أدوية المريض ───────────────────────────────────────────────────────────
const loadMyMedications = async () => {
  try {
    const res = await fetch(`${API}/medications/${currentUser.id}`);
    medications = await res.json();
    renderMedications(medications, $('medicationList'), false);
    updateStats(medications);
    scheduleBrowserNotifications(medications);
  } catch {
    $('medicationList').innerHTML = '<p style="color:#94a3b8;text-align:center;padding:32px">⚠️ تعذر تحميل الأدوية</p>';
  }
};

const renderMedications = (meds, container, isDoctor) => {
  container.innerHTML = '';
  if (!meds.length) {
    container.innerHTML = '<p style="color:#94a3b8;text-align:center;padding:32px">لا توجد أدوية. أضف دواء للبدء.</p>';
    return;
  }
  meds.forEach(med => {
    const row = document.createElement('div');
    row.className = 'med-row';

    const takenHtml = med.taken
      ? `<span class="badge-taken">✓ تم</span>`
      : `<button class="btn btn-secondary btn-small confirm-btn" data-id="${med.id}" style="background:#dcfce7;color:#166534">تأكيد الأخذ</button>`;

    const addedByHtml = (med.added_by_name && String(med.added_by) !== String(currentUser?.id))
      ? `<span style="font-size:0.75rem;color:#2563eb;background:#eff6ff;padding:2px 8px;border-radius:99px;margin-right:6px">د. ${med.added_by_name}</span>`
      : '';

    row.innerHTML = `
      <div class="med-info">
        <p class="med-name">${med.name} ${addedByHtml}</p>
        <p class="med-dose">${med.dose}</p>
        <p class="med-time">${med.time}</p>
      </div>
      <div class="med-actions">
        ${takenHtml}
        <button class="btn btn-secondary btn-delete btn-small" data-id="${med.id}">حذف</button>
      </div>`;

    row.querySelector('.btn-delete').addEventListener('click', () => deleteMedication(med.id, container, isDoctor));
    const confirmBtn = row.querySelector('.confirm-btn');
    if (confirmBtn) confirmBtn.addEventListener('click', () => markTaken(med.id));
    container.appendChild(row);
  });
};

const updateStats = (meds) => {
  const taken    = meds.filter(m => m.taken).length;
  const upcoming = meds.filter(m => !m.taken).sort((a, b) => a.time.localeCompare(b.time));
  $('todayCount').textContent   = meds.length;
  $('takenCount').textContent   = taken;
  $('nextReminder').textContent = upcoming[0]?.time || 'لا يوجد';
  $('nextMedName').textContent  = upcoming[0]?.name || '—';
};

const deleteMedication = async (id, container, isDoctor) => {
  if (!confirm('هل تريد حذف هذا الدواء؟')) return;
  await fetch(`${API}/medications/${id}`, { method: 'DELETE' });
  if (isDoctor && selectedPatient) await loadPatientDetail(selectedPatient);
  else await loadMyMedications();
};

const markTaken = async (id) => {
  await fetch(`${API}/medications/${id}/taken`, { method: 'POST' });
  await loadMyMedications();
};

// ── إضافة دواء ─────────────────────────────────────────────────────────────
$('addMedForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('medName').value.trim();
  const dose = $('medDose').value.trim();
  const time = $('medTime').value;
  const body = selectedPatient
    ? { user_id: selectedPatient.id, added_by: currentUser.id, name, dose, time }
    : { user_id: currentUser.id,     added_by: currentUser.id, name, dose, time };
  try {
    const res = await fetch(`${API}/medications`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (!res.ok) { alert('فشل الإضافة'); return; }
    $('addMedModal').classList.remove('show');
    e.target.reset();
    if (selectedPatient) await loadPatientDetail(selectedPatient);
    else await loadMyMedications();
  } catch { alert('تعذر الاتصال بالسيرفر'); }
});

// ══════════════════════════════════════════════════════════
//  قسم الطبيب
// ══════════════════════════════════════════════════════════
const loadMyPatients = async () => {
  const list = $('patientList');
  try {
    const res      = await fetch(`${API}/my-patients/${currentUser.id}`);
    const patients = await res.json();
    list.innerHTML = '';
    if (!patients.length) {
      list.innerHTML = '<p style="color:#94a3b8;text-align:center;padding:32px">لا يوجد مرضى. اضغط "+ ربط مريض" لإضافة مريض.</p>';
      return;
    }
    patients.forEach(p => {
      const row = document.createElement('div');
      row.className = 'med-row';
      row.innerHTML = `
        <div class="med-info">
          <p class="med-name">${p.name}</p>
          <p class="med-dose">${p.email}</p>
          <p class="med-time">${p.chronic || 'لا يوجد أمراض مزمنة'}</p>
        </div>
        <button class="btn btn-primary btn-small">عرض</button>`;
      row.querySelector('button').addEventListener('click', () => loadPatientDetail(p));
      list.appendChild(row);
    });
  } catch { list.innerHTML = '<p style="color:#94a3b8;text-align:center;padding:32px">⚠️ تعذر تحميل المرضى</p>'; }
};

const loadPatientDetail = async (patient) => {
  selectedPatient = patient;
  $('patientDetailName').textContent = `تفاصيل المريض: ${patient.name}`;

  try {
    const res = await fetch(`${API}/medical-record/${patient.id}`);
    const rec = await res.json();
    $('patientRecordView').innerHTML = `
      <div class="record-grid">
        <div class="rec-item"><span>العمر</span><strong>${rec.age || '—'}</strong></div>
        <div class="rec-item"><span>فصيلة الدم</span><strong>${rec.blood_type || '—'}</strong></div>
        <div class="rec-item"><span>الحساسية</span><strong>${rec.allergies || '—'}</strong></div>
        <div class="rec-item"><span>أمراض مزمنة</span><strong>${rec.chronic || '—'}</strong></div>
        <div class="rec-item" style="grid-column:1/-1"><span>ملاحظات</span><strong>${rec.notes || '—'}</strong></div>
      </div>`;
  } catch { $('patientRecordView').innerHTML = ''; }

  try {
    const res  = await fetch(`${API}/medications/${patient.id}`);
    const meds = await res.json();
    renderMedications(meds, $('patientMedList'), true);
  } catch {}

  showScreen('patientDetail');
};

$('linkPatientForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = $('patientEmailInput').value.trim();
  try {
    const res  = await fetch(`${API}/link-patient`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ doctor_id: currentUser.id, patient_email: email })
    });
    const data = await res.json();
    if (!res.ok) { alert(data.error); return; }
    alert(`✅ تم الربط مع المريض: ${data.patient_name}`);
    $('linkPatientModal').classList.remove('show');
    e.target.reset();
    await loadMyPatients();
  } catch { alert('تعذر الاتصال بالسيرفر'); }
});

// ══════════════════════════════════════════════════════════
//  السجل الطبي
// ══════════════════════════════════════════════════════════
const loadMedicalRecord = async () => {
  if (!currentUser) return;
  try {
    const res = await fetch(`${API}/medical-record/${currentUser.id}`);
    const rec = await res.json();
    $('recAge').value       = rec.age        || '';
    $('recBlood').value     = rec.blood_type || '';
    $('recAllergies').value = rec.allergies  || '';
    $('recChronic').value   = rec.chronic    || '';
    $('recNotes').value     = rec.notes      || '';
  } catch {}
};

$('medicalRecordForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await fetch(`${API}/medical-record/${currentUser.id}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        age: $('recAge').value, blood_type: $('recBlood').value,
        allergies: $('recAllergies').value, chronic: $('recChronic').value,
        notes: $('recNotes').value
      })
    });
    alert('✅ تم حفظ السجل الطبي');
  } catch { alert('فشل الحفظ'); }
});

// ══════════════════════════════════════════════════════════
//  الإعدادات
// ══════════════════════════════════════════════════════════
$('settingsForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!currentUser) return;
  try {
    await fetch(`${API}/settings/${currentUser.id}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        default_time: $('defaultReminderTime').value,
        email_alert:  $('emailAlert').value
      })
    });
    alert('✅ تم حفظ الإعدادات');
  } catch { alert('فشل الحفظ'); }
});

const loadSettings = async () => {
  if (!currentUser) return;
  try {
    const res  = await fetch(`${API}/settings/${currentUser.id}`);
    const data = await res.json();
    $('defaultReminderTime').value = data.default_time || '08:00';
    $('emailAlert').value          = data.email_alert  || 'enabled';
  } catch {}
};

// ══════════════════════════════════════════════════════════
//  إشعارات المتصفح
// ══════════════════════════════════════════════════════════
const requestNotificationPermission = async () => {
  if ('Notification' in window && Notification.permission === 'default') {
    await Notification.requestPermission();
  }
};

const scheduleBrowserNotifications = (meds) => {
  meds.filter(m => !m.taken).forEach(med => {
    const [h, m] = med.time.split(':').map(Number);
    const now    = new Date();
    const target = new Date();
    target.setHours(h, m, 0, 0);
    let diff = target - now;
    if (diff < 0) diff += 24 * 60 * 60 * 1000;

    // تنبيه قبل 5 دقائق
    if (diff > 5 * 60 * 1000) {
      setTimeout(() => {
        if (Notification.permission === 'granted') {
          new Notification('⏰ تذكير قريب', { body: `بعد 5 دقائق: ${med.name} — ${med.dose}` });
        }
      }, diff - 5 * 60 * 1000);
    }

    // تنبيه على الوقت المحدد
    setTimeout(() => {
      if (Notification.permission === 'granted') {
        new Notification('💊 وقت الدواء!', { body: `حان وقت ${med.name} — الجرعة: ${med.dose}` });
      }
    }, diff);
  });
};

// ══════════════════════════════════════════════════════════
//  الشات والرسائل
// ══════════════════════════════════════════════════════════
let chatWithUser = null;
let chatMessages = [];

const loadChatContacts = async () => {
  if (!currentUser) return;
  try {
    const res = await fetch(`${API}/chat/contacts/${currentUser.id}`);
    const contacts = await res.json();
    const list = $('chatContactsList');
    if (!list) return;
    list.innerHTML = '';
    if (!contacts.length) {
      list.innerHTML = '<p style="color:#94a3b8;text-align:center;padding:16px">لا توجد جهات اتصال</p>';
      return;
    }
    contacts.forEach(contact => {
      const div = document.createElement('div');
      div.className = 'contact-item';
      div.innerHTML = `<strong>${contact.name}</strong><p style="font-size:0.85rem;color:#64748b">${contact.email}</p>`;
      div.style.cursor = 'pointer';
      div.addEventListener('click', () => loadChatMessages(contact));
      list.appendChild(div);
    });
  } catch (e) { console.error('خطأ تحميل جهات الاتصال:', e); }
};

const loadChatMessages = async (contact) => {
  chatWithUser = contact;
  try {
    const res = await fetch(`${API}/chat/messages/${currentUser.id}/${contact.id}`);
    chatMessages = await res.json();
    renderChatMessages();
    $('chatInput').focus();
  } catch (e) { console.error('خطأ تحميل الرسائل:', e); }
};

const renderChatMessages = () => {
  const container = $('chatMessagesContainer');
  if (!container) return;
  container.innerHTML = '';
  chatMessages.forEach(msg => {
    const div = document.createElement('div');
    const isMe = msg.sender_id === currentUser.id;
    div.style.cssText = `margin: 8px 0; padding: 12px; border-radius: 8px; max-width: 80%; ${isMe ? 'margin-left: auto; background: #3b82f6; color: white; text-align: right;' : 'background: #e2e8f0; text-align: left;'}`;
    div.textContent = msg.message;
    container.appendChild(div);
  });
  container.scrollTop = container.scrollHeight;
};

const sendChatMessage = async () => {
  if (!chatWithUser || !currentUser) return;
  const input = $('chatInput');
  const msg = input.value.trim();
  if (!msg) return;
  
  try {
    await fetch(`${API}/chat/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sender_id: currentUser.id, receiver_id: chatWithUser.id, message: msg })
    });
    input.value = '';
    await loadChatMessages(chatWithUser);
  } catch (e) { alert('فشل الإرسال'); }
};

if ($('chatSendBtn')) {
  $('chatSendBtn').addEventListener('click', sendChatMessage);
}
if ($('chatInput')) {
  $('chatInput').addEventListener('keypress', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendChatMessage();
    }
  });
}

// ══════════════════════════════════════════════════════════
//  التهيئة
// ══════════════════════════════════════════════════════════
const initialize = async () => {
  if (currentUser) {
    bottomNav.style.display = 'flex';
    await loadSettings();
    await loadChatContacts();
    await loadDashboard();
    requestNotificationPermission();
  } else {
    showScreen('welcome');
  }
};

initialize();
