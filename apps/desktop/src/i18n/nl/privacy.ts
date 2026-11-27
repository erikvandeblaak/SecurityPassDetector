import type { privacy as en } from "../en/privacy";

export const privacy: typeof en = {
  title: "Privacycentrum",
  subtitle: "Mogelijke persoons-, financiële en infrastructuurgegevens in je AI-sessiegeschiedenis",
  scan: "Privacyscan starten",
  caveat: {
    title: "Dit zijn mogelijke bevindingen.",
    body: "Patronen zoals e-mailadressen, telefoonnummers, IBAN's of burgerservicenummers worden herkend aan hun vorm. Een geldige controlesom toont alleen aan dat een nummer correct is opgebouwd; het bewijst niet dat het bij een echte persoon of rekening hoort. Beoordeel elke bevinding in haar context voordat je conclusies trekt.",
  },
  noScan: {
    title: "Nog geen privacyscan",
    body: "Een privacyscan zoekt alleen naar persoons-, financiële en infrastructuurgegevens in je lokale AI-sessiegeschiedenis. Niets verlaat deze computer.",
  },
  empty: {
    title: "Geen mogelijke privacygegevens gevonden",
    body: "De huidige resultaten bevatten geen bevindingen van privacyregels. Detectie is heuristisch, dus dit is geen garantie.",
  },
  stat: {
    total: "Privacybevindingen",
    unique: "{n} unieke waarden",
    other: "{n} privacybevinding(en) in andere categorieën. Bekijk alle privacybevindingen",
  },
  kind: {
    personal: "Persoonsgegevens",
    financial: "Financiële gegevens",
    infrastructure: "Infrastructuurinformatie",
    other: "Overig",
  },
  list: {
    title: "Bevindingen per soort gegeven",
    subtitle: "Gegroepeerd per detectieregel. Kies een rij om die bevindingen te openen",
    findings: "bevindingen",
    more: "+{n} meer",
    meta: "{unique} unieke waarde(n) · {sessions} sessie(s) · {projects} project(en)",
  },
  guidance: {
    title: "AVG / GDPR-richtlijnen",
    subtitle: "Algemene aanwijzingen voor het omgaan met deze bevindingen",
    minimise: {
      title: "Deel minder met AI-assistenten",
      body: "Dataminimalisatie (AVG art. 5) betekent dat je niet meer persoonsgegevens gebruikt dan de taak vereist. Gebruik fictieve of gemaskeerde gegevens in prompts en houd klantexports, logbestanden en databasedumps buiten AI-sessies.",
    },
    assess: {
      title: "Ga na of de gegevens echt zijn",
      body: "Bepaal per bevinding of het om echte persoonsgegevens, testgegevens of een vals-positief gaat. Leg de status vast in de Bevindingenverkenner, zodat de uitkomst gedocumenteerd blijft.",
    },
    special: {
      title: "Wees extra voorzichtig met identificatienummers en gevoelige gegevens",
      body: "Nationale identificatienummers zoals het BSN mogen alleen worden gebruikt waar de wet dat toestaat (UAVG art. 46). Gezondheidsgegevens en andere bijzondere categorieën (AVG art. 9) en financiële gegevens zoals kaartnummers vragen om een strengere omgang.",
    },
    retention: {
      title: "Bewaar het niet langer dan nodig",
      body: "Sessiegeschiedenis met persoonsgegevens valt onder opslagbeperking. Verwijder sessies die je niet meer nodig hebt of maak een geredigeerde kopie, en overweeg een kortere bewaartermijn in de AI-tool zelf.",
    },
    breach: {
      title: "Beoordeel of dit een datalek is",
      body: "Als echte persoonsgegevens bij een partij zijn beland die ze niet had mogen krijgen, kan dit een inbreuk in verband met persoonsgegevens zijn. Betrek je privacy officer of FG: een meldplichtig datalek moet binnen 72 uur na ontdekking worden gemeld bij de toezichthouder (in Nederland de Autoriteit Persoonsgegevens) (AVG art. 33).",
    },
    processor: {
      title: "Weet waar je prompts terechtkomen",
      body: "Deze app scant alleen lokale bestanden en kan niet zien wat een AI-aanbieder heeft opgeslagen. Raadpleeg de afspraken van je organisatie met de aanbieder (verwerkersovereenkomst, bewaar- en trainingsinstellingen) voor gegevens die in een prompt zijn verstuurd.",
    },
    disclaimer: "Algemene informatie, geen juridisch advies. De privacy officer of FG van je organisatie bepaalt hoe deze regels in jouw situatie gelden.",
  },
  method: {
    title: "Hoe privacydetectie werkt",
    patterns: "Regels herkennen de vorm van de gegevens, waar mogelijk ondersteund door trefwoorden in de buurt.",
    checksum: "Controlesommen (IBAN, betaalkaarten, BSN) verminderen vals-positieven, maar zeggen niets over de vraag of de gegevens echt of in gebruik zijn.",
    masked: "Waarden worden gemaskeerd voordat ze dit venster bereiken; de volledige waarde wordt nooit opgeslagen of getoond.",
    local: "Alles draait lokaal. Er wordt niets online gevalideerd.",
  },
};
