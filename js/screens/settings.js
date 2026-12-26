/* ═══════════════════════════════════════════════════════
   NOVA Support Pool — Settings Screen  (Part K Redesign)
   ═══════════════════════════════════════════════════════ */

import { state }       from '../state.js';
import { t }           from '../i18n.js?v=20261226b';
import { esc, avatarGradient, fbDec } from '../utils.js';
import { on }          from '../events.js';
import { writeDB }     from '../firebase.js';
import { setTheme, getTheme } from '../features/theme.js';
import { trustLevel }  from '../features/trust.js';
import { openModal, closeModal } from '../components/modal.js';
import { toast }       from '../components/toast.js';

const LANG_FLAGS = { de:'🇩🇪',en:'🇬🇧',id:'🇮🇩',it:'🇮🇹',es:'🇪🇸',tr:'🇹🇷',ar:'🇸🇦',zh:'🇨🇳',ja:'🇯🇵',pl:'🇵🇱' };
const LANG_NAMES = { de:'Deutsch',en:'English',id:'Bahasa',it:'Italiano',es:'Español',tr:'Türkçe',ar:'العربية',zh:'中文',ja:'日本語',pl:'Polski' };

// Persist open/close state across DB-triggered re-renders
let _langOpen   = false;
let _openFaqIds = new Set();

// PIN flow state
let _pinBuf   = '';
let _pinStep  = 'new';   // 'new' | 'confirm'
let _pinFirst = '';
let _pinFlow  = 'set';   // 'set' | 'change' | 'disable'
let _pinTimer = null;
const PIN_LEN = 4;

// Scope queries to the currently visible PIN modal — avoids stale #pin-dots
// from a closing modal that hasn't finished its CSS transition yet.
function _getPinModal() {
  return document.querySelector('.modal-backdrop.open[data-modal="settings-pin"]')
      || document.querySelector('.modal-backdrop[data-modal="settings-pin"]');
}

// ── Privacy content ────────────────────────────────────────
const PRIVACY = {
  de: { title: '🔒 Datenschutz', sections: [
    ['Verantwortlicher',        'Diese App wird privat betrieben. Es gibt keinen kommerziellen Hintergrund.'],
    ['Gespeicherte Daten',      'Dein TikTok-Nutzername, Support-Statistiken (gegeben/erhalten), Gruppenname und Aktivitätsdaten werden in einer Firebase-Datenbank gespeichert.'],
    ['Datenspeicherung',        'Alle Daten liegen in Google Firebase. Es gibt keine Weitergabe an Dritte.'],
    ['Lokale Speicherung',      'Anmeldung, Spracheinstellung und Theme werden im localStorage deines Browsers gespeichert.'],
    ['Deine Rechte',            'Du kannst jederzeit die Löschung deines Accounts beantragen — wende dich an den Admin.'],
    ['Push-Benachrichtigungen', 'Push-Benachrichtigungen sind freiwillig. Du kannst sie im Browser jederzeit deaktivieren.'],
    ['Haftungsausschluss',      'Diese App ist kein offizielles TikTok-Produkt und steht in keiner Verbindung zu TikTok Ltd.'],
  ]},
  en: { title: '🔒 Privacy Policy', sections: [
    ['Responsible Party',    'This app is privately operated with no commercial background.'],
    ['Stored Data',          'Your TikTok username, support stats (given/received), group and activity data are stored in Firebase.'],
    ['Data Storage',         'All data is stored in Google Firebase. No third parties have access.'],
    ['Local Storage',        'Your login session, language and theme are stored in browser localStorage.'],
    ['Your Rights',          'You can request deletion of your account at any time — contact the admin.'],
    ['Push Notifications',   'Push notifications are optional and can be disabled in your browser at any time.'],
    ['Disclaimer',           'This app is not an official TikTok product and has no connection to TikTok Ltd.'],
  ]},
  id: { title: '🔒 Kebijakan Privasi', sections: [
    ['Pengelola',           'Aplikasi ini dioperasikan secara pribadi tanpa latar belakang komersial.'],
    ['Data yang Disimpan',  'Nama pengguna TikTok, statistik support (diberikan/diterima), nama grup, dan data aktivitas disimpan di database Firebase.'],
    ['Penyimpanan Data',    'Semua data disimpan di Google Firebase. Tidak ada data yang dibagikan ke pihak ketiga.'],
    ['Penyimpanan Lokal',   'Login, pengaturan bahasa, dan tema disimpan di localStorage browser kamu.'],
    ['Hak Kamu',            'Kamu dapat meminta penghapusan akun kapan saja — hubungi admin.'],
    ['Notifikasi Push',     'Notifikasi push bersifat opsional dan dapat dinonaktifkan di browser kapan saja.'],
    ['Penyangkalan',        'Aplikasi ini bukan produk TikTok resmi dan tidak berafiliasi dengan TikTok Ltd.'],
  ]},
  it: { title: '🔒 Privacy', sections: [
    ['Responsabile',        'Questa app è gestita privatamente senza scopo commerciale.'],
    ['Dati Memorizzati',    'Il tuo nome utente TikTok, le statistiche di supporto (dati/ricevuti), il nome del gruppo e i dati di attività sono memorizzati in Firebase.'],
    ['Archiviazione Dati',  'Tutti i dati sono archiviati in Google Firebase. Nessun dato viene condiviso con terze parti.'],
    ['Archiviazione Locale','Il login, la lingua e il tema sono salvati nel localStorage del browser.'],
    ['I Tuoi Diritti',      "Puoi richiedere la cancellazione del tuo account in qualsiasi momento — contatta l'admin."],
    ['Notifiche Push',      'Le notifiche push sono facoltative e possono essere disattivate nel browser in qualsiasi momento.'],
    ['Disclaimer',          'Questa app non è un prodotto ufficiale di TikTok e non ha alcuna connessione con TikTok Ltd.'],
  ]},
  es: { title: '🔒 Privacidad', sections: [
    ['Responsable',               'Esta app es operada de forma privada sin fines comerciales.'],
    ['Datos Almacenados',         'Tu nombre de usuario de TikTok, estadísticas de soporte (dados/recibidos), nombre de grupo y datos de actividad se almacenan en Firebase.'],
    ['Almacenamiento de Datos',   'Todos los datos se almacenan en Google Firebase. No se comparten datos con terceros.'],
    ['Almacenamiento Local',      'El inicio de sesión, el idioma y el tema se guardan en el localStorage del navegador.'],
    ['Tus Derechos',              'Puedes solicitar la eliminación de tu cuenta en cualquier momento — contacta al admin.'],
    ['Notificaciones Push',       'Las notificaciones push son opcionales y se pueden desactivar en el navegador en cualquier momento.'],
    ['Aviso Legal',               'Esta app no es un producto oficial de TikTok y no tiene ninguna conexión con TikTok Ltd.'],
  ]},
  tr: { title: '🔒 Gizlilik', sections: [
    ['Sorumlu',            'Bu uygulama ticari bir amacı olmaksızın özel olarak işletilmektedir.'],
    ['Saklanan Veriler',   "TikTok kullanıcı adın, destek istatistiklerin (verilen/alınan), grup adın ve aktivite verilerin Firebase'de saklanır."],
    ['Veri Depolama',      "Tüm veriler Google Firebase'de saklanır. Üçüncü taraflarla paylaşılmaz."],
    ['Yerel Depolama',     "Giriş, dil ayarı ve tema tarayıcının localStorage'ında saklanır."],
    ['Haklarınız',         'Hesabınızın silinmesini istediğiniz zaman talep edebilirsiniz — admin ile iletişime geçin.'],
    ['Push Bildirimleri',  'Push bildirimleri isteğe bağlıdır ve tarayıcıda istediğiniz zaman devre dışı bırakılabilir.'],
    ['Feragatname',        'Bu uygulama resmi bir TikTok ürünü değildir ve TikTok Ltd. ile hiçbir bağlantısı yoktur.'],
  ]},
  ar: { title: '🔒 الخصوصية', sections: [
    ['المسؤول',          'يتم تشغيل هذا التطبيق بشكل خاص دون أي خلفية تجارية.'],
    ['البيانات المخزنة', 'يتم تخزين اسم مستخدم TikTok وإحصاءات الدعم (المُعطى/المُستلم) واسم المجموعة وبيانات النشاط في قاعدة بيانات Firebase.'],
    ['تخزين البيانات',   'جميع البيانات مخزنة في Google Firebase. لا تتم مشاركة أي بيانات مع أطراف ثالثة.'],
    ['التخزين المحلي',   'يتم تخزين تسجيل الدخول وإعداد اللغة والسمة في localStorage المتصفح.'],
    ['حقوقك',           'يمكنك طلب حذف حسابك في أي وقت — تواصل مع المسؤول.'],
    ['إشعارات الدفع',   'إشعارات الدفع اختيارية ويمكن تعطيلها في المتصفح في أي وقت.'],
    ['إخلاء المسؤولية', 'هذا التطبيق ليس منتجاً رسمياً لـ TikTok وليس له أي صلة بـ TikTok Ltd.'],
  ]},
  zh: { title: '🔒 隐私政策', sections: [
    ['负责方',   '本应用程序由个人私下运营，无商业目的。'],
    ['存储数据', '您的TikTok用户名、支持统计数据（已给/已收）、群组名称和活动数据存储在Firebase数据库中。'],
    ['数据存储', '所有数据存储在Google Firebase中，不与第三方共享。'],
    ['本地存储', '登录信息、语言设置和主题保存在浏览器的localStorage中。'],
    ['您的权利', '您可以随时申请删除账户——请联系管理员。'],
    ['推送通知', '推送通知是可选的，可以随时在浏览器中禁用。'],
    ['免责声明', '本应用程序不是TikTok的官方产品，与TikTok Ltd.没有任何关联。'],
  ]},
  ja: { title: '🔒 プライバシーポリシー', sections: [
    ['運営者',           'このアプリは商業目的なく個人によって運営されています。'],
    ['保存データ',       'TikTokのユーザー名、サポート統計（与えた/受け取った）、グループ名、活動データがFirebaseに保存されます。'],
    ['データ保管',       'すべてのデータはGoogle Firebaseに保管されます。第三者への提供はありません。'],
    ['ローカル保存',     'ログイン情報、言語設定、テーマはブラウザのlocalStorageに保存されます。'],
    ['あなたの権利',     'いつでもアカウントの削除を申請できます — 管理者にご連絡ください。'],
    ['プッシュ通知',     'プッシュ通知は任意であり、ブラウザでいつでも無効にできます。'],
    ['免責事項',         'このアプリはTikTokの公式製品ではなく、TikTok Ltd.とは一切関係ありません。'],
  ]},
  pl: { title: '🔒 Polityka prywatności', sections: [
    ['Odpowiedzialny',       'Ta aplikacja jest prowadzona prywatnie bez celu komercyjnego.'],
    ['Przechowywane dane',   'Twoja nazwa użytkownika TikTok, statystyki wsparcia (udzielone/otrzymane), nazwa grupy i dane aktywności są przechowywane w bazie danych Firebase.'],
    ['Przechowywanie danych','Wszystkie dane są przechowywane w Google Firebase. Żadne dane nie są udostępniane stronom trzecim.'],
    ['Lokalne przechowywanie','Dane logowania, ustawienie języka i motyw są zapisywane w localStorage przeglądarki.'],
    ['Twoje prawa',          'Możesz w każdej chwili złożyć wniosek o usunięcie konta — skontaktuj się z adminem.'],
    ['Powiadomienia push',   'Powiadomienia push są opcjonalne i można je wyłączyć w przeglądarce w dowolnym momencie.'],
    ['Zastrzeżenie',         'Ta aplikacja nie jest oficjalnym produktem TikTok i nie ma żadnego związku z TikTok Ltd.'],
  ]},
};

const _chevSVG = `<svg class="settings-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>`;

const HOMESCREEN = {
  de: {
    ios: [
      'Seite in <strong>Safari</strong> öffnen',
      'Teilen-Symbol <strong>□↑</strong> antippen',
      '→ <strong>„Zum Home-Bildschirm"</strong> wählen',
      '→ <strong>„Hinzufügen"</strong> bestätigen',
    ],
    and: [
      'Seite in <strong>Chrome</strong> öffnen',
      'Menü <strong>⋮</strong> oben rechts antippen',
      '→ <strong>„App installieren"</strong> oder <strong>„Zum Startbildschirm"</strong>',
      '→ <strong>„Hinzufügen"</strong> bestätigen',
    ],
  },
  en: {
    ios: [
      'Open page in <strong>Safari</strong>',
      'Tap the share icon <strong>□↑</strong>',
      '→ Select <strong>"Add to Home Screen"</strong>',
      '→ Confirm <strong>"Add"</strong>',
    ],
    and: [
      'Open page in <strong>Chrome</strong>',
      'Tap the menu <strong>⋮</strong> top right',
      '→ Select <strong>"Install app"</strong> or <strong>"Add to Home Screen"</strong>',
      '→ Confirm <strong>"Add"</strong>',
    ],
  },
  id: {
    ios: [
      'Buka halaman di <strong>Safari</strong>',
      'Ketuk ikon bagikan <strong>□↑</strong>',
      '→ Pilih <strong>"Tambahkan ke Layar Utama"</strong>',
      '→ Konfirmasi <strong>"Tambah"</strong>',
    ],
    and: [
      'Buka halaman di <strong>Chrome</strong>',
      'Ketuk menu <strong>⋮</strong> kanan atas',
      '→ Pilih <strong>"Instal aplikasi"</strong> atau <strong>"Tambahkan ke Layar Utama"</strong>',
      '→ Konfirmasi <strong>"Tambah"</strong>',
    ],
  },
  it: {
    ios: [
      'Apri la pagina in <strong>Safari</strong>',
      'Tocca l\'icona di condivisione <strong>□↑</strong>',
      '→ Seleziona <strong>"Aggiungi alla schermata Home"</strong>',
      '→ Conferma <strong>"Aggiungi"</strong>',
    ],
    and: [
      'Apri la pagina in <strong>Chrome</strong>',
      'Tocca il menu <strong>⋮</strong> in alto a destra',
      '→ Seleziona <strong>"Installa app"</strong> o <strong>"Aggiungi alla schermata Home"</strong>',
      '→ Conferma <strong>"Aggiungi"</strong>',
    ],
  },
  es: {
    ios: [
      'Abre la página en <strong>Safari</strong>',
      'Toca el icono de compartir <strong>□↑</strong>',
      '→ Selecciona <strong>"Añadir a pantalla de inicio"</strong>',
      '→ Confirma <strong>"Añadir"</strong>',
    ],
    and: [
      'Abre la página en <strong>Chrome</strong>',
      'Toca el menú <strong>⋮</strong> arriba a la derecha',
      '→ Selecciona <strong>"Instalar app"</strong> o <strong>"Añadir a pantalla de inicio"</strong>',
      '→ Confirma <strong>"Añadir"</strong>',
    ],
  },
  tr: {
    ios: [
      '<strong>Safari</strong>\'de sayfayı aç',
      'Paylaş simgesine <strong>□↑</strong> dokun',
      '→ <strong>"Ana Ekrana Ekle"</strong>yi seç',
      '→ <strong>"Ekle"</strong>yi onayla',
    ],
    and: [
      '<strong>Chrome</strong>\'da sayfayı aç',
      'Sağ üstteki menüye <strong>⋮</strong> dokun',
      '→ <strong>"Uygulamayı yükle"</strong> veya <strong>"Ana Ekrana Ekle"</strong>yi seç',
      '→ <strong>"Ekle"</strong>yi onayla',
    ],
  },
  ar: {
    ios: [
      'افتح الصفحة في <strong>Safari</strong>',
      'اضغط على أيقونة المشاركة <strong>□↑</strong>',
      '→ اختر <strong>«إضافة إلى الشاشة الرئيسية»</strong>',
      '→ أكّد <strong>«إضافة»</strong>',
    ],
    and: [
      'افتح الصفحة في <strong>Chrome</strong>',
      'اضغط على القائمة <strong>⋮</strong> أعلى اليمين',
      '→ اختر <strong>«تثبيت التطبيق»</strong> أو <strong>«إضافة إلى الشاشة الرئيسية»</strong>',
      '→ أكّد <strong>«إضافة»</strong>',
    ],
  },
  zh: {
    ios: [
      '在 <strong>Safari</strong> 中打开页面',
      '点击分享图标 <strong>□↑</strong>',
      '→ 选择 <strong>"添加到主屏幕"</strong>',
      '→ 确认 <strong>"添加"</strong>',
    ],
    and: [
      '在 <strong>Chrome</strong> 中打开页面',
      '点击右上角菜单 <strong>⋮</strong>',
      '→ 选择 <strong>"安装应用"</strong> 或 <strong>"添加到主屏幕"</strong>',
      '→ 确认 <strong>"添加"</strong>',
    ],
  },
  ja: {
    ios: [
      '<strong>Safari</strong> でページを開く',
      '共有ボタン <strong>□↑</strong> をタップ',
      '→ <strong>「ホーム画面に追加」</strong>を選ぶ',
      '→ <strong>「追加」</strong>で確認',
    ],
    and: [
      '<strong>Chrome</strong> でページを開く',
      '右上のメニュー <strong>⋮</strong> をタップ',
      '→ <strong>「アプリをインストール」</strong>または<strong>「ホーム画面に追加」</strong>を選ぶ',
      '→ <strong>「追加」</strong>で確認',
    ],
  },
  pl: {
    ios: [
      'Otwórz stronę w <strong>Safari</strong>',
      'Dotknij ikony udostępniania <strong>□↑</strong>',
      '→ Wybierz <strong>„Dodaj do ekranu głównego"</strong>',
      '→ Potwierdź <strong>„Dodaj"</strong>',
    ],
    and: [
      'Otwórz stronę w <strong>Chrome</strong>',
      'Dotknij menu <strong>⋮</strong> w prawym górnym rogu',
      '→ Wybierz <strong>„Zainstaluj aplikację"</strong> lub <strong>„Dodaj do ekranu głównego"</strong>',
      '→ Potwierdź <strong>„Dodaj"</strong>',
    ],
  },
};

export function render() {
  const el = document.getElementById('screen-settings');
  if (!el) return;

  const cu    = state.currentUser;
  const u     = state.db.members?.[cu] || {};
  const theme = getTheme();
  const tl    = cu ? trustLevel(cu) : null;
  const initial = (cu || '?').slice(0, 2).toUpperCase();
  const gradient = cu ? avatarGradient(cu) : 'var(--gradient-primary)';
  const given  = u.stats?.given || 0;
  const recv   = u.stats?.received || 0;
  const bal    = given - recv;

  el.innerHTML = `
    <div class="settings-page">

      <!-- ── User card ─────────────────────────────────── -->
      <div class="settings-user-card card--glass">
        <div class="settings-user-card__avatar" style="background:${u.avatar ? 'transparent' : gradient}">${u.avatar ? `<img src="${esc(u.avatar)}" alt="${initial}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;display:block">` : initial}</div>
        <div class="settings-user-card__info">
          <div class="settings-user-card__name">${esc(u.name || fbDec(cu) || '–')}</div>
          <div class="settings-user-card__handle">@${esc(fbDec(cu) || '–')}</div>
          ${tl ? `<div class="settings-user-card__trust" style="color:${tl.color}">${tl.icon} ${tl.label}</div>` : ''}
        </div>
        <div class="settings-user-card__stats">
          <div class="settings-user-card__stat">
            <div class="settings-user-card__stat-val">${given}</div>
            <div class="settings-user-card__stat-label">${(t('pGiven') || 'Gegeben').toLowerCase()}</div>
          </div>
          <div class="settings-user-card__stat-div"></div>
          <div class="settings-user-card__stat">
            <div class="settings-user-card__stat-val ${bal >= 0 ? 'pos' : 'neg'}">${bal >= 0 ? '+' : ''}${bal}</div>
            <div class="settings-user-card__stat-label">Balance</div>
          </div>
        </div>
      </div>

      <!-- ── Design ──────────────────────────────────────── -->
      <div class="settings-group">
        <div class="settings-group__label">${t('settingsDesign')}</div>
        <div class="settings-group__card">
          <div class="settings-row-item">
            <div class="settings-row-item__icon">🎨</div>
            <div class="settings-row-item__body">
              <div class="settings-row-item__label">${t('themeLabel') || 'Theme'}</div>
            </div>
            <div class="settings-theme-seg">
              <button class="seg-btn seg-btn--lbl ${theme==='light'?'seg-btn--active':''}"
                data-action="settings:theme" data-theme="light">${t('themeLight')}</button>
              <button class="seg-btn seg-btn--lbl ${theme==='dark'?'seg-btn--active':''}"
                data-action="settings:theme" data-theme="dark">${t('themeDark')}</button>
              <button class="seg-btn seg-btn--lbl ${theme==='auto'?'seg-btn--active':''}"
                data-action="settings:theme" data-theme="auto">${t('themeAuto')}</button>
            </div>
          </div>
        </div>
      </div>

      <!-- ── Sprache ─────────────────────────────────────── -->
      <div class="settings-group">
        <div class="settings-group__label">${t('settingsLangLabel')}</div>
        <div class="settings-group__card">
          <div class="settings-row-item settings-row-item--tap" data-action="settings:lang-toggle">
            <div class="settings-row-item__icon">🌍</div>
            <div class="settings-row-item__body">
              <div class="settings-row-item__label">${t('settingsLangChoose')}</div>
              <div class="settings-row-item__sub">${LANG_FLAGS[state.lang] || '🌍'} ${LANG_NAMES[state.lang] || state.lang}</div>
            </div>
            <svg class="settings-chevron" id="lang-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
          </div>
          <div class="settings-lang-panel hidden" id="settings-lang-panel">
            <div class="settings-lang-grid">
              ${Object.entries(LANG_FLAGS).map(([code, flag]) => `
                <button class="lang-chip ${state.lang === code ? 'lang-chip--active' : ''}"
                  data-action="lang:set" data-lang="${code}" aria-label="${LANG_NAMES[code]}">
                  ${flag} ${LANG_NAMES[code]}
                </button>
              `).join('')}
            </div>
          </div>
        </div>
      </div>

      <!-- ── Ankündigungen ─────────────────────────────────── -->
      ${_renderBroadcastSection(cu)}

      <!-- ── Benachrichtigungen ──────────────────────────── -->
      ${(() => {
        const pushGranted = typeof Notification !== 'undefined' && Notification.permission === 'granted';
        const hasFcmToken = !!state.db?.members?.[cu]?.fcmToken;
        const pushIsActive = pushGranted && hasFcmToken;
        const isIosBrowser = /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.navigator.standalone;
        return `
        <div class="settings-group">
          <div class="settings-group__label">${t('setSecNotif') || 'Benachrichtigungen'}</div>
          <div class="settings-group__card">
            <div class="settings-row-item">
              <div class="settings-row-item__icon">🔔</div>
              <div class="settings-row-item__body">
                <div class="settings-row-item__label">${t('pushTitle') || 'Push-Nachrichten'}</div>
                <div class="settings-row-item__sub">${
                  isIosBrowser
                    ? (t('pushIosHint') || 'App zum Home-Bildschirm hinzufügen')
                    : pushIsActive
                      ? (t('pushActiveDesc') || 'Push-Nachrichten sind aktiv')
                      : (t('pushDesc') || 'Werde benachrichtigt bei neuen Supports')
                }</div>
              </div>
              <button class="btn btn--sm ${pushIsActive ? 'btn--success' : 'btn--ghost'}" data-action="settings:push" ${isIosBrowser ? 'disabled' : ''}>
                ${pushIsActive ? (t('pushActive') || '✓ Aktiv') : (t('pushActivate') || 'Aktivieren')}
              </button>
            </div>
          </div>
        </div>`;
      })()}

      <!-- ── Account ─────────────────────────────────────── -->
      <div class="settings-group">
        <div class="settings-group__label">${t('settingsAccount')}</div>
        <div class="settings-group__card">
          <div class="settings-row-item">
            <div class="settings-row-item__icon">👤</div>
            <div class="settings-row-item__body">
              <div class="settings-row-item__label">${t('settingsLoggedAs')}</div>
              <div class="settings-row-item__sub">@${esc(fbDec(cu) || '–')}</div>
            </div>
          </div>
          <div class="settings-group__divider"></div>
          <div class="settings-row-item settings-row-item--tap" data-action="settings:pin">
            <div class="settings-row-item__icon">🔑</div>
            <div class="settings-row-item__body">
              <div class="settings-row-item__label">${t('pinProtect') || 'PIN-Schutz'}</div>
              <div class="settings-row-item__sub">${u.memberPin ? t('pinActiveSub') : t('pinSetupHint')}</div>
            </div>
            ${_chevSVG}
          </div>
          <div class="settings-group__divider"></div>
          <div class="settings-row-item settings-row-item--tap settings-row-item--danger" data-action="settings:logout">
            <div class="settings-row-item__icon">🚪</div>
            <div class="settings-row-item__body">
              <div class="settings-row-item__label">${t('logout') || 'Abmelden'}</div>
            </div>
            ${_chevSVG}
          </div>
        </div>
      </div>

      <!-- ── Freunde werben ─────────────────────────────── -->
      <div class="settings-group">
        <div class="settings-group__label">${t('referSection') || 'Empfehlen'}</div>
        <div class="settings-group__card">
          <div class="settings-row-item settings-row-item--tap" data-action="settings:refer">
            <div class="settings-row-item__icon">🎉</div>
            <div class="settings-row-item__body">
              <div class="settings-row-item__label">${t('referTitle') || 'Freunde einladen'}</div>
              <div class="settings-row-item__sub">${t('referSub') || 'Text & Link teilen — Pool stärken'}</div>
            </div>
            ${_chevSVG}
          </div>
        </div>
      </div>

      <!-- ── FAQ Accordion ───────────────────────────────── -->
      <div class="settings-group">
        <div class="settings-group__label">${t('settingsHelp')}</div>
        <div class="settings-group__card">
          ${_faqHTML()}
        </div>
      </div>

      <!-- ── App Info ────────────────────────────────────── -->
      <div class="settings-group">
        <div class="settings-group__label">App</div>
        <div class="settings-group__card">
          <div class="settings-row-item">
            <div class="settings-row-item__icon">✨</div>
            <div class="settings-row-item__body">
              <div class="settings-row-item__label">NOVA Support Pool</div>
              <div class="settings-row-item__sub">v3.0 — Phase 3</div>
            </div>
          </div>
          <div class="settings-group__divider"></div>
          <div class="settings-row-item settings-row-item--tap" data-action="settings:homescreen">
            <div class="settings-row-item__icon">📱</div>
            <div class="settings-row-item__body">
              <div class="settings-row-item__label">${t('hsTitle')}</div>
              <div class="settings-row-item__sub">${t('hsSub')}</div>
            </div>
            ${_chevSVG}
          </div>
          <div class="settings-group__divider"></div>
          <div class="settings-row-item settings-row-item--tap" data-action="settings:privacy">
            <div class="settings-row-item__icon">🔒</div>
            <div class="settings-row-item__body">
              <div class="settings-row-item__label">${t('privTitle')}</div>
            </div>
            ${_chevSVG}
          </div>
        </div>
      </div>

    </div>
  `;

  _restoreState();
  _registerHandlers();
}

function _restoreState() {
  if (_langOpen) {
    const panel = document.getElementById('settings-lang-panel');
    const chev  = document.getElementById('lang-chevron');
    if (panel) panel.classList.remove('hidden');
    if (chev)  chev.style.transform = 'rotate(180deg)';
  }
  _openFaqIds.forEach(id => {
    const item = document.getElementById(id);
    if (!item) return;
    item.classList.add('faq-item--open');
    const ans  = item.querySelector('.faq-item__a');
    const chev = item.querySelector('.faq-item__chevron');
    if (ans)  ans.classList.remove('hidden');
    if (chev) chev.style.transform = 'rotate(180deg)';
  });
}

// ── FAQ Data ───────────────────────────────────────────────
const _FAQ_DE = [
  { q: 'Was ist der NOVA Support Pool?',
    a: 'Eine gegenseitige TikTok-Community. Du kommentierst auf Videos anderer — sie auf deinen. Kein Algorithmus, nur echte Menschen.' },
  { q: 'Wie berechnet sich das Guthaben?',
    a: 'Guthaben = Gegeben minus Erhalten (max. +20). Support geben = +1, Video erhalten = −1. Negatives Guthaben sperrt neue Posts.' },
  { q: 'Wie oft kann ich ein Video posten?',
    a: 'Einmal alle 12 Stunden. Der Cooldown startet beim letzten Post.' },
  { q: 'Was sind Runden (R1/R2)?',
    a: 'Jedes Video startet in Runde 1. Wenn alle Slots voll sind, geht es in Runde 2 für weitere Supports.' },
  { q: 'Wie funktioniert das Rang-System?',
    a: '🌱 Neuling (0–4) · ⚡ Aufsteiger (5–19) · 🔥 Aktiv (20–49) · 🏆 Veteran (50–99) · 👑 Elite (100+)' },
  { q: 'Was sind Achievements?',
    a: 'Meilensteine die du beim Supporten, Posten und Streak-Aufbauen freischaltest. Sichtbar in deinem Profil.' },
  { q: 'Wie funktioniert der Chat?',
    a: 'Pool-Chat (alle Mitglieder) + DMs (private Nachrichten) — zugänglich über den Chat-Tab.' },
  { q: 'Wie melde ich mich ab?',
    a: 'Account → Abmelden (oben). Deine Daten im Pool bleiben erhalten.' },
];
function _getFAQ() { return t('faqItems') || _FAQ_DE; }

function _renderBroadcastSection(cu) {
  const settings = state.db.settings || {};
  const text = settings.broadcast || '';
  const active = settings.broadcastActive;
  const isAdmin = state.db.members?.[cu]?.role === 'admin';
  const memberCount = Object.values(state.db.members || {}).filter(m => m.status === 'active').length;

  return `
    <div class="settings-group">
      <div class="settings-group__label">${t('broadcastLabel') || 'Ankündigungen'}</div>
      <div class="settings-group__card">
        ${text && active ? `
          <div class="settings-broadcast-box">
            <span class="settings-broadcast-box__icon">📢</span>
            <span class="settings-broadcast-box__text">${text.replace(/</g,'&lt;')}</span>
            <button class="btn btn--sm btn--ghost" data-action="settings:bc:copy" data-text="${text.replace(/"/g,'&quot;')}">
              ${t('broadcastCopy') || 'Kopieren'}
            </button>
          </div>
          ${isAdmin ? `<div class="settings-broadcast-box__meta">${(t('bcVisibleFor') || 'Sichtbar für {n} Mitglieder').replace('{n}', memberCount)}</div>` : ''}
        ` : `
          <div class="settings-row-item">
            <div class="settings-row-item__icon">📢</div>
            <div class="settings-row-item__body">
              <div class="settings-row-item__label">${t('broadcastLabel') || 'Ankündigungen'}</div>
              <div class="settings-row-item__sub" style="color:var(--text-tertiary)">${t('bcNoActive') || 'Keine aktive Ankündigung'}</div>
            </div>
          </div>
        `}
      </div>
    </div>
  `;
}

function _faqHTML() {
  return _getFAQ().map((item, i) => `
    <div class="faq-item${i > 0 ? '' : ''}" id="faq-k-${i}">
      ${i > 0 ? '<div class="settings-group__divider"></div>' : ''}
      <button class="faq-item__q" data-action="faq:toggle" data-id="faq-k-${i}">
        <span>${item.q}</span>
        <svg class="faq-item__chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
      </button>
      <div class="faq-item__a hidden">${item.a}</div>
    </div>
  `).join('');
}

// ── Handlers ───────────────────────────────────────────────
function _registerHandlers() {
  on('settings:lang-toggle', () => {
    const panel = document.getElementById('settings-lang-panel');
    const chev  = document.getElementById('lang-chevron');
    if (!panel) return;
    const isHidden = panel.classList.toggle('hidden');
    _langOpen = !isHidden;
    if (chev) chev.style.transform = _langOpen ? 'rotate(180deg)' : '';
  });

  on('faq:toggle', (el) => {
    const id   = el.dataset.id;
    const item = document.getElementById(id);
    if (!item) return;
    const ans  = item.querySelector('.faq-item__a');
    const chev = item.querySelector('.faq-item__chevron');
    const open = item.classList.toggle('faq-item--open');
    if (ans)  ans.classList.toggle('hidden', !open);
    if (chev) chev.style.transform = open ? 'rotate(180deg)' : '';
    if (open) {
      _openFaqIds.add(id);
      document.querySelectorAll('.faq-item--open').forEach(other => {
        if (other === item) return;
        other.classList.remove('faq-item--open');
        const oAns  = other.querySelector('.faq-item__a');
        const oChev = other.querySelector('.faq-item__chevron');
        if (oAns)  oAns.classList.add('hidden');
        if (oChev) oChev.style.transform = '';
        _openFaqIds.delete(other.id);
      });
    } else {
      _openFaqIds.delete(id);
    }
  });

  on('settings:bc:copy', (el) => {
    const text = el.dataset.text || '';
    import('../utils.js').then(({ copyToClipboard }) =>
      copyToClipboard(text).then(() =>
        import('../components/toast.js').then(m => m.toast(t('capCopied') || 'Kopiert! 📋', 'success', 1500))
      )
    );
  });

  on('settings:push', () => {
    import('../components/toast.js').then(({ toast }) => {
      if (!('Notification' in window) || !('serviceWorker' in navigator)) {
        // iOS: Notification API only available as installed PWA (Add to Home Screen)
        const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
        if (isIos) {
          toast(t('pushIosHint') || '📲 Füge die App zum Home-Bildschirm hinzu, um Push zu aktivieren', 'info', 5000);
        } else {
          toast(t('pushNotAvail') || 'Push nicht verfügbar', 'warning');
        }
        return;
      }
      import('../features/fcm.js').then(({ initFcm }) => {
        initFcm().then(() => {
          import('../state.js').then(({ state }) => {
            const cu = state.currentUser;
            const hasToken = !!state.db?.members?.[cu]?.fcmToken;
            if (hasToken) {
              toast(t('pushEnabled') || '🔔 Push-Nachrichten aktiviert!', 'success');
            } else if (Notification.permission === 'denied') {
              toast(t('pushDenied') || 'Push in den Browser-Einstellungen erlauben', 'warning', 4000);
            } else {
              toast(t('pushNotAvail') || 'Push nicht verfügbar', 'warning');
            }
          });
        });
      });
    });
  });

  on('settings:theme', (el) => {
    const mode = el.dataset.theme;
    if (['auto','light','dark'].includes(mode)) { setTheme(mode); render(); }
  });

  on('settings:logout', () => {
    import('../main.js').then(m => m.logout());
  });

  on('settings:pin', () => {
    const u = state.db.members?.[state.currentUser] || {};
    if (u.memberPin) {
      // Already has PIN — offer change or disable
      openModal({
        id: 'pin-choose-modal',
        title: '🔑 PIN-Schutz',
        body: `<p style="color:var(--text-secondary);font-size:var(--text-sm);margin-bottom:16px">${t('pinChooseSub')}</p>`,
        actions: [
          { label: t('pinChangeLbl'), cmd: 'change', class: 'btn--primary' },
          { label: t('pinDisableLbl'), cmd: 'disable', class: 'btn--danger' },
        ],
      });
      on('modal:action', (el) => {
        if (el.dataset.modal !== 'pin-choose-modal') return;
        closeModal('pin-choose-modal');
        _openPinModal(el.dataset.cmd === 'disable' ? 'disable' : 'change');
      });
    } else {
      _openPinModal('set');
    }
  });

  on('settings:refer', () => _openReferModal());
  on('refer:copy:text', (el) => {
    const text = el.dataset.copy || '';
    import('../utils.js').then(({ copyToClipboard }) =>
      copyToClipboard(text).then(() => toast(t('capCopied') || 'Kopiert! 📋', 'success', 1500))
    );
  });
  on('refer:copy:link', (el) => {
    const link = el.dataset.copy || '';
    import('../utils.js').then(({ copyToClipboard }) =>
      copyToClipboard(link).then(() => toast(t('capCopied') || 'Kopiert! 📋', 'success', 1500))
    );
  });
  on('settings:privacy', () => _openPrivacyModal());
  on('settings:homescreen', () => _openHomescreenModal());
  on('settings:pin:key', (el) => _handlePinKey(el));
  on('settings:pin:del', () => _handlePinDel());
}

// ── PIN Flow ──────────────────────────────────────────────

function _openPinModal(flow) {
  clearTimeout(_pinTimer);
  _pinTimer = null;
  _pinBuf = ''; _pinStep = 'new'; _pinFirst = ''; _pinFlow = flow;
  const labels = {
    set:     { title: t('pinSetupTitle'),   sub: t('pinNewSub') },
    change:  { title: t('pinChangeTitle'),  sub: t('pinNewSub') },
    disable: { title: t('pinDisableTitle'), sub: t('pinCurrentSub') },
  };
  const { title, sub } = labels[flow] || labels.set;
  openModal({ id: 'settings-pin', title: `🔑 ${title}`, body: _pinBody(sub) });
}

function _pinBody(sub) {
  const keys = [1,2,3,4,5,6,7,8,9];
  return `
    <div class="pin-modal">
      <div class="pin-modal__sub" id="pin-modal-sub">${esc(sub)}</div>
      <div class="pin-modal__dots" id="pin-dots">
        ${Array.from({length: PIN_LEN}, () => '<span class="pin-dot"></span>').join('')}
      </div>
      <div class="pin-modal__err" id="pin-err"></div>
      <div class="pin-modal__grid">
        ${keys.map(n => `<button class="btn pin-key" data-action="settings:pin:key" data-key="${n}">${n}</button>`).join('')}
        <button class="btn pin-key pin-key--ghost" data-action="settings:pin:del">⌫</button>
        <button class="btn pin-key" data-action="settings:pin:key" data-key="0">0</button>
        <div></div>
      </div>
    </div>
  `;
}

function _updatePinDots() {
  const modal = _getPinModal();
  const c = modal ? modal.querySelector('.pin-modal__dots') : document.getElementById('pin-dots');
  if (!c) return;
  c.innerHTML = Array.from({length: PIN_LEN}, (_, i) =>
    `<span class="pin-dot${i < _pinBuf.length ? ' pin-dot--filled' : ''}"></span>`
  ).join('');
}

function _setPinErr(msg) {
  const modal = _getPinModal();
  const e = modal ? modal.querySelector('.pin-modal__err') : document.getElementById('pin-err');
  if (e) e.textContent = msg;
}

function _handlePinKey(el) {
  const key = el.dataset.key;
  if (!key || _pinBuf.length >= PIN_LEN) return;
  _pinBuf += key;
  _updatePinDots();
  _setPinErr('');
  if (_pinBuf.length === PIN_LEN) {
    clearTimeout(_pinTimer);
    _pinTimer = setTimeout(_confirmPin, 150);
  }
}

function _handlePinDel() {
  _pinBuf = _pinBuf.slice(0, -1);
  _updatePinDots();
}

function _confirmPin() {
  if (_pinBuf.length < PIN_LEN) return;
  const cu = state.currentUser;
  const u  = state.db.members?.[cu] || {};

  if (_pinFlow === 'disable') {
    if (btoa(_pinBuf) === (u.memberPin || '')) {
      writeDB(`members/${cu}/memberPin`, null);
      closeModal('settings-pin');
      toast(t('pinDeactivated'), 'success');
      render();
    } else {
      _setPinErr(t('pinWrongErr')); _pinBuf = ''; _updatePinDots();
    }
    return;
  }

  if (_pinStep === 'new') {
    _pinFirst = _pinBuf; _pinBuf = ''; _pinStep = 'confirm';
    _updatePinDots();
    const modal = _getPinModal();
    const sub = modal ? modal.querySelector('.pin-modal__sub') : document.getElementById('pin-modal-sub');
    if (sub) sub.textContent = t('pinConfirmSub');
    _setPinErr('');
  } else {
    if (_pinBuf === _pinFirst) {
      writeDB(`members/${cu}/memberPin`, btoa(_pinBuf));
      closeModal('settings-pin');
      toast(t('pinSaved'), 'success');
      render();
    } else {
      _setPinErr(t('pinMismatch'));
      _pinBuf = ''; _pinFirst = ''; _pinStep = 'new';
      _updatePinDots();
      const modal = _getPinModal();
      const sub = modal ? modal.querySelector('.pin-modal__sub') : document.getElementById('pin-modal-sub');
      if (sub) sub.textContent = t('pinNewSub');
    }
  }
}

// ── Refer Modal ───────────────────────────────────────────

function _openReferModal() {
  const link      = document.querySelector('base')?.href || window.location.origin;
  const text      = t('referText') || 'Hey! 👋 Ich bin im NOVA Support Pool – einer TikTok-Community, in der wir uns gegenseitig unterstützen. Komm dazu und lass uns zusammen wachsen! 🚀';
  const instr     = t('referInstr')     || 'Kopiere den Text und schick ihn an Freunde — oder teile direkt den Link zur App.';
  const textLabel = t('referTextLabel') || 'Einladungstext';
  const linkLabel = t('referLinkLabel') || 'App-Link';
  const copyLbl   = t('broadcastCopy')  || 'Kopieren';

  openModal({
    id: 'refer-modal',
    title: `🎉 ${t('referTitle') || 'Freunde einladen'}`,
    body: `
      <p class="refer-instr">${esc(instr)}</p>
      <div class="refer-block">
        <div class="refer-block__label">${esc(textLabel)}</div>
        <div class="refer-block__text">${esc(text)}</div>
        <button class="btn btn--sm btn--primary refer-copy-btn"
          data-action="refer:copy:text"
          data-copy="${text.replace(/"/g, '&quot;')}">
          📋 ${copyLbl}
        </button>
      </div>
      <div class="refer-block">
        <div class="refer-block__label">${esc(linkLabel)}</div>
        <div class="refer-block__text refer-block__text--link">${esc(link)}</div>
        <button class="btn btn--sm btn--ghost refer-copy-btn"
          data-action="refer:copy:link"
          data-copy="${link}">
          🔗 ${copyLbl}
        </button>
      </div>
    `,
  });
}

// ── Privacy Modal ─────────────────────────────────────────

function _openPrivacyModal() {
  const lang = state.lang || 'de';
  const p    = PRIVACY[lang] || PRIVACY.de;
  const body = p.sections.map(([h, t]) =>
    `<div class="priv-section"><div class="priv-section__h">${esc(h)}</div><div class="priv-section__p">${esc(t)}</div></div>`
  ).join('');
  openModal({ id: 'privacy-modal', title: p.title, body: `<div class="priv-body">${body}</div>` });
}

// ── Homescreen Guide Modal ────────────────────────────────

function _openHomescreenModal() {
  const lang = state.lang || 'de';
  const hs   = HOMESCREEN[lang] || HOMESCREEN.de;
  const block = (emoji, title, steps) =>
    `<div class="hs-block">
      <div class="hs-block__title">${emoji} ${title}</div>
      <ol class="hs-block__steps">${steps.map(s => `<li>${s}</li>`).join('')}</ol>
    </div>`;

  openModal({
    id: 'homescreen-modal',
    title: `📱 ${t('hsTitle')}`,
    body: block('🍎', 'iPhone / iPad (Safari)', hs.ios) + block('🤖', 'Android (Chrome)', hs.and),
  });
}

export function openPinSetup() {
  _registerHandlers();
  _openPinModal('set');
}
