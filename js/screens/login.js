/* ═══════════════════════════════════════════════════════
   NOVA Support Pool — Login Screen · Obsidian Minimal
   ═══════════════════════════════════════════════════════ */

import { state, subscribe }   from '../state.js';
import { t, setLang }         from '../i18n.js?v=20261215g';
import { on }                 from '../events.js';
import { ge, haptic, fbEnc, fbDec, copyToClipboard } from '../utils.js';
import { toast }              from '../components/toast.js';
import { writeDB }            from '../firebase.js';
import { handlePinKey, handlePinDel, initPinPad, resetPin, shakePin } from '../components/pinpad.js';
import { addNotif } from '../features/notifications.js';

const LANG_LIST = ['de','en','id','it','es','tr','ar','zh','ja','pl'];

const _LANG_META = {
  de: { flag: '🇩🇪', name: 'Deutsch',         tz: 'Europe/Berlin'   },
  en: { flag: '🇬🇧', name: 'English',          tz: null              },
  id: { flag: '🇮🇩', name: 'Bahasa Indonesia', tz: 'Asia/Jakarta'    },
  it: { flag: '🇮🇹', name: 'Italiano',         tz: 'Europe/Rome'     },
  es: { flag: '🇪🇸', name: 'Español',          tz: 'Europe/Madrid'   },
  tr: { flag: '🇹🇷', name: 'Türkçe',           tz: 'Europe/Istanbul' },
  ar: { flag: '🇸🇦', name: 'العربية',          tz: 'Asia/Riyadh'     },
  zh: { flag: '🇨🇳', name: '中文',             tz: 'Asia/Shanghai'   },
  ja: { flag: '🇯🇵', name: '日本語',           tz: 'Asia/Tokyo'      },
  pl: { flag: '🇵🇱', name: 'Polski',           tz: 'Europe/Warsaw'   },
};

const _EN_ZONES = [
  { flag: '🇬🇧', city: 'London',      tz: 'Europe/London'       },
  { flag: '🇺🇸', city: 'New York',    tz: 'America/New_York'    },
  { flag: '🇺🇸', city: 'Los Angeles', tz: 'America/Los_Angeles' },
];

const _LANG_LEGEND = {
  de: '🟢 Gute Support-Zeit · 🟡 Übergang · 🔴 Nacht (eher wenig Aktivität)',
  en: '🟢 Good support time · 🟡 Transition · 🔴 Night (less active)',
  id: '🟢 Waktu support baik · 🟡 Transisi · 🔴 Malam (kurang aktif)',
  it: '🟢 Buon momento · 🟡 Transizione · 🔴 Notte (meno attivo)',
  es: '🟢 Buena hora de support · 🟡 Transición · 🔴 Noche (menos activo)',
  tr: '🟢 İyi destek zamanı · 🟡 Geçiş · 🔴 Gece (az aktif)',
  ar: '🟢 وقت مناسب · 🟡 انتقال · 🔴 ليل (أقل نشاطاً)',
  zh: '🟢 活跃时段 · 🟡 过渡 · 🔴 夜间（较少活跃）',
  ja: '🟢 活発な時間 · 🟡 移行中 · 🔴 夜間（活動少）',
  pl: '🟢 Dobry czas wsparcia · 🟡 Przejście · 🔴 Noc (mała aktywność)',
};

const _YOU_LABEL = {
  de:'Du', en:'You', id:'Kamu', it:'Tu', es:'Tú',
  tr:'Sen', ar:'أنت', zh:'你', ja:'あなた', pl:'Ty',
};

const _INFO_TEXTS = {
  de: {
    badge: 'Neu? Hier tippen',
    title: 'So funktioniert der SUPPORT POOL',
    intro: 'Schluss mit Chaos in Support-Gruppen – es gibt einen besseren Weg!',
    problem: 'Kennt ihr das Problem? In WhatsApp-, Telegram- oder TikTok-Gruppen läuft alles im Blindflug: Keiner sieht, wer wirklich supportet, neue Mitglieder blicken nichts, Admins haben keine Kontrolle und am Ende ziehen einige wenige das ganze Team runter. Dafür gibt es NOVA – den SUPPORT POOL. Kostenlos, offen für alle und vollautomatisch.',
    diffTitle: 'Der Unterschied zu klassischen Gruppen:',
    diffText: 'In alten Gruppen seid ihr eingesperrt: Keine Historie, Sprachbarrieren, keine echten Regeln und ständig Ausreden wie „keine Zeit" oder „Urlaub". Im SUPPORT POOL läuft alles transparent und live in Sekunden:',
    items: [
      ['Jeder sieht alles:', 'Wer wie viel gibt, wer aktiv ist und wo das Team steht – rund um die Uhr.'],
      ['Keine Ausreden mehr:', 'Wer schläft oder im Urlaub ist, wird automatisch von den anderen aufgefangen. Das System läuft immer weiter.'],
      ['10 Sprachen inklusive:', 'Deutsch, Englisch, Türkisch, Arabisch, Japanisch, Spanisch, Italienisch, Indonesisch, Chinesisch und Polnisch – jeder versteht alles sofort in seiner Sprache.'],
      ['Null Admin-Arbeit:', 'Alles läuft auf Autopilot. Keine Moderatoren nötig, die hinterherräumen.'],
      ['Echte Motivation:', 'Live-Rangliste, Streak-Flammen für tägliche Aktivität und echte Erfolge statt leerer Versprechen.'],
    ],
    outro: 'Egal ob kleine Gruppe mit 6 Leuten oder 100 Mitglieder: Jeder kann kostenlos mitmachen.',
    closing: 'Weg vom Blindflug – rein in den Support Pool! 💪🔥',
    cta: 'Verstanden – Pool betreten →',
  },
  en: {
    badge: 'New? Tap here',
    title: 'How the SUPPORT POOL works',
    intro: 'No more chaos in support groups – there\'s a better way!',
    problem: 'Sound familiar? In WhatsApp, Telegram or TikTok groups everything runs blind: Nobody sees who\'s really supporting, new members are lost, admins have no control and in the end a few drag the whole team down. That\'s why NOVA – the SUPPORT POOL exists. Free, open to all and fully automatic.',
    diffTitle: 'The difference from classic groups:',
    diffText: 'In old groups you\'re locked in: No history, language barriers, no real rules and constant excuses like "no time" or "on holiday". In the SUPPORT POOL everything runs transparently and live in seconds:',
    items: [
      ['Everyone sees everything:', 'Who gives how much, who is active and where the team stands – around the clock.'],
      ['No more excuses:', 'If someone is asleep or on holiday, the others automatically cover them. The system keeps running.'],
      ['10 languages included:', 'German, English, Turkish, Arabic, Japanese, Spanish, Italian, Indonesian, Chinese and Polish – everyone understands everything instantly in their language.'],
      ['Zero admin work:', 'Everything runs on autopilot. No moderators needed to clean up.'],
      ['Real motivation:', 'Live leaderboard, streak flames for daily activity and real achievements instead of empty promises.'],
    ],
    outro: 'Whether a small group of 6 or 100 members: Everyone can join for free.',
    closing: 'No more flying blind – join the Support Pool! 💪🔥',
    cta: 'Got it – Enter Pool →',
  },
  id: {
    badge: 'Baru? Ketuk di sini',
    title: 'Cara kerja SUPPORT POOL',
    intro: 'Tidak ada lagi kekacauan di grup support – ada cara yang lebih baik!',
    problem: 'Kenal masalah ini? Di grup WhatsApp, Telegram, atau TikTok semuanya berjalan buta: Tidak ada yang melihat siapa yang benar-benar support, anggota baru bingung, admin tidak punya kendali, dan akhirnya beberapa orang menarik seluruh tim ke bawah. Untuk itulah NOVA – SUPPORT POOL hadir. Gratis, terbuka untuk semua, dan sepenuhnya otomatis.',
    diffTitle: 'Perbedaan dari grup klasik:',
    diffText: 'Di grup lama kamu terkunci: Tidak ada riwayat, hambatan bahasa, tidak ada aturan nyata, dan terus-menerus ada alasan seperti "tidak ada waktu" atau "liburan". Di SUPPORT POOL semuanya transparan dan langsung dalam hitungan detik:',
    items: [
      ['Semua bisa melihat segalanya:', 'Siapa yang memberi berapa banyak, siapa yang aktif, dan di mana posisi tim – sepanjang waktu.'],
      ['Tidak ada alasan lagi:', 'Jika seseorang tidur atau sedang liburan, yang lain otomatis mengambil alih. Sistemnya terus berjalan.'],
      ['10 bahasa termasuk:', 'Jerman, Inggris, Turki, Arab, Jepang, Spanyol, Italia, Indonesia, Cina, dan Polandia – semua orang langsung memahami dalam bahasanya sendiri.'],
      ['Nol kerja admin:', 'Semua berjalan secara autopilot. Tidak perlu moderator untuk beres-beres.'],
      ['Motivasi nyata:', 'Papan peringkat live, streak api untuk aktivitas harian, dan pencapaian nyata bukan janji kosong.'],
    ],
    outro: 'Baik grup kecil 6 orang atau 100 anggota: Semua bisa bergabung secara gratis.',
    closing: 'Akhiri kebutaan – masuk ke Support Pool! 💪🔥',
    cta: 'Mengerti – Masuk Pool →',
  },
  it: {
    badge: 'Nuovo? Tocca qui',
    title: 'Come funziona il SUPPORT POOL',
    intro: 'Basta caos nei gruppi di supporto – c\'è un modo migliore!',
    problem: 'Vi suona familiare? Nei gruppi WhatsApp, Telegram o TikTok tutto va alla cieca: nessuno vede chi supporta davvero, i nuovi membri non capiscono nulla, gli admin non hanno controllo e alla fine pochi trascinano giù l\'intero team. Per questo esiste NOVA – il SUPPORT POOL. Gratuito, aperto a tutti e completamente automatico.',
    diffTitle: 'La differenza dai gruppi classici:',
    diffText: 'Nei vecchi gruppi siete bloccati: nessuna cronologia, barriere linguistiche, nessuna regola reale e scuse continue come "non ho tempo" o "sono in vacanza". Nel SUPPORT POOL tutto funziona in modo trasparente e in diretta in pochi secondi:',
    items: [
      ['Tutti vedono tutto:', 'Chi dà quanto, chi è attivo e dove si trova il team – 24 ore su 24.'],
      ['Niente più scuse:', 'Chi dorme o è in vacanza viene automaticamente coperto dagli altri. Il sistema continua a girare.'],
      ['10 lingue incluse:', 'Tedesco, inglese, turco, arabo, giapponese, spagnolo, italiano, indonesiano, cinese e polacco – ognuno capisce tutto subito nella sua lingua.'],
      ['Zero lavoro di amministrazione:', 'Tutto gira in autopilota. Nessun moderatore necessario.'],
      ['Vera motivazione:', 'Classifica live, fiamme streak per l\'attività quotidiana e veri traguardi invece di promesse vuote.'],
    ],
    outro: 'Che sia un piccolo gruppo di 6 persone o 100 membri: tutti possono partecipare gratuitamente.',
    closing: 'Basta navigare alla cieca – entra nel Support Pool! 💪🔥',
    cta: 'Capito – Entra nel Pool →',
  },
  es: {
    badge: '¿Nuevo? Toca aquí',
    title: 'Cómo funciona el SUPPORT POOL',
    intro: '¡Se acabó el caos en los grupos de apoyo – hay una forma mejor!',
    problem: '¿Te suena? En los grupos de WhatsApp, Telegram o TikTok todo va a ciegas: nadie ve quién apoya de verdad, los nuevos miembros no entienden nada, los admins no tienen control y al final unos pocos arrastran a todo el equipo hacia abajo. Para eso existe NOVA – el SUPPORT POOL. Gratis, abierto a todos y completamente automático.',
    diffTitle: 'La diferencia con los grupos clásicos:',
    diffText: 'En los grupos antiguos estáis encerrados: sin historial, barreras idiomáticas, sin reglas reales y excusas constantes como "no tengo tiempo" o "estoy de vacaciones". En el SUPPORT POOL todo funciona de forma transparente y en directo en cuestión de segundos:',
    items: [
      ['Todos ven todo:', 'Quién da cuánto, quién está activo y en qué posición está el equipo – las 24 horas.'],
      ['Sin más excusas:', 'Si alguien duerme o está de vacaciones, los demás le cubren automáticamente. El sistema siempre sigue funcionando.'],
      ['10 idiomas incluidos:', 'Alemán, inglés, turco, árabe, japonés, español, italiano, indonesio, chino y polaco – todos entienden todo al instante en su idioma.'],
      ['Cero trabajo de admin:', 'Todo funciona en piloto automático. No se necesitan moderadores.'],
      ['Motivación real:', 'Clasificación en vivo, llamas de racha por actividad diaria y logros reales en vez de promesas vacías.'],
    ],
    outro: 'Tanto si sois un grupo pequeño de 6 personas como 100 miembros: todos pueden participar gratis.',
    closing: '¡Deja de volar a ciegas – únete al Support Pool! 💪🔥',
    cta: 'Entendido – Entrar al Pool →',
  },
  tr: {
    badge: 'Yeni misin? Buraya dokun',
    title: 'SUPPORT POOL nasıl çalışır',
    intro: 'Destek gruplarındaki kaos sona erdi – daha iyi bir yol var!',
    problem: 'Bu problemi biliyor musunuz? WhatsApp, Telegram veya TikTok gruplarında her şey kör uçuş gibi ilerler: Kim gerçekten destek veriyor kimse görmez, yeni üyeler hiçbir şey anlamaz, adminlerin kontrolü yoktur ve sonunda birkaç kişi tüm takımı sürükler. İşte bunun için NOVA – SUPPORT POOL var. Ücretsiz, herkese açık ve tamamen otomatik.',
    diffTitle: 'Klasik gruplardan farkı:',
    diffText: 'Eski gruplarda mahpussunuz: Geçmiş yok, dil engelleri, gerçek kural yok ve sürekli "vaktim yok" veya "tatildeyim" gibi bahaneler. SUPPORT POOL\'da her şey şeffaf ve canlı olarak saniyeler içinde çalışır:',
    items: [
      ['Herkes her şeyi görür:', 'Kim ne kadar veriyor, kim aktif ve takım nerede duruyor – günün her saati.'],
      ['Artık bahane yok:', 'Uyuyan veya tatilde olan birini diğerleri otomatik olarak karşılar. Sistem her zaman çalışmaya devam eder.'],
      ['10 dil dahil:', 'Almanca, İngilizce, Türkçe, Arapça, Japonca, İspanyolca, İtalyanca, Endonezce, Çince ve Lehçe – herkes kendi dilinde anında her şeyi anlar.'],
      ['Sıfır admin işi:', 'Her şey otopilotta çalışır. Moderatöre gerek yok.'],
      ['Gerçek motivasyon:', 'Canlı sıralama, günlük aktivite için streak alevi ve boş vaatler yerine gerçek başarılar.'],
    ],
    outro: '6 kişilik küçük bir grup mu yoksa 100 üye mi: herkes ücretsiz katılabilir.',
    closing: 'Kör uçuşu bırak – Support Pool\'a gir! 💪🔥',
    cta: 'Anladım – Pool\'a Gir →',
  },
  ar: {
    badge: 'جديد؟ اضغط هنا',
    title: 'كيف يعمل SUPPORT POOL',
    intro: 'انتهى الفوضى في مجموعات الدعم – هناك طريقة أفضل!',
    problem: 'هل تعرف هذه المشكلة؟ في مجموعات واتساب وتيليغرام وتيك توك كل شيء يسير في عمى: لا أحد يرى من يدعم فعلاً، الأعضاء الجدد لا يفهمون شيئاً، المشرفون لا يملكون سيطرة وفي النهاية يسحب القليلون الفريق كله للأسفل. لهذا يوجد NOVA – SUPPORT POOL. مجاني، مفتوح للجميع وتلقائي بالكامل.',
    diffTitle: 'الفرق عن المجموعات الكلاسيكية:',
    diffText: 'في المجموعات القديمة أنتم محاصرون: لا سجل، حواجز لغوية، لا قواعد حقيقية وأعذار مستمرة مثل "لا وقت" أو "في إجازة". في SUPPORT POOL كل شيء شفاف ومباشر في ثوانٍ:',
    items: [
      ['الجميع يرى كل شيء:', 'من يعطي كم، من هو نشط وأين يقف الفريق – على مدار الساعة.'],
      ['لا أعذار بعد الآن:', 'من ينام أو في إجازة يغطيه الآخرون تلقائياً. النظام يعمل دائماً.'],
      ['10 لغات مدمجة:', 'الألمانية والإنجليزية والتركية والعربية واليابانية والإسبانية والإيطالية والإندونيسية والصينية والبولندية – الجميع يفهم كل شيء فوراً بلغته.'],
      ['صفر عمل إداري:', 'كل شيء يعمل بالطيار الآلي. لا حاجة لمشرفين.'],
      ['دافعية حقيقية:', 'ترتيب مباشر، شعلات تتالي للنشاط اليومي وإنجازات حقيقية بدلاً من وعود فارغة.'],
    ],
    outro: 'سواء كانت مجموعة صغيرة من 6 أشخاص أو 100 عضو: يمكن للجميع المشاركة مجاناً.',
    closing: 'تخلَّص من العمى – ادخل Support Pool! 💪🔥',
    cta: 'فهمت – أدخل Pool →',
  },
  zh: {
    badge: '新来的？点击这里',
    title: '支持池如何运作',
    intro: '告别支持群的混乱——有更好的方式！',
    problem: '你是否有过这样的烦恼？在WhatsApp、Telegram或TikTok群组里，一切都是盲目进行的：没人看得见谁真正在支持，新成员一头雾水，管理员无法掌控，最终少数人拖累整个团队。这就是NOVA——支持池存在的原因。免费、对所有人开放、完全自动化。',
    diffTitle: '与传统群组的区别：',
    diffText: '在旧式群组中你们被困住了：没有历史记录，存在语言障碍，没有真正的规则，不断有人找借口说"没时间"或"在度假"。在支持池中，一切都透明、实时，几秒钟内完成：',
    items: [
      ['人人都能看到一切：', '谁给了多少，谁在活跃，团队处于什么状态——全天候可见。'],
      ['不再有借口：', '睡觉或度假的人，会被其他人自动补位。系统永远运转。'],
      ['内置10种语言：', '德语、英语、土耳其语、阿拉伯语、日语、西班牙语、意大利语、印尼语、中文和波兰语——每个人都能立即用自己的语言理解。'],
      ['零管理工作：', '一切自动运行，无需版主。'],
      ['真实的动力：', '实时排行榜、每日连击火焰和真实成就，而非空洞承诺。'],
    ],
    outro: '无论是6人小组还是100名成员：每个人都可以免费参与。',
    closing: '告别盲目——加入支持池！💪🔥',
    cta: '明白了——进入池子 →',
  },
  ja: {
    badge: '初めての方はここをタップ',
    title: 'サポートプールの使い方',
    intro: 'サポートグループの混乱とはお別れ — より良い方法があります！',
    problem: 'こんな問題、ありませんか？WhatsApp・Telegram・TikTokのグループでは、すべてが見えない状態で進みます。誰が本当にサポートしているか誰もわからず、新メンバーは困惑し、管理者はコントロールできず、最終的には少数の人がチーム全体を引き下げてしまいます。そのためにNOVA — サポートプールが誕生しました。無料、全員に開放、完全自動。',
    diffTitle: '従来のグループとの違い：',
    diffText: '古いグループでは閉じ込められています。履歴なし、言語の壁、実際のルールなし、「時間がない」「休暇中」という言い訳が絶えません。サポートプールでは、すべてが透明かつリアルタイムで数秒で動きます：',
    items: [
      ['全員がすべてを見られる：', '誰がどれだけ貢献し、誰が活動中で、チームがどこにいるか — 24時間確認可能。'],
      ['言い訳はもう不要：', '寝ていたり休暇中の人は、他のメンバーが自動でカバーします。システムは常に動き続けます。'],
      ['10言語対応：', 'ドイツ語・英語・トルコ語・アラビア語・日本語・スペイン語・イタリア語・インドネシア語・中国語・ポーランド語 — 誰もが自分の言語で即座に理解できます。'],
      ['管理作業ゼロ：', 'すべてがオートパイロットで動きます。モデレーター不要。'],
      ['本物のモチベーション：', 'ライブランキング・毎日の活動に連続炎・空約束ではなく本物の実績。'],
    ],
    outro: '6人の小グループでも100人のメンバーでも：誰でも無料で参加できます。',
    closing: 'もう暗闇飛行はやめて — サポートプールへ！💪🔥',
    cta: '了解 — プールに入る →',
  },
  pl: {
    badge: 'Nowy? Dotknij tutaj',
    title: 'Jak działa SUPPORT POOL',
    intro: 'Koniec z chaosem w grupach wsparcia – jest lepszy sposób!',
    problem: 'Znacie ten problem? W grupach WhatsApp, Telegram lub TikTok wszystko dzieje się w ciemno: nikt nie widzi, kto naprawdę wspiera, nowi członkowie są zdezorientowani, admini nie mają kontroli, a w końcu kilka osób ciągnie cały zespół w dół. Dlatego istnieje NOVA – SUPPORT POOL. Bezpłatny, otwarty dla wszystkich i w pełni automatyczny.',
    diffTitle: 'Różnica w stosunku do klasycznych grup:',
    diffText: 'W starych grupach jesteście uwięzieni: brak historii, bariery językowe, brak prawdziwych zasad i ciągłe wymówki jak „nie mam czasu" lub „jestem na urlopie". W SUPPORT POOL wszystko działa przejrzyście i na żywo w kilka sekund:',
    items: [
      ['Każdy widzi wszystko:', 'Kto ile daje, kto jest aktywny i gdzie stoi zespół – przez całą dobę.'],
      ['Koniec z wymówkami:', 'Kto śpi lub jest na urlopie, zostaje automatycznie zastąpiony przez innych. System działa zawsze.'],
      ['10 języków w zestawie:', 'Niemiecki, angielski, turecki, arabski, japoński, hiszpański, włoski, indonezyjski, chiński i polski – każdy rozumie wszystko natychmiast w swoim języku.'],
      ['Zero pracy administracyjnej:', 'Wszystko działa na autopilocie. Nie potrzeba moderatorów.'],
      ['Prawdziwa motywacja:', 'Ranking na żywo, płomienie streaka za codzienną aktywność i prawdziwe osiągnięcia zamiast pustych obietnic.'],
    ],
    outro: 'Nieważne czy mała grupa 6 osób czy 100 członków: każdy może dołączyć za darmo.',
    closing: 'Koniec z lataniem na ślepo – wejdź do Support Pool! 💪🔥',
    cta: 'Rozumiem – Wejdź do Pool →',
  },
};

let _step          = 'name';
let _username      = '';
let _pendingVal    = null;
let _unsubDB       = null;
let _timeoutId     = null;
let _statsAnimated = false;
let _langTimerId   = null;
let _langTouchAC   = null;

// ── Main render ───────────────────────────────────────
export function render() {
  _cleanup();
  _statsAnimated = false;
  _updateLangBtn();
  _updateTexts();
  _renderLoginBroadcast();
  _setupHandlers();
  _initInfoBadge();
  _reset();
  _watchDB();
}

// ── DB-ready gate ─────────────────────────────────────
function _isDBReady() {
  return Object.keys(state.db.members || {}).length > 0;
}

function _watchDB() {
  _setLoginReady('loading');

  if (_isDBReady()) {
    _renderStats();
    _renderLoginBroadcast();
    _setLoginReady(true);
    return;
  }

  _unsubDB = subscribe((change) => {
    if (change.path === 'db' && _isDBReady()) {
      const queued = _pendingVal;
      _cleanup();
      _setLoginReady(true);
      _renderStats();
      _renderLoginBroadcast();
      if (queued) {
        const input = ge('login-name-input');
        if (input) input.value = queued;
        _pendingVal = queued;
        _handleNameSubmit();
      }
    }
  });

  // Stage 1 at 8s: warn but keep trying (subscribe still active)
  _timeoutId = setTimeout(() => {
    if (!_isDBReady()) {
      import('../components/toast.js').then(m =>
        m.toast(t('loginSlowConn') || '⚠️ Verbindung langsam – noch einen Moment…', 'warning', 12000)
      );
      // Stage 2 at 20s total: show error, clean up
      _timeoutId = setTimeout(() => {
        if (!_isDBReady()) {
          _cleanup();
          _setLoginReady('error');
        }
      }, 12000);
    }
  }, 8000);
}

function _setLoginReady(s) {
  const btn    = ge('login-btn');
  const label  = ge('login-btn-label');
  const loader = ge('login-loader');
  if (!btn) return;

  if (loader) loader.classList.toggle('hidden', s !== 'loading');

  if (s === true) {
    btn.disabled = false;
    btn.style.opacity = '';
    btn.classList.remove('login-btn--error');
    btn.onclick = null;
    if (!btn.dataset.action) btn.dataset.action = 'login:submit';
    if (label) label.textContent = t('loginBtnEnter') || t('loginBtn') || 'Pool betreten';
  } else if (s === 'loading') {
    btn.disabled = true;
    btn.style.opacity = '0.55';
    if (label) label.textContent = t('loginLoading') || '⟳ Verbinde...';
  } else {
    btn.disabled = false;
    btn.style.opacity = '';
    btn.classList.add('login-btn--error');
    if (label) label.textContent = t('loginNoConn') || '↺ Reload';
    btn.onclick = () => location.reload();
    btn.removeAttribute('data-action');
  }
}

function _cleanup() {
  if (_unsubDB)   { _unsubDB(); _unsubDB = null; }
  if (_timeoutId) { clearTimeout(_timeoutId); _timeoutId = null; }
  _stopLangTimer();
  _teardownLangTouchScrub();
  _pendingVal = null;
}

// ── Live stats (three stat tiles) ────────────────────
function _renderStats() {
  const members = state.db.members || {};
  const groups  = state.db.groups  || {};
  const videos  = state.db.videos  || {};

  const groupCount    = Object.keys(groups).length;
  const totalSupports = Object.values(members).reduce(
    (sum, m) => sum + (m.stats?.given || 0), 0
  ) + (state.db.archivedStats?.given || 0);
  const openVideos = Object.values(videos).filter(v => v.status === 'open').length;

  const _fmt = (n) => n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n);

  const gs = ge('login-stat-groups');   if (gs) gs.textContent = _fmt(groupCount);
  const ss = ge('login-stat-supports');
  const vs = ge('login-stat-videos');
  const _pulse = (el) => { if (!el) return; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); };
  if (!_statsAnimated && totalSupports > 0) {
    _statsAnimated = true;
    if (ss) { ss.textContent = '0'; setTimeout(() => _countUp(ss, totalSupports, 1600), 700); }
    if (vs) { vs.textContent = '0'; setTimeout(() => _countUp(vs, openVideos, 1000), 700); }
  } else if (_statsAnimated) {
    if (ss) { ss.textContent = totalSupports.toLocaleString('de-DE'); _pulse(ss); }
    if (vs) { vs.textContent = String(openVideos); _pulse(vs); }
  } else {
    if (ss) ss.textContent = totalSupports.toLocaleString('de-DE');
    if (vs) vs.textContent = String(openVideos);
  }

  const gl = ge('login-stat-groups-lbl');   if (gl) gl.textContent = t('statGroups')   || 'Gruppen';
  const sl = ge('login-stat-supports-lbl'); if (sl) sl.textContent = t('statSupports') || 'Supports';
  const vl = ge('login-stat-videos-lbl');   if (vl) vl.textContent = t('statVideos')   || 'Videos';

  const memberCount = Object.keys(members).length;
  const eyebrow = ge('login-eyebrow');
  if (eyebrow) {
    eyebrow.textContent = memberCount >= 3
      ? t('loginEyebrowLive') || 'DEIN POOL · LIVE'
      : t('loginEyebrowStart') || 'Dein Pool startet';
  }
}

// ── Update all i18n texts on the login screen ────────
function _updateTexts() {
  const set = (id, val) => { const e = ge(id); if (e) e.textContent = val; };

  set('login-subtitle',     t('loginSubtitle')     || 'SUPPORT POOL');
  const _strip = (s) => s.replace(/,\s*/g, ' ').replace(/\.$/,'').trim();
  set('login-h1', _strip(t('loginH1') || 'Willkommen Creator'));
  set('login-h2', _strip(t('loginH2') || 'Dein TikTok-Wachstum beginnt hier'));
  set('login-micro-instant',t('loginMicroInstant') || 'Sofort');
  set('login-micro-free',   t('loginMicroFree')    || 'Kostenlos');
  set('login-micro-secure', t('loginMicroSecure')  || 'Sicher');
  set('login-footer-privacy',t('loginFooterPrivacy')|| 'Datenschutz');

  const input = ge('login-name-input');
  if (input) input.placeholder = t('loginInputPlaceholder') || 'TikTok Username';

  const btnLabel = ge('login-btn-label');
  const btn      = ge('login-btn');
  if (btnLabel && btn && !btn.disabled) {
    btnLabel.textContent = t('loginBtnEnter') || t('loginBtn') || 'Pool betreten';
  }

  set('pin-label', t('pinLabel') || 'PIN eingeben');
  const pf = ge('pin-forgot-link');
  if (pf) pf.textContent = t('pinForgot') || 'PIN vergessen?';

  _renderStats();
  _initInfoBadge();
}

// ── Broadcast banner ──────────────────────────────────
function _renderLoginBroadcast() {
  const el = ge('login-broadcast');
  if (!el) return;
  const settings = state.db.settings || {};
  const text   = settings.broadcast || '';
  const active = settings.broadcastActive;
  if (!text || !active) { el.classList.add('hidden'); return; }

  try {
    const hash = btoa(text).slice(0, 16);
    if (localStorage.getItem('sp_bc_dim') === hash) { el.classList.add('hidden'); return; }
  } catch {}

  el.classList.remove('hidden');
  el.innerHTML = `
    <span class="login-bc__icon">📢</span>
    <span class="login-bc__text">${text.replace(/</g,'&lt;')}</span>
    <button class="login-bc__btn" id="login-bc-copy" aria-label="${t('broadcastCopy')}">📋</button>
    <button class="login-bc__btn login-bc__btn--close" id="login-bc-close" aria-label="✕">✕</button>
  `;

  ge('login-bc-copy')?.addEventListener('click', async () => {
    await copyToClipboard(text);
    import('../components/toast.js').then(m => m.toast(t('broadcastCopy'), 'success', 1500));
  });
  ge('login-bc-close')?.addEventListener('click', () => {
    try { localStorage.setItem('sp_bc_dim', btoa(text).slice(0, 16)); } catch {}
    el.classList.add('hidden');
    import('../components/toast.js').then(m => m.toast(t('broadcastDismissed'), 'info', 1800));
  });
}

// ── Language button & modal ───────────────────────────
function _updateLangBtn() {
  const btn = ge('login-lang-btn');
  if (!btn) return;
  const meta = _LANG_META[state.lang] || _LANG_META['de'];
  btn.textContent = `${meta.flag} ${state.lang.toUpperCase()} ▾`;
}

function _tzOffset(tz) {
  try {
    const p = new Intl.DateTimeFormat('en', { timeZoneName:'shortOffset', timeZone:tz })
      .formatToParts(new Date());
    return p.find(x => x.type === 'timeZoneName')?.value || '';
  } catch(e) { return ''; }
}

function _tzInfo(tz) {
  try {
    const parts = new Intl.DateTimeFormat('en', {
      hour:'2-digit', minute:'2-digit', hour12:false, timeZone:tz
    }).formatToParts(new Date());
    const h = +parts.find(p => p.type==='hour').value % 24;
    const m = parts.find(p => p.type==='minute').value.padStart(2,'0');
    return {
      timeStr: `${String(h).padStart(2,'0')}:${m}`,
      h,
      emoji: h>=6 && h<19 ? '☀️' : h>=19 && h<21 ? '🌇' : '🌙',
      dot:   h>=8 && h<22 ? 'green' : (h>=6&&h<8)||h>=22 ? 'yellow' : 'red',
    };
  } catch(e) { return { timeStr:'--:--', h:12, emoji:'☀️', dot:'green' }; }
}
function _userTz() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch(e) { return null; }
}
function _sameRhythm(tz, uTz) {
  if (!uTz || !tz) return false;
  try {
    const h = z => +new Intl.DateTimeFormat('en',{hour:'numeric',hour12:false,timeZone:z})
      .formatToParts(new Date()).find(x=>x.type==='hour').value % 24;
    const d = Math.abs(h(tz)-h(uTz));
    return d<=2 || d>=22;
  } catch(e) { return false; }
}

function _startLangTimer() {
  _stopLangTimer();
  _langTimerId = setInterval(_renderLangModal, 60000);
}
function _stopLangTimer() {
  if (_langTimerId) { clearInterval(_langTimerId); _langTimerId = null; }
}

function _setupLangTouchScrub() {
  if (_langTouchAC) return;
  const content = ge('login-lang-modal-content');
  if (!content) return;

  _langTouchAC = new AbortController();
  const sig = _langTouchAC.signal;
  let tipBtn    = null;
  let startY    = 0;
  let lastX     = 0;
  let lastY     = 0;
  let scrubbing = false;
  let rafId     = null;

  function setTip(btn) {
    if (tipBtn === btn) return;
    if (tipBtn) tipBtn.classList.remove('ll-tip-on');
    tipBtn = btn;
    if (tipBtn) tipBtn.classList.add('ll-tip-on');
  }

  // elementFromPoint always reflects the current DOM/scroll state — no stale cache.
  // 35% hysteresis: don't snap until finger is 35% inside the new row.
  function btnAt(cx, cy) {
    const el = document.elementFromPoint(cx, cy);
    if (!el) return tipBtn;
    const candidate = el.closest('.login-lang-item[data-tooltip], .ll-subitem[data-tooltip]');
    if (!candidate || candidate === tipBtn) return tipBtn;
    const r = candidate.getBoundingClientRect();
    const margin = r.height * 0.35;
    if (cy < r.top + margin || cy > r.bottom - margin) return tipBtn;
    return candidate;
  }

  function tick() {
    if (!scrubbing) return;
    const cr = content.getBoundingClientRect();
    const zone = 70;
    let speed = 0;
    if (lastY > cr.top && lastY < cr.top + zone) {
      speed = -7 * Math.pow(1 - (lastY - cr.top) / zone, 1.5);
    } else if (lastY > cr.bottom - zone && lastY < cr.bottom) {
      speed =  7 * Math.pow(1 - (cr.bottom - lastY) / zone, 1.5);
    }
    if (Math.abs(speed) > 0.3) {
      content.scrollTop += speed;
    }
    setTip(btnAt(lastX, lastY));
    rafId = requestAnimationFrame(tick);
  }

  // passive:false on touchstart defers iOS scroll commitment so touchmove
  // can still call preventDefault() after the 8px drag threshold is reached.
  content.addEventListener('touchstart', e => {
    const btn = e.target.closest('.login-lang-item[data-tooltip], .ll-subitem[data-tooltip]');
    if (!btn) return;
    startY    = e.touches[0].clientY;
    lastX     = e.touches[0].clientX;
    lastY     = startY;
    scrubbing = false;
    content.classList.add('ll-scrubbing'); // suppress active-styling on other items
    setTip(btn);
  }, { passive: false, signal: sig });

  content.addEventListener('touchmove', e => {
    if (!tipBtn) return;
    const t = e.touches[0];
    lastX = t.clientX;
    lastY = t.clientY;
    if (!scrubbing && Math.abs(t.clientY - startY) > 8) {
      scrubbing = true;
      content.style.overscrollBehavior = 'contain';
      rafId = requestAnimationFrame(tick);
    }
    if (scrubbing) {
      e.preventDefault(); // block native scroll only during active drag
      setTip(btnAt(t.clientX, t.clientY));
    }
  }, { passive: false, signal: sig });

  function end(select) {
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    const wasBtn   = tipBtn;
    const wasMoved = scrubbing;
    scrubbing = false;
    content.style.overscrollBehavior = '';
    content.classList.remove('ll-scrubbing');
    setTip(null);
    if (select && wasMoved && wasBtn) wasBtn.click();
  }

  content.addEventListener('touchend',    () => end(true),  { passive: true, signal: sig });
  content.addEventListener('touchcancel', () => end(false), { passive: true, signal: sig });
}
function _teardownLangTouchScrub() {
  if (_langTouchAC) { _langTouchAC.abort(); _langTouchAC = null; }
  const content = ge('login-lang-modal-content');
  if (content) {
    content.style.overscrollBehavior = '';
    content.classList.remove('ll-scrubbing');
    content.querySelectorAll('.ll-tip-on').forEach(el => el.classList.remove('ll-tip-on'));
  }
}

function _toggleLangModal(open) {
  const modal = ge('login-lang-modal');
  if (!modal) return;
  if (open === undefined) open = modal.style.display === 'none' || modal.style.display === '';
  if (open) {
    _renderLangModal();
    modal.style.display = 'flex';
    document.body.style.overflow = 'hidden';
    _startLangTimer();
    _setupLangTouchScrub();
  } else {
    modal.style.display = 'none';
    document.body.style.overflow = '';
    _stopLangTimer();
    _teardownLangTouchScrub();
  }
}

function _renderLangModal() {
  const list = ge('login-lang-modal-list');
  if (!list) return;
  const lang   = state.lang || 'de';
  const uTz    = _userTz();
  const youLbl = _YOU_LABEL[lang] || 'Du';

  const _tTip = (tz) => {
    if (!tz) return '';
    const city = tz.split('/').pop().replace(/_/g, '\u00a0');
    const off  = _tzOffset(tz);
    return off ? `${city} · ${off}` : city;
  };

  const tRow = (tz, isUser) => {
    const { timeStr, emoji, dot } = _tzInfo(tz);
    return `<span class="ll-time-wrap">
      <span class="ll-dot ll-dot--${dot}"></span>
      <span class="ll-time">${timeStr} ${emoji}</span>
      ${isUser ? `<span class="ll-badge ll-badge--you">${youLbl}</span>` : ''}
    </span>`;
  };

  const rows = LANG_LIST.map(l => {
    const m      = _LANG_META[l];
    const active = l === state.lang;
    const chk    = active ? '<span class="login-lang-item__check">✓</span>' : '';

    if (l === 'en') {
      const dots   = _EN_ZONES.map(z => _tzInfo(z.tz).dot);
      const best   = dots.includes('green') ? 'green' : dots.includes('yellow') ? 'yellow' : 'red';
      const isUser = uTz && _EN_ZONES.some(z => z.tz === uTz);
      const subs   = _EN_ZONES.map(z => {
        const { timeStr, emoji, dot } = _tzInfo(z.tz);
        const yu     = uTz === z.tz;
        const offset = _tzOffset(z.tz);
        const tip    = offset ? `${z.city} · ${offset}` : z.city;
        return `<div class="ll-subitem" data-action="login:lang-select" data-lang="en" data-tooltip="${tip}">
          <span class="ll-subitem__flag">${z.flag}</span>
          <span class="ll-subitem__city">${z.city}</span>
          <span class="ll-time-wrap">
            <span class="ll-dot ll-dot--${dot}"></span>
            <span class="ll-time">${timeStr} ${emoji}</span>
            ${yu ? `<span class="ll-badge ll-badge--you">${youLbl}</span>` : ''}
          </span>
        </div>`;
      }).join('');
      return `<div class="ll-group">
        <button class="login-lang-item${active?' active':''}" data-action="login:lang-select" data-lang="en" data-tooltip="${_tTip(m.tz)}">
          <span class="login-lang-item__flag">${m.flag}</span>
          <span class="login-lang-item__name">${m.name}</span>
          <span class="ll-time-wrap">
            <span class="ll-dot ll-dot--${best}"></span>
            ${isUser ? `<span class="ll-badge ll-badge--you">${youLbl}</span>` : ''}
          </span>
          ${chk}
        </button>
        <div class="ll-subitems">${subs}</div>
      </div>`;
    }

    const isUser = uTz === m.tz;
    return `<button class="login-lang-item${active?' active':''}" data-action="login:lang-select" data-lang="${l}" data-tooltip="${_tTip(m.tz)}">
      <span class="login-lang-item__flag">${m.flag}</span>
      <span class="login-lang-item__name">${m.name}</span>
      ${tRow(m.tz, isUser)}
      ${chk}
    </button>`;
  }).join('');

  list.innerHTML = rows;

  let leg = ge('ll-legend');
  if (!leg) {
    leg = document.createElement('p');
    leg.id = 'll-legend';
    leg.className = 'll-legend';
    ge('login-lang-modal-content')?.appendChild(leg);
  }
  leg.textContent = _LANG_LEGEND[lang] || _LANG_LEGEND.de;
}

// ── Wire handlers ─────────────────────────────────────
function _setupHandlers() {
  on('login:submit',      _handleNameSubmit);
  on('login:register',    _handleRegisterConfirm);
  on('login:reg:cancel',  _handleRegisterCancel);
  on('pin:key',           (el) => _handlePinKey(el));
  on('pin:del',           ()   => _handlePinDel());
  on('pin:forgot',        _handleForgot);

  on('login:info-open',  () => _openInfoSheet());
  on('login:info-close', () => _closeInfoSheet());
  on('login:info-cta',   () => { _closeInfoSheet(); setTimeout(() => ge('login-name-input')?.focus(), 320); });

  on('login:lang-open',  ()   => _toggleLangModal(true));
  on('login:lang-close', ()   => _toggleLangModal(false));

  on('login:lang-select', (el) => {
    const lang = el.dataset.lang;
    if (!lang) return;
    setLang(lang);
    import('../i18n.js?v=20261215g').then(m => m.setLang && m.setLang(lang)).catch(() => {});
    import('../state.js').then(({ setState }) => setState('userSelectedLang', lang));
    _toggleLangModal(false);
    _updateLangBtn();
    _updateTexts();
  });

  on('login:ac-select', (el) => {
    const username = el.dataset.username;
    if (!username) return;
    const input = ge('login-name-input');
    if (input) input.value = username;
    ge('login-autocomplete')?.classList.remove('open');
    _username = username;
    _handleNameSubmit();
  });

  // Close info sheet when clicking backdrop
  const infoBackdrop = ge('login-info-backdrop');
  if (infoBackdrop) infoBackdrop.addEventListener('click', () => _closeInfoSheet());

  // Close modal when clicking backdrop
  const modal = ge('login-lang-modal');
  if (modal) {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) _toggleLangModal(false);
    });
  }

  // Autocomplete + keyboard-scroll fix
  const input = ge('login-name-input');
  if (input) {
    input.addEventListener('input',   (e) => _renderAutocomplete(e.target.value));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter')  { e.preventDefault(); _handleNameSubmit(); }
      if (e.key === 'Escape') ge('login-autocomplete')?.classList.remove('open');
    });
    input.addEventListener('blur', () => {
      setTimeout(() => ge('login-autocomplete')?.classList.remove('open'), 160);
      // Remove extra padding once keyboard is closed
      setTimeout(() => {
        const screen = document.getElementById('screen-login');
        if (screen) screen.style.paddingBottom = '';
      }, 300);
    });

    // iOS keyboard fix: scroll so input + iOS autocomplete bar (≈160px) clear the keyboard.
    // padding-bottom on the screen gives iOS room to scroll into on FIRST tap.
    const scrollInputHigh = () => {
      const screen = document.getElementById('screen-login');
      const wrap   = input.closest('.login-input-wrap') || input;
      if (!screen || !wrap) return;
      const vvh  = window.visualViewport?.height || window.innerHeight;
      const rect = wrap.getBoundingClientRect();
      // How much we need to scroll to clear keyboard + autocomplete + iOS suggestion bar
      const needed  = rect.bottom + 226 - (vvh - 8);
      // Never push input above topbar (56px) + 16px gap
      const maxSafe = rect.top - 72;
      const excess  = Math.max(0, Math.min(needed, maxSafe));
      if (excess > 0) screen.scrollBy({ top: excess, behavior: 'smooth' });
    };

    // On touchstart: inject padding so the screen can scroll on first keyboard open
    input.addEventListener('touchstart', () => {
      const screen = document.getElementById('screen-login');
      if (screen) screen.style.paddingBottom = '500px';
    }, { passive: true });

    input.addEventListener('focus', () => {
      // Double-fire: 100ms catches fast keyboards, 400ms catches slow/first-open
      setTimeout(scrollInputHigh, 100);
      setTimeout(scrollInputHigh, 400);

      if (window.visualViewport) {
        let debounce;
        const onResize = () => { clearTimeout(debounce); debounce = setTimeout(scrollInputHigh, 80); };
        const cleanup  = () => { window.visualViewport.removeEventListener('resize', onResize); clearTimeout(debounce); };
        window.visualViewport.addEventListener('resize', onResize);
        input.addEventListener('blur', () => { cleanup(); }, { once: true });
      }
    });
  }
}

// ── Autocomplete ──────────────────────────────────────
function _renderAutocomplete(query) {
  const ac = ge('login-autocomplete');
  if (!ac) return;
  const q = (query || '').toLowerCase().replace('@', '').trim();
  if (!q) { ac.classList.remove('open'); return; }

  const members = state.db.members || {};
  const matches = Object.keys(members).filter(k => k.toLowerCase().includes(q)).slice(0, 5);
  if (!matches.length) { ac.classList.remove('open'); return; }

  ac.innerHTML = matches.map(m => {
    const display = fbDec(m);
    const hue = (m.charCodeAt(0) * 7 + (m.charCodeAt(1) || 0) * 13) % 360;
    return `<div class="login-ac-item" data-action="login:ac-select" data-username="${m}">
      <div class="login-ac-item__avatar" style="background:hsl(${hue},65%,42%)">${display.slice(0,2).toUpperCase()}</div>
      <span>@${display}</span>
    </div>`;
  }).join('');
  ac.classList.add('open');
}

// ── Name step ─────────────────────────────────────────
function _handleNameSubmit() {
  if (_step !== 'name') return;
  const input = ge('login-name-input');
  const val = (input?.value || '').trim();
  if (!val) { toast(t('loginNameRequired') || 'Benutzername eingeben', 'warning'); return; }

  if (!_isDBReady()) {
    _pendingVal = val.replace(/^@+/, '');
    toast(t('loginConnecting') || 'Verbinde mit Server... bitte warten', 'info', 5000);
    if (!_unsubDB) _watchDB();
    return;
  }

  // Normalize: strip leading @ (users often type @username, TikTok-style)
  const valNorm = val.replace(/^@+/, '');
  const valEnc  = fbEnc(valNorm);
  const members = state.db.members || {};
  const found   = Object.keys(members).find(k => {
    const kn = k.replace(/^@+/, '').toLowerCase();
    return kn === valNorm.toLowerCase() || kn === valEnc.toLowerCase();
  });

  if (!found) {
    _username = val;
    _showRegisterStep(val);
    return;
  }

  _username = found;
  const u = members[found];

  if (u.status && u.status !== 'active' && u.role !== 'admin') {
    toast(t('loginDenied') || 'Zugriff verweigert', 'error');
    return;
  }

  if (!u.memberPin) {
    const key = found;
    // window._nova is set synchronously at module load — avoids the async
    // import().then() gap during which state.db.members could change.
    if (window._nova?.loginAs) window._nova.loginAs(key);
    else import('../main.js').then(m => m.loginAs(key));
    return;
  }

  _step = 'pin';
  _showPinStep(found, u);
}

function _showPinStep(username, u) {
  const card     = document.querySelector('#screen-login .login-card');
  const mainEl   = document.querySelector('#screen-login .login-main');
  const pinStep  = ge('login-pin-step');
  const nameStep = ge('login-name-step');

  const greet = ge('pin-greet');
  if (greet) greet.textContent = `Hey ${username} 👋`;

  // Show pin step (opacity:0 from CSS) and hide name step
  if (pinStep)   pinStep.classList.remove('hidden');
  if (nameStep)  nameStep.classList.add('hidden');

  // Constrain container to 100dvh (no overflow, logo stays below header)
  mainEl?.classList.add('login-main--pin');

  // Double-rAF: ensures browser renders opacity:0 before triggering transition
  requestAnimationFrame(() => requestAnimationFrame(() => {
    card?.classList.add('pin-active');
  }));

  initPinPad({ maxLen: 4, onSubmit: (pin) => _checkPin(pin, u.memberPin) });
}

// ── Register step ─────────────────────────────────────
function _showRegisterStep(username) {
  _step = 'register';
  ge('login-name-step')?.classList.add('hidden');
  const regStep = ge('login-register-step');
  if (!regStep) return;
  regStep.classList.remove('hidden');

  const titleEl = regStep.querySelector('.login-reg__title');
  if (titleEl) titleEl.textContent = t('regTitle') || 'Neu hier?';

  const subEl = regStep.querySelector('.login-reg__sub');
  if (subEl) subEl.innerHTML =
    `<span style="color:var(--login-accent);font-weight:700">@${username}</span> ` +
    (t('regSub') || 'ist noch nicht registriert. Konto jetzt erstellen?');

  const confirmBtn = regStep.querySelector('[data-action="login:register"]');
  if (confirmBtn) confirmBtn.textContent = t('regConfirm') || '✓ Konto erstellen & einloggen';

  const backBtn = regStep.querySelector('[data-action="login:reg:cancel"]');
  if (backBtn) backBtn.textContent = t('regBack') || '← Zurück';
}

function _handleRegisterConfirm() {
  if (_step !== 'register') return;
  const username = _username;
  if (!username) return;

  if (!/^[a-zA-Z0-9_.]{2,24}$/.test(username)) {
    toast(t('loginUsernameFormat') || 'Nur Buchstaben, Zahlen, _ und . (2–24 Zeichen)', 'error');
    return;
  }

  const now = Date.now();
  const key = fbEnc(username);
  const newMember = {
    name:       username,
    role:       'member',
    status:     'active',
    lang:       state.lang || 'de',
    joinedAt:   now,
    online:     true,
    stats:      { given: 0, received: 0 },
    postsTotal: 0,
  };
  writeDB(`members/${key}`, newMember);

  // Optimistic local state update so loginAs() finds the member immediately
  if (!state.db.members) state.db.members = {};
  state.db.members[key] = newMember;

  const welcomeMsg = (t('loginWelcome') || 'Willkommen, @{name}! 🎉').replace('{name}', username);
  toast(welcomeMsg, 'success', 3000);
  // Pass isNew=true so loginAs does group assignment + notifications after Firebase is ready
  setTimeout(() => import('../main.js').then(m => m.loginAs(key, { isNew: true })), 800);
}

function _handleRegisterCancel() {
  _step = 'name';
  _username = '';
  ge('login-register-step')?.classList.add('hidden');
  ge('login-name-step')?.classList.remove('hidden');
  const input = ge('login-name-input');
  if (input) { input.value = ''; input.focus(); }
}

// ── PIN step ──────────────────────────────────────────
function _handlePinKey(el) {
  if (_step !== 'pin') return;
  handlePinKey(el, 4);
}
function _handlePinDel() {
  if (_step !== 'pin') return;
  handlePinDel(4);
}
function _checkPin(entered, stored) {
  if (btoa(entered) === stored) {
    haptic('success');
    if (window._nova?.loginAs) window._nova.loginAs(_username);
    else import('../main.js').then(m => m.loginAs(_username));
  } else {
    shakePin();
    resetPin(4);
    toast(t('pinWrong') || 'Falscher PIN', 'error');
  }
}
function _handleForgot() {
  const keyAtReset = _username;
  writeDB(`members/${keyAtReset}/memberPin`, null);
  setTimeout(() => {
    if (window._nova?.loginAs) window._nova.loginAs(keyAtReset);
    else import('../main.js').then(m => m.loginAs(keyAtReset));
    setTimeout(() => {
      import('../screens/settings.js?v=20261216').then(m => m.openPinSetup());
    }, 600);
  }, 300);
}

// ── Count-up animation ────────────────────────────────
function _countUp(el, target, duration) {
  if (!el) return;
  if (target === 0) { el.textContent = '0'; return; }
  const start = performance.now();
  const easeOut = (t) => 1 - Math.pow(1 - t, 3);
  const tick = (now) => {
    const progress = Math.min((now - start) / duration, 1);
    el.textContent = Math.round(easeOut(progress) * target).toLocaleString('de-DE');
    if (progress < 1) requestAnimationFrame(tick);
    else el.textContent = target.toLocaleString('de-DE');
  };
  requestAnimationFrame(tick);
}

// ── Reset ─────────────────────────────────────────────
function _reset() {
  _step = 'name';
  _username = '';

  const card   = document.querySelector('#screen-login .login-card');
  const mainEl = document.querySelector('#screen-login .login-main');
  card?.classList.remove('pin-active');
  mainEl?.classList.remove('login-main--pin');

  ge('login-name-step')?.classList.remove('hidden');
  ge('login-pin-step')?.classList.add('hidden');
  ge('login-register-step')?.classList.add('hidden');
  const input = ge('login-name-input');
  if (input) input.value = '';
  resetPin(4);
}

// ── Info Sheet ────────────────────────────────────────
function _infoTexts() {
  return _INFO_TEXTS[state.lang] || _INFO_TEXTS['de'];
}

function _renderInfoBody() {
  const tx = _infoTexts();
  const isRTL = state.lang === 'ar';
  return `
    <p class="lisheet-intro">${tx.intro}</p>
    <p class="lisheet-para">${tx.problem}</p>
    <div class="lisheet-divider"></div>
    <p class="lisheet-diff-title">${tx.diffTitle}</p>
    <p class="lisheet-para">${tx.diffText}</p>
    <ul class="lisheet-checklist">
      ${tx.items.map(([lead, body]) =>
        `<li><span class="lisheet-check">✦</span><span><strong>${lead}</strong> ${body}</span></li>`
      ).join('')}
    </ul>
    <p class="lisheet-para">${tx.outro}</p>
    <p class="lisheet-closing">${tx.closing}</p>
  `;
}

function _openInfoSheet() {
  const sheet    = ge('login-info-sheet');
  const backdrop = ge('login-info-backdrop');
  const title    = ge('login-info-title');
  const body     = ge('login-info-body');
  const cta      = ge('login-info-cta');
  if (!sheet) return;

  const tx = _infoTexts();
  if (title) title.textContent = tx.title;
  if (body)  body.innerHTML    = _renderInfoBody();
  if (cta)   cta.textContent   = tx.cta;

  const isRTL = state.lang === 'ar';
  sheet.setAttribute('dir', isRTL ? 'rtl' : 'ltr');

  backdrop?.classList.add('active');
  sheet.classList.add('active');
  document.body.style.overflow = 'hidden';

  // Mark as seen — hide first-visit badge
  try { localStorage.setItem('nova_info_seen', '1'); } catch (_) {}
  ge('login-info-badge')?.classList.add('hidden');
}

function _closeInfoSheet() {
  ge('login-info-sheet')?.classList.remove('active');
  ge('login-info-backdrop')?.classList.remove('active');
  document.body.style.overflow = '';
}

function _initInfoBadge() {
  const badge = ge('login-info-badge');
  if (!badge) return;
  try {
    if (localStorage.getItem('nova_info_seen')) {
      badge.classList.add('hidden');
      return;
    }
  } catch (_) {}
  const tx = _infoTexts();
  badge.textContent = tx.badge;
  badge.classList.remove('hidden');
}
