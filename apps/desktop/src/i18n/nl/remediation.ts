import type { remediation as en } from "../en/remediation";

export const remediation: typeof en = {
  title: "Herstel",
  subtitle: "Werk elk uniek geheim af: onderzoeken, roteren bij de aanbieder, uitkomst vastleggen.",
  manualTitle: "Jij hebt de regie.",
  manualBody:
    "Statussen veranderen alleen als jij ze verandert. SecurityPassDetector roteert, trekt in of verwijdert zelf nooit iets — doe dat bij de aanbieder en leg het daarna hier vast.",
  emptyTitle: "Niets te herstellen",
  emptyBody: "Er zijn geen bevindingen in de huidige resultaten. Voer een scan uit om je AI-sessiegeschiedenis te controleren.",
  moved: "Verplaatst naar “{status}”",
  showMore: "Meer tonen (nog {n})",
  laneEmpty: "Hier staan geen geheimen",
  progress: {
    label: "Voortgang van het herstel",
    handled: "Afgehandeld",
    ofTotal: "van {total} unieke geheimen",
    open: "{n} nog open",
    bySeverity: "Per ernst",
    filterHint: "Kies een rij om het bord te filteren",
    severityRow: "{open} open van {total}",
  },
  lane: {
    new: "Nieuw",
    investigating: "In onderzoek",
    confirmed: "Bevestigd",
    rotation_required: "Rotatie vereist",
    done: "Geroteerd / ingetrokken / opgelost",
    dismissed: "Vals-positief / geaccepteerd risico",
  },
  laneHint: {
    new: "Nog niet bekeken.",
    investigating: "Controleren of de waarde echt en nog geldig is.",
    confirmed: "Een echt geheim; bepaal wat er moet gebeuren.",
    rotation_required: "Moet bij de aanbieder worden vervangen of ingetrokken.",
    done: "Afgehandeld: het inloggegeven werkt niet meer of de kwestie is gesloten.",
    dismissed: "Geen echt geheim, of een risico dat je bewust accepteert.",
  },
  card: {
    open: "Details openen voor {rule}",
    occurrences: "Vindplaatsen",
    risk: "Hoogste risico",
    checklist: "{done}/{total} stappen",
    checklistNotStarted: "Checklist niet gestart",
    lastSeen: "gezien {when}",
    move: "Verplaatsen naar…",
    moveLabel: "{rule} naar een andere status verplaatsen",
  },
};
