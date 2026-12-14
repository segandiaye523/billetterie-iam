export type StatutPlace = 'LIBRE' | 'BLOQUEE' | 'VENDUE';
export type StatutEvenement = 'BROUILLON' | 'PUBLIE' | 'ANNULE';
export type TypeEvenement =
  | 'GALA'
  | 'CONFERENCE'
  | 'CONCERT'
  | 'SPORT'
  | 'FESTIVAL'
  | 'SPECTACLE'
  | 'AUTRE';
export type StatutReservation = 'EN_ATTENTE' | 'PAYEE' | 'EXPIREE' | 'ANNULEE';
export type OperateurPaiement = 'WAVE' | 'ORANGE_MONEY';
export type StatutPaiement = 'INITIE' | 'SUCCES' | 'ECHEC' | 'REMBOURSE';
export type StatutBillet = 'VALIDE' | 'UTILISE' | 'REMBOURSE' | 'ANNULE';

export interface TypeEvenementMeta {
  code: TypeEvenement;
  libelle: string;
  icone: string;
  imageParDefaut: string;
  sceneLibelle: string;
}

export const TYPES_EVENEMENT: readonly TypeEvenementMeta[] = [
  {
    code: 'GALA',
    libelle: 'Gala & Soirée',
    icone: '🥂',
    imageParDefaut: '/images/evenements/gala-tdsi.jpg',
    sceneLibelle: 'PODIUM D’HONNEUR / ESTRADE DE GALA',
  },
  {
    code: 'CONFERENCE',
    libelle: 'Conférence & Tech',
    icone: '🎓',
    imageParDefaut: '/images/evenements/conference-tech.jpg',
    sceneLibelle: 'TRIBUNE ORATEURS / ÉCRAN PRINCIPAL',
  },
  {
    code: 'CONCERT',
    libelle: 'Concert & Musique',
    icone: '🎤',
    imageParDefaut: '/images/evenements/concert-dakar.jpg',
    sceneLibelle: 'SCÈNE PRINCIPALE / ARTISTE',
  },
  {
    code: 'SPORT',
    libelle: 'Sport & Compétition',
    icone: '⚽',
    imageParDefaut: '/images/evenements/sport-diamniadio.jpg',
    sceneLibelle: 'TERRAIN / ARÈNE',
  },
  {
    code: 'FESTIVAL',
    libelle: 'Festival & Culture',
    icone: '🎷',
    imageParDefaut: '/images/evenements/festival-culture.jpg',
    sceneLibelle: 'SCÈNE / ESPACE CENTRAL',
  },
  {
    code: 'SPECTACLE',
    libelle: 'Spectacle & Arts',
    icone: '🎭',
    imageParDefaut: '/images/evenements/festival-culture.jpg',
    sceneLibelle: 'SCÈNE / PLATEAU',
  },
  {
    code: 'AUTRE',
    libelle: 'Événement',
    icone: '✨',
    imageParDefaut: '/images/evenements/gala-tdsi.jpg',
    sceneLibelle: 'ESPACE PRINCIPAL / PODIUM',
  },
];

export function metaTypeEvenement(type?: TypeEvenement | null): TypeEvenementMeta {
  return TYPES_EVENEMENT.find((t) => t.code === type) ?? TYPES_EVENEMENT[TYPES_EVENEMENT.length - 1];
}

export function visuelEvenement(
  imageUrl?: string | null,
  type?: TypeEvenement | null,
): string {
  if (imageUrl && imageUrl.trim().length > 0) {
    return imageUrl;
  }
  return metaTypeEvenement(type).imageParDefaut;
}

export interface EvenementResume {
  id: string;
  titre: string;
  lieu: string;
  dateDebut: string;
  statut: StatutEvenement;
  typeEvenement: TypeEvenement;
  imageUrl: string | null;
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
  typeEvenement: TypeEvenement;
  imageUrl: string | null;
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
  typeEvenement: TypeEvenement;
  imageUrl: string | null;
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
  typeEvenement: TypeEvenement;
  imageUrl: string | null;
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
  evenementType: TypeEvenement | null;
  evenementImageUrl: string | null;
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

// ---- Sponsors / partenaires ----
export type NiveauSponsor = 'PLATINE' | 'OR' | 'ARGENT' | 'PARTENAIRE';

export const NIVEAUX_SPONSOR: readonly { code: NiveauSponsor; libelle: string; pluriel: string }[] = [
  { code: 'PLATINE', libelle: 'Partenaire Platine', pluriel: 'Partenaires Platine' },
  { code: 'OR', libelle: 'Partenaire Or', pluriel: 'Partenaires Or' },
  { code: 'ARGENT', libelle: 'Partenaire Argent', pluriel: 'Partenaires Argent' },
  { code: 'PARTENAIRE', libelle: 'Partenaire officiel', pluriel: 'Partenaires officiels & médias' },
];

export function libelleNiveauSponsor(niveau: NiveauSponsor): string {
  return NIVEAUX_SPONSOR.find((n) => n.code === niveau)?.libelle ?? niveau;
}

export interface SponsorPublicVue {
  id: string;
  nom: string;
  description: string | null;
  siteWeb: string | null;
  niveau: NiveauSponsor;
  logoUrl: string | null;
}

export interface SponsorAdminVue extends SponsorPublicVue {
  ordre: number;
  actif: boolean;
  dateDebut: string | null;
  dateFin: string | null;
  visibleAujourdhui: boolean;
  createdAt: string;
}

export interface SponsorRequete {
  nom: string;
  description: string | null;
  siteWeb: string | null;
  niveau: NiveauSponsor;
  ordre: number | null;
  actif: boolean;
  dateDebut: string | null;
  dateFin: string | null;
}

// ---- Achat sans compte (invité) ----
export type CanalLivraison = 'EMAIL' | 'WHATSAPP';

export interface CommandeInviteVue {
  reservation: ReservationVue;
  /** Jeton secret d'accès à la commande : à conserver côté navigateur, jamais réaffiché par l'API. */
  jetonAcces: string;
}

export interface PaiementInviteRequete {
  operateur: OperateurPaiement;
  telephone: string;
  canal: CanalLivraison;
  email: string | null;
  whatsapp: string | null;
  nom: string | null;
}

export interface LivraisonVue {
  canal: CanalLivraison;
  destinationMasquee: string;
}

export interface PaiementInviteVue {
  paiement: PaiementInitieVue;
  livraison: LivraisonVue;
}

export interface MessageWhatsAppVue {
  id: string;
  contenu: string;
  envoyeLe: string;
}
