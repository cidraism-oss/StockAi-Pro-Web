import {
  languages,
  translate,
  type Language
} from "../i18n/translations";

const words: Record<
  Language,
  [
    string,
    string,
    string,
    string,
    string,
    string,
    string
  ]
> = {
  en: [
    "Voice",
    "Listen",
    "Stop",
    "Open",
    "Cancel",
    "Dashboard",
    "Orders"
  ],

  af: [
    "Stem",
    "Luister",
    "Stop",
    "Maak oop",
    "Kanselleer",
    "Kontrolepaneel",
    "Bestellings"
  ],

  zu: [
    "Izwi",
    "Lalela",
    "Yima",
    "Vula",
    "Khansela",
    "Ideshibhodi",
    "Ama-oda"
  ],

  st: [
    "Lentswe",
    "Mamela",
    "Emisa",
    "Bula",
    "Hlakola",
    "Dashboard",
    "Diodara"
  ],

  sn: [
    "Inzwi",
    "Teerera",
    "Mira",
    "Vhura",
    "Kanzura",
    "Dashboard",
    "Maodha"
  ],

  fr: [
    "Voix",
    "Écouter",
    "Arrêter",
    "Ouvrir",
    "Annuler",
    "Tableau de bord",
    "Commandes"
  ],

  es: [
    "Voz",
    "Escuchar",
    "Detener",
    "Abrir",
    "Cancelar",
    "Panel",
    "Pedidos"
  ],

  pt: [
    "Voz",
    "Ouvir",
    "Parar",
    "Abrir",
    "Cancelar",
    "Painel",
    "Encomendas"
  ],

  el: [
    "Φωνή",
    "Ακρόαση",
    "Διακοπή",
    "Άνοιγμα",
    "Ακύρωση",
    "Πίνακας",
    "Παραγγελίες"
  ],

  it: [
    "Voce",
    "Ascolta",
    "Ferma",
    "Apri",
    "Annulla",
    "Pannello",
    "Ordini"
  ],

  de: [
    "Sprache",
    "Zuhören",
    "Stopp",
    "Öffnen",
    "Abbrechen",
    "Übersicht",
    "Bestellungen"
  ],

  zh: [
    "语音",
    "聆听",
    "停止",
    "打开",
    "取消",
    "控制面板",
    "订单"
  ],

  ja: [
    "音声",
    "聞く",
    "停止",
    "開く",
    "キャンセル",
    "ダッシュボード",
    "注文"
  ]
};

export function voiceText(lang: Language) {
  const [
    voice,
    listen,
    stop,
    open,
    cancel,
    dashboard,
    orders
  ] = words[lang];

  return {
    voice,
    listen,
    stop,
    open,
    cancel,

    locale: languages[lang][1],

    labels: {
      home: translate(lang, "home"),
      solutions: translate(lang, "solutions"),
      start: translate(lang, "getStarted"),
      signin: translate(lang, "signIn"),
      dashboard,
      orders,
      interview: "Interview",
      brief: "Brief",
      profile: "Business profile",
      memory: "Project memory",
      staff: "Staff",
      core: "StockAI Core"
    }
  };
}
