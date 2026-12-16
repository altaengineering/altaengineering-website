// Rollen, Rechte und Zustandsmaschine an einer Stelle. Was hier nicht steht, ist nicht erlaubt.
export const ROLLEN = {
  kunde: 'Kunde',
  projektleitung: 'Projektleitung',
  engineering_team: 'Engineering-Team',
  admin: 'Administration',
};

const PL = 'projektleitung', TEAM = 'engineering_team', ADMIN = 'admin', KUNDE = 'kunde';

export const RECHTE = {
  'anfrage.erfassen':      [KUNDE],
  'vorgang.priorisieren':  [PL, TEAM],
  'richtpreis.bearbeiten': [PL, TEAM],
  'eintrag.erfassen':      [PL, TEAM],
  'eintrag.sichtbar':      [PL],
  'freigabe.entwerfen':    [PL, TEAM],
  'freigabe.senden':       [PL],
  'freigabe.entscheiden':  [KUNDE],
  'nachricht.schreiben':   [KUNDE, PL, TEAM],
  'nachfassen.verwalten':  [PL, TEAM],
  'system.ansehen':        [PL, ADMIN],
  'audit.ansehen':         [PL, ADMIN],
  'stopp.schalten':        [PL, ADMIN],
  'flags.schalten':        [ADMIN],
  'jobs.verwalten':        [PL, ADMIN],
  'sandbox.stoeren':       [ADMIN],
};

export const darf = (rolle, recht) => RECHTE[recht]?.includes(rolle) ?? false;

export const UEBERGAENGE = [
  { von: 'eingegangen',           nach: 'in_pruefung',           rollen: [PL, TEAM], knopf: 'In Prüfung nehmen' },
  { von: 'in_pruefung',           nach: 'rueckfrage',            rollen: [PL, TEAM], knopf: 'Rückfrage an Kunden', grund: 'Was fehlt? (sieht der Kunde)' },
  { von: 'rueckfrage',            nach: 'in_pruefung',           rollen: [PL, TEAM], knopf: 'Rückfrage beantwortet, weiter prüfen' },
  { von: 'in_pruefung',           nach: 'richtpreis_entwurf',    rollen: [PL, TEAM], knopf: 'Richtpreis zur Freigabe vorlegen', brauchtPreis: true },
  { von: 'richtpreis_entwurf',    nach: 'in_pruefung',           rollen: [PL],       knopf: 'Zurück ans Team', grund: 'Was soll überarbeitet werden? (intern)' },
  { von: 'richtpreis_entwurf',    nach: 'richtpreis_beim_kunden', rollen: [PL],       knopf: 'Richtpreis an Kunden freigeben', brauchtPreis: true, flag: 'richtpreis_fuer_kunden' },
  { von: 'richtpreis_beim_kunden', nach: 'beauftragt',           rollen: [KUNDE],    knopf: 'Auf dieser Basis beauftragen' },
  { von: 'richtpreis_beim_kunden', nach: 'abgelehnt',            rollen: [KUNDE],    knopf: 'Ablehnen', grund: 'Grund der Ablehnung' },
  { von: 'beauftragt',            nach: 'projekt',               rollen: [PL],       knopf: 'In Projekt überführen', ereignis: 'projekt.eroeffnet' },
  { von: 'projekt',               nach: 'abgeschlossen',         rollen: [PL],       knopf: 'Projekt abschliessen' },
  { von: 'eingegangen',           nach: 'nicht_weiterverfolgt',  rollen: [PL],       knopf: 'Nicht weiterverfolgen', grund: 'Grund (intern)' },
  { von: 'in_pruefung',           nach: 'nicht_weiterverfolgt',  rollen: [PL],       knopf: 'Nicht weiterverfolgen', grund: 'Grund (intern)' },
  { von: 'rueckfrage',            nach: 'nicht_weiterverfolgt',  rollen: [PL],       knopf: 'Nicht weiterverfolgen', grund: 'Grund (intern)' },
];

export const STATUS_INTERN = {
  eingegangen: 'Eingegangen', in_pruefung: 'In Prüfung', rueckfrage: 'Rückfrage beim Kunden',
  richtpreis_entwurf: 'Richtpreis wartet auf Freigabe', richtpreis_beim_kunden: 'Richtpreis beim Kunden',
  beauftragt: 'Beauftragt, noch kein Projekt', projekt: 'Projekt läuft', abgeschlossen: 'Abgeschlossen',
  abgelehnt: 'Vom Kunden abgelehnt', nicht_weiterverfolgt: 'Nicht weiterverfolgt',
};

// Was der Kunde als Status sieht. Interne Zwischenschritte fallen zusammen.
export const STATUS_KUNDE = {
  eingegangen: 'Eingegangen', in_pruefung: 'In Prüfung', rueckfrage: 'Rückfrage an Sie',
  richtpreis_entwurf: 'In Prüfung', richtpreis_beim_kunden: 'Richtpreis liegt vor',
  beauftragt: 'Beauftragt', projekt: 'Projekt läuft', abgeschlossen: 'Abgeschlossen',
  abgelehnt: 'Abgelehnt', nicht_weiterverfolgt: 'Geschlossen',
};

// Ab hier darf der Kunde den Richtpreis sehen (sofern er ihm freigegeben wurde).
export const PREIS_SICHTBAR = ['richtpreis_beim_kunden', 'beauftragt', 'projekt', 'abgeschlossen', 'abgelehnt'];

export const FLAGS = {
  kunden_anfragen:        { standard: true, name: 'Kunden dürfen neue Anfragen erfassen' },
  kunden_nachrichten:     { standard: true, name: 'Kunden dürfen Nachrichten schreiben' },
  richtpreis_fuer_kunden: { standard: true, name: 'Richtpreise dürfen Kunden gezeigt werden' },
  adapter_erp:            { standard: true, name: 'Adapter ERP' },
  adapter_zeiterfassung:  { standard: true, name: 'Adapter Zeiterfassung' },
  adapter_dokumente:      { standard: true, name: 'Adapter Dokumente' },
  adapter_benachrichtigung: { standard: true, name: 'Adapter Benachrichtigungen' },
};
