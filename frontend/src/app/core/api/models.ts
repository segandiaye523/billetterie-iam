export type StatutPlace = 'LIBRE' | 'BLOQUEE' | 'VENDUE';
export type StatutEvenement = 'BROUILLON' | 'PUBLIE' | 'ANNULE';
export type StatutReservation = 'EN_ATTENTE' | 'PAYEE' | 'EXPIREE' | 'ANNULEE';
export type OperateurPaiement = 'WAVE' | 'ORANGE_MONEY';
export type StatutPaiement = 'INITIE' | 'SUCCES' | 'ECHEC' | 'REMBOURSE';
export type StatutBillet = 'VALIDE' | 'UTILISE' | 'REMBOURSE' | 'ANNULE';

export interface EvenementResume {
  id: string;
  titre: string;
  lieu: string;
  dateDebut: string;
  statut: StatutEvenement;
  prixMin: number | null;
  placesDisponibles: number;
  capaciteTotale: number;
}

export interface CategorieVue {
  id: string;
  nom: string;
  prix: number;
  capacite: number;
  placesParRang: number;
  disponibles: number;
}

export interface EvenementDetail {
  id: string;
  titre: string;
  description: string | null;
  lieu: string;
  dateDebut: string;
  statut: StatutEvenement;
  categories: CategorieVue[];
}

export interface PlaceVue {
  id: string;
  rang: string;
  numero: number;
  categorieId: string;
  statut: StatutPlace;
}

export interface PlaceStatut {
  id: string;
  statut: StatutPlace;
}

export interface LigneReservation {
  placeId: string;
  categorie: string;
  rang: string;
  numero: number;
  prix: number;
}

export interface ReservationVue {
  id: string;
  evenementId: string;
  evenementTitre: string;
  statut: StatutReservation;
  montantTotal: number;
  expiresAt: string;
  createdAt: string;
  serveurMaintenant: string;
  lignes: LigneReservation[];
}

export interface CategorieCreation {
  nom: string;
  prix: number;
  capacite: number;
  placesParRang: number;
}

export interface EvenementCreation {
  titre: string;
  description: string | null;
  lieu: string;
  dateDebut: string;
  categories: CategorieCreation[];
}

export type EvenementModification = Omit<EvenementCreation, 'categories'>;

export interface CategorieStats {
  id: string;
  nom: string;
  prix: number;
  capacite: number;
  placesParRang: number;
  libres: number;
  bloquees: number;
  vendues: number;
}

export interface EvenementOrganisateurVue {
  id: string;
  titre: string;
  description: string | null;
  lieu: string;
  dateDebut: string;
  statut: StatutEvenement;
  capaciteTotale: number;
  libres: number;
  bloquees: number;
  vendues: number;
  recette: number;
  categories: CategorieStats[];
}

/** Paiement mobile initié (Wave / Orange Money). */
export interface PaiementInitieVue {
  paiementId: string;
  reservationId: string;
  operateur: OperateurPaiement;
  telephoneMasque: string;
  montant: number;
  referenceExterne: string;
  statut: StatutPaiement;
}

/** Résultat du webhook signé du simulateur de paiement mobile. */
export interface WebhookResultatVue {
  idempotencyKey: string;
  statut: 'TRAITE' | 'DEJA_TRAITE' | 'ECHEC_PAIEMENT';
  reservationId: string;
  billetsGeneres: number;
}

/** Billet nominatif signé (JWT + QR code PNG data URL). */
export interface BilletVue {
  id: string;
  jti: string;
  reservationId: string;
  evenementId: string;
  evenementTitre: string;
  evenementLieu: string;
  evenementDate: string;
  categorie: string;
  rang: string;
  numero: number;
  prix: number;
  statut: StatutBillet;
  createdAt: string;
  dateScan: string | null;
  qrCodeDataUrl: string;
  qrPayload: string;
}

/** Erreur RFC 7807 renvoyée par l'API. */
export interface ProblemDetail {
  title?: string;
  detail?: string;
  status?: number;
}

// ---- Jour 4 : Contrôle d'accès, Remboursements & Suivi Organisateur ----

export type ModeSaisieScan = 'CAMERA' | 'MANUEL';
export type ResultatScan = 'VALIDE' | 'DEJA_UTILISE' | 'INVALIDE' | 'EXPIRE';

export interface ValidationBilletResponse {
  valide: boolean;
  resultat: ResultatScan;
  message: string;
  jti: string | null;
  evenementTitre: string | null;
  evenementLieu: string | null;
  categorie: string | null;
  place: string | null;
  scannedAt: string;
  premierScanAt: string | null;
  mode: ModeSaisieScan;
}

export interface HistoriqueScanVue {
  id: string;
  resultat: ResultatScan;
  message: string;
  jti: string | null;
  evenementTitre: string | null;
  categorie: string | null;
  place: string | null;
  mode: ModeSaisieScan;
  scannedAt: string;
}

export type StatutDemandeRemboursement = 'EN_ATTENTE' | 'APPROUVEE' | 'REFUSEE';

export interface DemandeRemboursementVue {
  id: string;
  reservationId: string;
  evenementId: string;
  evenementTitre: string;
  montant: number;
  nbPlaces: number;
  placesResume: string;
  motif: string;
  statut: StatutDemandeRemboursement;
  commentaireOrganisateur: string | null;
  createdAt: string;
  processedAt: string | null;
}

export interface BilletOrganisateurVue {
  id: string;
  jti: string;
  reservationId: string;
  categorie: string;
  rang: string;
  numero: number;
  prix: number;
  statut: StatutBillet;
  createdAt: string;
  dateScan: string | null;
}

// ---- Jour 5 : Audit, Sécurité, Administration IAM & Profil ----

export type ResultatAudit = 'SUCCES' | 'REFUSE' | 'ECHEC';

export interface AuditEntryVue {
  id: string;
  action: string;
  acteurId: string | null;
  acteurUsername: string | null;
  cibleType: string;
  cibleId: string | null;
  resultat: ResultatAudit;
  resume: string;
  detailsDechiffres: string | null;
  chiffreEnBase: boolean;
  createdAt: string;
}

export interface UtilisateurAdminVue {
  id: string;
  username: string;
  email: string | null;
  prenom: string | null;
  nom: string | null;
  actif: boolean;
  roles: string[];
  mfaConfigure: boolean;
  mfaEnAttenteConfiguration: boolean;
}

export interface ProfilUtilisateurVue {
  id: string;
  username: string;
  email: string | null;
  nomComplet: string | null;
  roles: string[];
}
