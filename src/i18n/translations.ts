export const languages = {
  en: ["English", "en-ZA"],
  af: ["Afrikaans", "af-ZA"],
  zu: ["isiZulu", "zu-ZA"],
  st: ["Sesotho", "st-ZA"],
  sn: ["chiShona", "sn-ZW"],
  fr: ["Français", "fr-FR"],
  es: ["Español", "es-ES"],
  pt: ["Português", "pt-PT"],
  el: ["Ελληνικά", "el-GR"],
  it: ["Italiano", "it-IT"],
  de: ["Deutsch", "de-DE"],
  zh: ["中文", "zh-CN"],
  ja: ["日本語", "ja-JP"]
} as const;

export type Language = keyof typeof languages;

export const codes = Object.keys(
  languages
) as Language[];

export function languageOf(
  value: unknown
): Language {
  return typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(
      languages,
      value
    )
    ? value as Language
    : "en";
}

const keys = [
  "language",
  "home",
  "about",
  "industries",
  "solutions",
  "engines",
  "pricing",
  "partners",
  "contact",
  "signIn",
  "signOut",
  "getStarted",
  "website",
  "apps",
  "software",
  "business",
  "inDevelopment",
  "earlyAccess",
  "example",
  "days",
  "hours",
  "minutes",
  "seconds",
  "customer",
  "admin",
  "partner",
  "dashboard",
  "billing",
  "support",
  "save",
  "cancel",
  "loading"
] as const;

export type Message = typeof keys[number];

const rows: Record<Language, string> = {
  en: "Language|Home|About|Industries|Solutions|Engines|Pricing|Partners|Contact|Sign in|Sign out|Get started|Website|Apps|Software|Complete Business|In development|Early access|Try an example|Days|Hours|Minutes|Seconds|Customer portal|Admin portal|Partner portal|Dashboard|Billing|Support|Save|Cancel|Loading…",

  af: "Taal|Tuis|Oor ons|Bedrywe|Oplossings|Enjins|Pryse|Vennote|Kontak|Meld aan|Meld af|Begin|Webwerf|Toepassings|Sagteware|Volledige besigheid|In ontwikkeling|Vroeë toegang|Probeer ’n voorbeeld|Dae|Ure|Minute|Sekondes|Kliënteportaal|Administrasieportaal|Vennootportaal|Kontrolepaneel|Fakturering|Ondersteuning|Stoor|Kanselleer|Laai…",

  zu: "Ulimi|Ekhaya|Mayelana nathi|Izimboni|Izixazululo|Izinjini|Amanani|Ozakwethu|Xhumana nathi|Ngena|Phuma|Qala|Iwebhusayithi|Izinhlelo zokusebenza|Isofthiwe|Ibhizinisi lonke|Kusathuthukiswa|Ukufinyelela kuqala|Zama isibonelo|Izinsuku|Amahora|Amaminithi|Amasekhondi|Ingosi yamakhasimende|Ingosi yokuphatha|Ingosi yozakwethu|Ideshibhodi|Ukukhokhisa|Usizo|Londoloza|Khansela|Iyalayisha…",

  st: "Puo|Lehae|Ka rona|Liindasteri|Litharollo|Lienjine|Litheko|Balekane|Ikopanye|Kena|Tsoa|Qala|Webosaete|Lisebelisoa|Softhwere|Khoebo kaofela|E ntse e ntlafatsoa|Phihlello ea pele|Leka mohlala|Matsatsi|Lihora|Metsotso|Metsotsoana|Sebaka sa bareki|Sebaka sa batsamaisi|Sebaka sa balekane|Boto ea taolo|Litefiso|Thuso|Boloka|Hlakola|E ea bula…",

  sn: "Mutauro|Kumba|Nezvedu|Maindasitiri|Mhinduro|Injini|Mitengo|Vatinodyidzana navo|Taura nesu|Pinda|Buda|Tanga|Webhusaiti|Maapp|Software|Bhizimisi rose|Ichiri kugadzirwa|Kutanga kuwana|Edza muenzaniso|Mazuva|Maawa|Maminitsi|Masekonzi|Peji revatengi|Peji revatungamiri|Peji revatinodyidzana navo|Dheshibhodhi|Mari inobhadharwa|Rubatsiro|Chengeta|Kanzura|Zviri kuvhurwa…",

  fr: "Langue|Accueil|À propos|Secteurs|Solutions|Moteurs|Tarifs|Partenaires|Contact|Connexion|Déconnexion|Commencer|Site web|Applications|Logiciels|Entreprise complète|En développement|Accès anticipé|Essayer un exemple|Jours|Heures|Minutes|Secondes|Espace client|Administration|Espace partenaire|Tableau de bord|Facturation|Assistance|Enregistrer|Annuler|Chargement…",

  es: "Idioma|Inicio|Nosotros|Sectores|Soluciones|Motores|Precios|Socios|Contacto|Iniciar sesión|Cerrar sesión|Empezar|Sitio web|Aplicaciones|Software|Empresa completa|En desarrollo|Acceso anticipado|Probar un ejemplo|Días|Horas|Minutos|Segundos|Portal de clientes|Administración|Portal de socios|Panel|Facturación|Ayuda|Guardar|Cancelar|Cargando…",

  pt: "Idioma|Início|Sobre nós|Setores|Soluções|Motores|Preços|Parceiros|Contacto|Entrar|Sair|Começar|Site|Aplicações|Software|Empresa completa|Em desenvolvimento|Acesso antecipado|Testar um exemplo|Dias|Horas|Minutos|Segundos|Portal do cliente|Administração|Portal do parceiro|Painel|Faturação|Apoio|Guardar|Cancelar|A carregar…",

  el: "Γλώσσα|Αρχική|Σχετικά|Κλάδοι|Λύσεις|Μηχανές|Τιμές|Συνεργάτες|Επικοινωνία|Σύνδεση|Αποσύνδεση|Έναρξη|Ιστότοπος|Εφαρμογές|Λογισμικό|Ολοκληρωμένη επιχείρηση|Σε ανάπτυξη|Πρώιμη πρόσβαση|Δοκιμή|Ημέρες|Ώρες|Λεπτά|Δευτερόλεπτα|Πύλη πελατών|Διαχείριση|Πύλη συνεργατών|Πίνακας ελέγχου|Χρέωση|Υποστήριξη|Αποθήκευση|Ακύρωση|Φόρτωση…",

  it: "Lingua|Home|Chi siamo|Settori|Soluzioni|Motori|Prezzi|Partner|Contatti|Accedi|Esci|Inizia|Sito web|App|Software|Azienda completa|In sviluppo|Accesso anticipato|Prova un esempio|Giorni|Ore|Minuti|Secondi|Portale clienti|Amministrazione|Portale partner|Pannello|Fatturazione|Assistenza|Salva|Annulla|Caricamento…",

  de: "Sprache|Startseite|Über uns|Branchen|Lösungen|Engines|Preise|Partner|Kontakt|Anmelden|Abmelden|Loslegen|Website|Apps|Software|Gesamtes Unternehmen|In Entwicklung|Vorabzugang|Beispiel testen|Tage|Stunden|Minuten|Sekunden|Kundenportal|Verwaltung|Partnerportal|Übersicht|Abrechnung|Hilfe|Speichern|Abbrechen|Laden…",

  zh: "语言|首页|关于我们|行业|解决方案|引擎|价格|合作伙伴|联系我们|登录|退出|开始|网站|应用|软件|完整业务|开发中|抢先体验|试用示例|天|小时|分钟|秒|客户门户|管理后台|合作伙伴门户|仪表盘|账单|支持|保存|取消|加载中…",

  ja: "言語|ホーム|会社概要|業種|ソリューション|エンジン|料金|パートナー|お問い合わせ|ログイン|ログアウト|始める|ウェブサイト|アプリ|ソフトウェア|業務全体|開発中|先行アクセス|例を試す|日|時間|分|秒|顧客ポータル|管理画面|パートナーポータル|ダッシュボード|請求|サポート|保存|キャンセル|読み込み中…"
};

const catalogue = new Map<
  Language,
  Record<Message, string>
>();

for (const code of codes) {
  const values = rows[code].split("|");

  if (
    values.length !== keys.length ||
    values.some(value => !value.trim())
  ) {
    throw new Error(
      "Check translation row " + code
    );
  }

  catalogue.set(
    code,
    Object.fromEntries(
      keys.map((key, index) => [
        key,
        values[index]
      ])
    ) as Record<Message, string>
  );
}

export function translate(
  code: Language,
  key: Message
): string {
  return (
    catalogue.get(code)?.[key] ??
    catalogue.get("en")![key]
  );
}

export function formats(code: Language) {
  const locale = languages[code][1];

  return {
    number: (value: number) =>
      new Intl.NumberFormat(
        locale
      ).format(value),

    money: (
      amount: number,
      currency = "ZAR"
    ) =>
      new Intl.NumberFormat(locale, {
        style: "currency",
        currency
      }).format(amount),

    date: (
      value: Date | number,
      timeZone = "Africa/Johannesburg"
    ) =>
      new Intl.DateTimeFormat(locale, {
        dateStyle: "medium",
        timeZone
      }).format(value)
  };
}
