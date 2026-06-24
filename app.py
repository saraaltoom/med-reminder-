import os, sqlite3, hashlib, random, string
from datetime import datetime, timedelta
from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS

try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    print('python-dotenv not installed; environment variables will be loaded from the OS environment only.')

try:
    from sendgrid import SendGridAPIClient
    from sendgrid.helpers.mail import Mail
    SENDGRID_AVAILABLE = True
except ImportError:
    SendGridAPIClient = None
    Mail = None
    SENDGRID_AVAILABLE = False

app = Flask(__name__, static_folder='.')
CORS(app)

DB = 'medreminder.db'
SENDGRID_KEY = os.getenv('SENDGRID_API_KEY')
SENDER_EMAIL = os.getenv('SENDER_EMAIL')

# ── قاعدة البيانات ─────────────────────────────────────────────────────────
def get_db():
    conn = sqlite3.connect(DB)
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    with get_db() as conn:
        conn.executescript('''
            CREATE TABLE IF NOT EXISTS users (
                id            INTEGER PRIMARY KEY AUTOINCREMENT,
                name          TEXT NOT NULL,
                email         TEXT UNIQUE NOT NULL,
                password      TEXT NOT NULL,
                user_type     TEXT DEFAULT 'patient'
            );
            CREATE TABLE IF NOT EXISTS medications (
                id         INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id    INTEGER NOT NULL,
                name       TEXT NOT NULL,
                dose       TEXT NOT NULL,
                time       TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id)
            );
            CREATE TABLE IF NOT EXISTS doctor_patient (
                id         INTEGER PRIMARY KEY AUTOINCREMENT,
                doctor_id  INTEGER NOT NULL,
                patient_id INTEGER NOT NULL,
                status     TEXT DEFAULT 'pending',
                UNIQUE(doctor_id, patient_id),
                FOREIGN KEY (doctor_id)  REFERENCES users(id),
                FOREIGN KEY (patient_id) REFERENCES users(id)
            );
            CREATE TABLE IF NOT EXISTS settings (
                user_id      INTEGER PRIMARY KEY,
                default_time TEXT DEFAULT '08:00',
                email_alert  TEXT DEFAULT 'enabled',
                FOREIGN KEY (user_id) REFERENCES users(id)
            );
            CREATE TABLE IF NOT EXISTS chat_messages (
                id         INTEGER PRIMARY KEY AUTOINCREMENT,
                sender_id  INTEGER NOT NULL,
                receiver_id INTEGER NOT NULL,
                message    TEXT NOT NULL,
                sent_at    TEXT NOT NULL,
                is_read    INTEGER DEFAULT 0,
                FOREIGN KEY (sender_id)   REFERENCES users(id),
                FOREIGN KEY (receiver_id) REFERENCES users(id)
            );
        ''')

        def ensure_column(table, column, definition):
            cols = [row[1] for row in conn.execute(f"PRAGMA table_info('{table}')")]
            if column not in cols:
                conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")

        # Migrate existing DB schema if the app was updated after first creation.
        ensure_column('users', 'is_verified', 'INTEGER DEFAULT 0')
        ensure_column('users', 'verify_code', 'TEXT')
        ensure_column('users', 'verify_expiry', 'TEXT')
        ensure_column('users', 'age', 'INTEGER')
        ensure_column('users', 'blood_type', 'TEXT')
        ensure_column('users', 'allergies', 'TEXT')
        ensure_column('users', 'chronic', 'TEXT')
        ensure_column('users', 'notes', 'TEXT')

        ensure_column('medications', 'added_by', 'INTEGER')
        ensure_column('medications', 'taken', 'INTEGER DEFAULT 0')
        ensure_column('medications', 'taken_at', 'TEXT')


def hash_pw(pw):
    return hashlib.sha256(pw.encode()).hexdigest()

def make_code(n=6):
    return ''.join(random.choices(string.digits, k=n))

# ── إرسال إيميل عبر SendGrid ──────────────────────────────────────────────
def send_email(to, subject, html):
    if not SENDGRID_AVAILABLE or not SENDGRID_KEY or not SENDER_EMAIL:
        print(f'[DEV EMAIL] To: {to} | Subject: {subject}')
        return False   # False = لم يُرسل فعلياً (وضع تطوير)
    try:
        sg  = SendGridAPIClient(SENDGRID_KEY)
        msg = Mail(from_email=SENDER_EMAIL, to_emails=to,
                   subject=subject, html_content=html)
        sg.send(msg)
        print(f'[EMAIL SENT] To: {to}')
        return True
    except Exception as e:
        print('SendGrid error:', e)
        return False

# ── الصفحة الرئيسية ────────────────────────────────────────────────────────
@app.route('/')
def index():
    return send_from_directory('.', 'index.html')

@app.route('/<path:filename>')
def static_files(filename):
    return send_from_directory('.', filename)

# ══════════════════════════════════════════════════════════════════════════════
#  المصادقة
# ══════════════════════════════════════════════════════════════════════════════
@app.route('/api/signup', methods=['POST'])
def signup():
    d = request.json
    name, email, password = d.get('name','').strip(), d.get('email','').strip(), d.get('password','').strip()
    user_type = d.get('type', 'patient')

    if not all([name, email, password]):
        return jsonify({'error': 'جميع الحقول مطلوبة'}), 400

    code   = make_code()
    expiry = (datetime.now() + timedelta(minutes=15)).isoformat()

    try:
        with get_db() as conn:
            conn.execute(
                'INSERT INTO users (name,email,password,user_type,verify_code,verify_expiry) VALUES (?,?,?,?,?,?)',
                (name, email, hash_pw(password), user_type, code, expiry)
            )
    except sqlite3.IntegrityError:
        return jsonify({'error': 'البريد الإلكتروني مستخدم مسبقاً'}), 409

    html = f'''
    <div dir="rtl" style="font-family:Arial;padding:24px;max-width:500px">
      <h2 style="color:#2563eb">مرحباً {name} 👋</h2>
      <p>شكراً لتسجيلك في <strong>MedReminder</strong>.</p>
      <p>رمز التحقق الخاص بك:</p>
      <div style="font-size:36px;font-weight:bold;letter-spacing:8px;
                  background:#eef2ff;padding:16px;border-radius:12px;
                  text-align:center;color:#1e40af">{code}</div>
      <p style="color:#64748b;font-size:13px">صالح لمدة 15 دقيقة فقط.</p>
    </div>'''

    email_sent = send_email(email, 'رمز التحقق - MedReminder', html)
    response = {'message': 'تم الإرسال، تحقق من بريدك'}
    if not email_sent:
        response['dev_code'] = code
        response['message'] += ' (وضع التطوير: رمز التحقق مرئي محلياً)'
    return jsonify(response)


@app.route('/api/verify-email', methods=['POST'])
def verify_email():
    d = request.json
    email, code = d.get('email','').strip(), d.get('code','').strip()

    with get_db() as conn:
        user = conn.execute('SELECT * FROM users WHERE email=?', (email,)).fetchone()
        if not user:
            return jsonify({'error': 'المستخدم غير موجود'}), 404
        if user['is_verified']:
            return jsonify({'message': 'تم التحقق مسبقاً'})
        if user['verify_code'] != code:
            return jsonify({'error': 'الرمز غير صحيح'}), 400
        if datetime.fromisoformat(user['verify_expiry']) < datetime.now():
            return jsonify({'error': 'انتهت صلاحية الرمز'}), 400
        conn.execute('UPDATE users SET is_verified=1, verify_code=NULL WHERE email=?', (email,))

    return jsonify({'message': 'تم التحقق بنجاح! يمكنك تسجيل الدخول'})


@app.route('/api/login', methods=['POST'])
def login():
    d = request.json
    email, password = d.get('email','').strip(), d.get('password','').strip()

    with get_db() as conn:
        user = conn.execute(
            'SELECT * FROM users WHERE email=? AND password=?',
            (email, hash_pw(password))
        ).fetchone()

    if not user:
        return jsonify({'error': 'البريد أو كلمة المرور غير صحيحة'}), 401
    if not user['is_verified']:
        return jsonify({'error': 'يرجى التحقق من بريدك الإلكتروني أولاً', 'need_verify': True, 'email': email}), 403

    return jsonify({
        'id': user['id'], 'name': user['name'],
        'email': user['email'], 'type': user['user_type']
    })

# ══════════════════════════════════════════════════════════════════════════════
#  السجل الطبي
# ══════════════════════════════════════════════════════════════════════════════
@app.route('/api/medical-record/<int:user_id>', methods=['GET'])
def get_record(user_id):
    with get_db() as conn:
        u = conn.execute('SELECT age,blood_type,allergies,chronic,notes FROM users WHERE id=?', (user_id,)).fetchone()
    return jsonify(dict(u) if u else {})

@app.route('/api/medical-record/<int:user_id>', methods=['POST'])
def save_record(user_id):
    d = request.json
    with get_db() as conn:
        conn.execute('''UPDATE users SET age=?,blood_type=?,allergies=?,chronic=?,notes=? WHERE id=?''',
                     (d.get('age'), d.get('blood_type'), d.get('allergies'),
                      d.get('chronic'), d.get('notes'), user_id))
    return jsonify({'message': 'تم حفظ السجل الطبي'})

# ══════════════════════════════════════════════════════════════════════════════
#  الأدوية
# ══════════════════════════════════════════════════════════════════════════════
@app.route('/api/medications/<int:user_id>', methods=['GET'])
def get_medications(user_id):
    with get_db() as conn:
        meds = conn.execute(
            '''SELECT m.*, u.name as added_by_name
               FROM medications m
               LEFT JOIN users u ON u.id = m.added_by
               WHERE m.user_id=? ORDER BY m.time''',
            (user_id,)
        ).fetchall()
    return jsonify([dict(m) for m in meds])

@app.route('/api/medications', methods=['POST'])
def add_medication():
    d = request.json
    user_id  = d.get('user_id')
    added_by = d.get('added_by', user_id)
    name, dose, time = d.get('name','').strip(), d.get('dose','').strip(), d.get('time','').strip()

    if not all([user_id, name, dose, time]):
        return jsonify({'error': 'جميع الحقول مطلوبة'}), 400

    with get_db() as conn:
        cur = conn.execute(
            'INSERT INTO medications (user_id,added_by,name,dose,time) VALUES (?,?,?,?,?)',
            (user_id, added_by, name, dose, time)
        )

    # إرسال إيميل للمريض إذا الدكتور هو من أضاف
    if added_by != user_id:
        with get_db() as conn:
            patient = conn.execute('SELECT name,email FROM users WHERE id=?', (user_id,)).fetchone()
            doctor  = conn.execute('SELECT name FROM users WHERE id=?', (added_by,)).fetchone()
        if patient and patient['email']:
            html = f'''<div dir="rtl" style="font-family:Arial;padding:24px">
              <h2 style="color:#2563eb">دواء جديد أضافه طبيبك 💊</h2>
              <p>مرحباً {patient['name']}، قام د. {doctor['name']} بإضافة:</p>
              <table style="width:100%;border-collapse:collapse">
                <tr><td style="padding:8px;background:#eef2ff"><strong>الدواء</strong></td><td style="padding:8px">{name}</td></tr>
                <tr><td style="padding:8px;background:#eef2ff"><strong>الجرعة</strong></td><td style="padding:8px">{dose}</td></tr>
                <tr><td style="padding:8px;background:#eef2ff"><strong>الوقت</strong></td><td style="padding:8px">{time}</td></tr>
              </table>
            </div>'''
            send_email(patient['email'], f'دواء جديد: {name} - MedReminder', html)

    return jsonify({'id': cur.lastrowid, 'name': name, 'dose': dose, 'time': time})

@app.route('/api/medications/<int:med_id>', methods=['DELETE'])
def delete_medication(med_id):
    with get_db() as conn:
        conn.execute('DELETE FROM medications WHERE id=?', (med_id,))
    return jsonify({'message': 'تم الحذف'})

@app.route('/api/medications/<int:med_id>/taken', methods=['POST'])
def mark_taken(med_id):
    with get_db() as conn:
        conn.execute('UPDATE medications SET taken=1, taken_at=? WHERE id=?',
                     (datetime.now().isoformat(), med_id))
    return jsonify({'message': 'تم التأكيد'})

# ══════════════════════════════════════════════════════════════════════════════
#  ربط الدكتور بالمريض
# ══════════════════════════════════════════════════════════════════════════════
@app.route('/api/link-patient', methods=['POST'])
def link_patient():
    d = request.json
    doctor_id    = d.get('doctor_id')
    patient_email = d.get('patient_email','').strip()

    with get_db() as conn:
        patient = conn.execute('SELECT * FROM users WHERE email=? AND user_type="patient"',
                               (patient_email,)).fetchone()
        if not patient:
            return jsonify({'error': 'لم يتم العثور على مريض بهذا البريد'}), 404

        try:
            conn.execute('INSERT INTO doctor_patient (doctor_id,patient_id) VALUES (?,?)',
                         (doctor_id, patient['id']))
        except sqlite3.IntegrityError:
            return jsonify({'error': 'المريض مرتبط بك مسبقاً'}), 409

        doctor = conn.execute('SELECT name FROM users WHERE id=?', (doctor_id,)).fetchone()

    html = f'''<div dir="rtl" style="font-family:Arial;padding:24px">
      <h2 style="color:#2563eb">طلب ربط من طبيب 🩺</h2>
      <p>مرحباً {patient['name']}، قام د. {doctor['name']} بربط حسابه معك على MedReminder.</p>
      <p>سيتمكن من متابعة أدويتك وإضافة وصفات جديدة.</p>
    </div>'''
    send_email(patient['email'], f'د. {doctor["name"]} يتابعك الآن - MedReminder', html)

    return jsonify({'message': 'تم الربط بنجاح', 'patient_name': patient['name'], 'patient_id': patient['id']})

@app.route('/api/my-patients/<int:doctor_id>', methods=['GET'])
def my_patients(doctor_id):
    with get_db() as conn:
        rows = conn.execute('''
            SELECT u.id, u.name, u.email, u.age, u.blood_type, u.chronic
            FROM doctor_patient dp
            JOIN users u ON u.id = dp.patient_id
            WHERE dp.doctor_id=?
        ''', (doctor_id,)).fetchall()
    return jsonify([dict(r) for r in rows])

@app.route('/api/my-doctor/<int:patient_id>', methods=['GET'])
def my_doctor(patient_id):
    with get_db() as conn:
        rows = conn.execute('''
            SELECT u.id, u.name, u.email
            FROM doctor_patient dp
            JOIN users u ON u.id = dp.doctor_id
            WHERE dp.patient_id=?
        ''', (patient_id,)).fetchall()
    return jsonify([dict(r) for r in rows])

# ══════════════════════════════════════════════════════════════════════════════
#  الإعدادات
# ══════════════════════════════════════════════════════════════════════════════
@app.route('/api/settings/<int:user_id>', methods=['GET'])
def get_settings(user_id):
    with get_db() as conn:
        s = conn.execute('SELECT * FROM settings WHERE user_id=?', (user_id,)).fetchone()
    return jsonify(dict(s) if s else {'default_time': '08:00', 'email_alert': 'enabled'})

@app.route('/api/settings/<int:user_id>', methods=['POST'])
def save_settings(user_id):
    d = request.json
    with get_db() as conn:
        conn.execute('''INSERT INTO settings (user_id,default_time,email_alert) VALUES (?,?,?)
                        ON CONFLICT(user_id) DO UPDATE SET
                        default_time=excluded.default_time, email_alert=excluded.email_alert''',
                     (user_id, d.get('default_time','08:00'), d.get('email_alert','enabled')))
    return jsonify({'message': 'تم الحفظ'})

# ══════════════════════════════════════════════════════════════════════════════
#  الشات والرسائل
# ══════════════════════════════════════════════════════════════════════════════
@app.route('/api/chat/send', methods=['POST'])
def send_message():
    d = request.json
    sender_id = d.get('sender_id')
    receiver_id = d.get('receiver_id')
    message = d.get('message','').strip()
    
    if not all([sender_id, receiver_id, message]):
        return jsonify({'error': 'جميع الحقول مطلوبة'}), 400
    
    with get_db() as conn:
        cur = conn.execute(
            'INSERT INTO chat_messages (sender_id, receiver_id, message, sent_at) VALUES (?,?,?,?)',
            (sender_id, receiver_id, message, datetime.now().isoformat())
        )
        msg_id = cur.lastrowid
    
    return jsonify({'id': msg_id, 'sent_at': datetime.now().isoformat()})

@app.route('/api/chat/messages/<int:user_id>/<int:other_id>', methods=['GET'])
def get_chat_messages(user_id, other_id):
    with get_db() as conn:
        messages = conn.execute('''
            SELECT * FROM chat_messages 
            WHERE (sender_id=? AND receiver_id=?) OR (sender_id=? AND receiver_id=?)
            ORDER BY sent_at ASC
        ''', (user_id, other_id, other_id, user_id)).fetchall()
        
        # Mark messages as read
        conn.execute('UPDATE chat_messages SET is_read=1 WHERE receiver_id=? AND sender_id=?',
                     (user_id, other_id))
    
    return jsonify([dict(m) for m in messages])

@app.route('/api/chat/contacts/<int:user_id>', methods=['GET'])
def get_chat_contacts(user_id):
    with get_db() as conn:
        if user_id:
            user = conn.execute('SELECT user_type FROM users WHERE id=?', (user_id,)).fetchone()
            user_type = user['user_type'] if user else None
        
        if user_type == 'patient':
            # المريض يرى الأطباء المرتبطين به
            rows = conn.execute('''
                SELECT DISTINCT u.id, u.name, u.email
                FROM doctor_patient dp
                JOIN users u ON u.id = dp.doctor_id
                WHERE dp.patient_id=?
            ''', (user_id,)).fetchall()
        else:
            # الطبيب/الممرضة يرى مرضاهم
            rows = conn.execute('''
                SELECT DISTINCT u.id, u.name, u.email
                FROM doctor_patient dp
                JOIN users u ON u.id = dp.patient_id
                WHERE dp.doctor_id=?
            ''', (user_id,)).fetchall()
    
    return jsonify([dict(r) for r in rows])

# ══════════════════════════════════════════════════════════════════════════════
#  التحقق من السجل الطبي
# ══════════════════════════════════════════════════════════════════════════════
@app.route('/api/medical-record/<int:user_id>/status', methods=['GET'])
def check_medical_record_status(user_id):
    with get_db() as conn:
        u = conn.execute('SELECT age, blood_type FROM users WHERE id=?', (user_id,)).fetchone()
    
    is_complete = bool(u and u['age'] and u['blood_type'])
    return jsonify({'complete': is_complete})

if __name__ == '__main__':
    init_db()
    app.run(debug=True, port=5000)