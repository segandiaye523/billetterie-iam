import { HttpClient, HttpErrorResponse, HttpHeaders, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import {
  AuditEntryVue,
  BilletOrganisateurVue,
  BilletVue,
  CommandeInviteVue,
  DemandeRemboursementVue,
  EvenementCreation,
  EvenementDetail,
  EvenementModification,
  EvenementOrganisateurVue,
  EvenementResume,
  HistoriqueScanVue,
  MessageWhatsAppVue,
  ModeSaisieScan,
  OperateurPaiement,
  PaiementInitieVue,
  PaiementInviteRequete,
  PaiementInviteVue,
  PlaceVue,
  ProblemDetail,
  ProfilUtilisateurVue,
  ReservationVue,
  SponsorAdminVue,
  SponsorPublicVue,
  SponsorRequete,
  UtilisateurAdminVue,
  ValidationBilletResponse,
  WebhookResultatVue,
} from './models';

/** Accès typé à l'API REST (toutes les URL sont relatives : même origine via Nginx). */
@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);

  // ---- Public ----
  catalogue(): Observable<EvenementResume[]> {
    return this.http.get<EvenementResume[]>('/api/evenements');
  }
  evenement(id: string): Observable<EvenementDetail> {
    return this.http.get<EvenementDetail>(`/api/evenements/${id}`);
  }
  plan(id: string): Observable<PlaceVue[]> {
    return this.http.get<PlaceVue[]>(`/api/evenements/${id}/places`);
  }

  // ---- Achat sans compte (accès à la commande par jeton) ----
  reserverInvite(evenementId: string, placeIds: string[]): Observable<CommandeInviteVue> {
    return this.http.post<CommandeInviteVue>('/api/invite/reservations', { evenementId, placeIds });
  }
  commandeInvite(id: string, jeton: string): Observable<ReservationVue> {
    return this.http.get<ReservationVue>(`/api/invite/reservations/${id}`, { headers: enteteJeton(jeton) });
  }
  annulerCommandeInvite(id: string, jeton: string): Observable<void> {
    return this.http.delete<void>(`/api/invite/reservations/${id}`, { headers: enteteJeton(jeton) });
  }
  payerCommandeInvite(id: string, jeton: string, requete: PaiementInviteRequete): Observable<PaiementInviteVue> {
    return this.http.post<PaiementInviteVue>(`/api/invite/reservations/${id}/paiement`, requete, {
      headers: enteteJeton(jeton),
    });
  }
  simulerPaiementInvite(
    id: string,
    jeton: string,
    paiementId: string,
    resultat: 'SUCCES' | 'ECHEC',
  ): Observable<WebhookResultatVue> {
    return this.http.post<WebhookResultatVue>(
      `/api/invite/reservations/${id}/paiement/${paiementId}/simuler`,
      { resultat, idempotencyKey: `whk-${paiementId}-${resultat}` },
      { headers: enteteJeton(jeton) },
    );
  }
  billetsInvite(id: string, jeton: string): Observable<BilletVue[]> {
    return this.http.get<BilletVue[]>(`/api/invite/reservations/${id}/billets`, { headers: enteteJeton(jeton) });
  }
  boiteWhatsAppDemo(numero: string): Observable<MessageWhatsAppVue[]> {
    return this.http.get<MessageWhatsAppVue[]>(`/api/demo/whatsapp/${encodeURIComponent(numero)}`);
  }

  // ---- Client ----
  reserver(evenementId: string, placeIds: string[]): Observable<ReservationVue> {
    return this.http.post<ReservationVue>('/api/reservations', { evenementId, placeIds });
  }
  mesReservations(): Observable<ReservationVue[]> {
    return this.http.get<ReservationVue[]>('/api/reservations/mes');
  }
  reservation(id: string): Observable<ReservationVue> {
    return this.http.get<ReservationVue>(`/api/reservations/${id}`);
  }
  annulerReservation(id: string): Observable<void> {
    return this.http.delete<void>(`/api/reservations/${id}`);
  }
  initierPaiement(
    reservationId: string,
    operateur: OperateurPaiement,
    telephone: string,
  ): Observable<PaiementInitieVue> {
    return this.http.post<PaiementInitieVue>('/api/paiements/initier', {
      reservationId,
      operateur,
      telephone,
    });
  }
  confirmerPaiementSimule(
    paiementId: string,
    resultat: 'SUCCES' | 'ECHEC',
    idempotencyKey?: string,
  ): Observable<WebhookResultatVue> {
    const body: { resultat: 'SUCCES' | 'ECHEC'; idempotencyKey?: string } = idempotencyKey
      ? { resultat, idempotencyKey }
      : { resultat };
    return this.http.post<WebhookResultatVue>(
      `/api/simulateur/paiements/${paiementId}/confirmer`,
      body,
    );
  }
  mesBillets(): Observable<BilletVue[]> {
    return this.http.get<BilletVue[]>('/api/billets/mes-billets');
  }

  // ---- Remboursements (Client & Organisateur) ----
  demanderRemboursement(reservationId: string, motif: string): Observable<DemandeRemboursementVue> {
    return this.http.post<DemandeRemboursementVue>('/api/remboursements', { reservationId, motif });
  }
  mesRemboursements(): Observable<DemandeRemboursementVue[]> {
    return this.http.get<DemandeRemboursementVue[]>('/api/remboursements/mes');
  }
  remboursementsOrganisateur(): Observable<DemandeRemboursementVue[]> {
    return this.http.get<DemandeRemboursementVue[]>('/api/organisateur/remboursements');
  }
  approuverRemboursement(id: string, commentaire?: string): Observable<DemandeRemboursementVue> {
    const body: { commentaire?: string } = commentaire?.trim()
      ? { commentaire: commentaire.trim() }
      : {};
    return this.http.post<DemandeRemboursementVue>(
      `/api/organisateur/remboursements/${id}/approuver`,
      body,
    );
  }
  refuserRemboursement(id: string, commentaire?: string): Observable<DemandeRemboursementVue> {
    const body: { commentaire?: string } = commentaire?.trim()
      ? { commentaire: commentaire.trim() }
      : {};
    return this.http.post<DemandeRemboursementVue>(
      `/api/organisateur/remboursements/${id}/refuser`,
      body,
    );
  }

  // ---- Contrôleur ----
  validerBillet(code: string, mode: ModeSaisieScan): Observable<ValidationBilletResponse> {
    return this.http.post<ValidationBilletResponse>('/api/billets/valider', { code, mode });
  }
  historiqueScans(): Observable<HistoriqueScanVue[]> {
    return this.http.get<HistoriqueScanVue[]>('/api/controleur/scans');
  }

  // ---- Organisateur ----
  mesEvenements(): Observable<EvenementOrganisateurVue[]> {
    return this.http.get<EvenementOrganisateurVue[]>('/api/organisateur/evenements');
  }
  monEvenement(id: string): Observable<EvenementOrganisateurVue> {
    return this.http.get<EvenementOrganisateurVue>(`/api/organisateur/evenements/${id}`);
  }
  creerEvenement(e: EvenementCreation): Observable<EvenementOrganisateurVue> {
    return this.http.post<EvenementOrganisateurVue>('/api/organisateur/evenements', e);
  }
  modifierEvenement(id: string, e: EvenementModification): Observable<EvenementOrganisateurVue> {
    return this.http.put<EvenementOrganisateurVue>(`/api/organisateur/evenements/${id}`, e);
  }
  publierEvenement(id: string): Observable<EvenementOrganisateurVue> {
    return this.http.post<EvenementOrganisateurVue>(`/api/organisateur/evenements/${id}/publier`, {});
  }
  annulerEvenement(id: string): Observable<EvenementOrganisateurVue> {
    return this.http.post<EvenementOrganisateurVue>(`/api/organisateur/evenements/${id}/annuler`, {});
  }
  supprimerEvenement(id: string): Observable<void> {
    return this.http.delete<void>(`/api/organisateur/evenements/${id}`);
  }
  billetsEvenement(evenementId: string): Observable<BilletOrganisateurVue[]> {
    return this.http.get<BilletOrganisateurVue[]>(
      `/api/organisateur/evenements/${evenementId}/billets`,
    );
  }
  exporterBilletsCsv(evenementId: string): Observable<Blob> {
    return this.http.get(`/api/organisateur/evenements/${evenementId}/billets.csv`, {
      responseType: 'blob',
    });
  }

  // ---- Profil authentifié ----
  monProfil(): Observable<ProfilUtilisateurVue> {
    return this.http.get<ProfilUtilisateurVue>('/api/me');
  }

  // ---- Administration & Audit (Jour 5) ----
  journalAudit(filtres?: {
    action?: string;
    resultat?: string;
    q?: string;
    limit?: number;
  }): Observable<AuditEntryVue[]> {
    let params = new HttpParams();
    if (filtres?.action?.trim()) {
      params = params.set('action', filtres.action.trim());
    }
    if (filtres?.resultat?.trim()) {
      params = params.set('resultat', filtres.resultat.trim());
    }
    if (filtres?.q?.trim()) {
      params = params.set('q', filtres.q.trim());
    }
    if (filtres?.limit !== undefined) {
      params = params.set('limit', String(filtres.limit));
    }
    return this.http.get<AuditEntryVue[]>('/api/audit', { params });
  }

  utilisateursAdmin(): Observable<UtilisateurAdminVue[]> {
    return this.http.get<UtilisateurAdminVue[]>('/api/admin/utilisateurs');
  }

  modifierRolesUtilisateur(userId: string, roles: string[]): Observable<UtilisateurAdminVue> {
    return this.http.put<UtilisateurAdminVue>(`/api/admin/utilisateurs/${userId}/roles`, { roles });
  }

  revoquerSessionsUtilisateur(userId: string): Observable<void> {
    return this.http.post<void>(`/api/admin/utilisateurs/${userId}/revoquer-sessions`, {});
  }

  // ---- Sponsors : vitrine publique ----
  sponsors(): Observable<SponsorPublicVue[]> {
    return this.http.get<SponsorPublicVue[]>('/api/sponsors');
  }

  // ---- Sponsors : administration (ADMIN) ----
  sponsorsAdmin(): Observable<SponsorAdminVue[]> {
    return this.http.get<SponsorAdminVue[]>('/api/admin/sponsors');
  }

  creerSponsor(s: SponsorRequete): Observable<SponsorAdminVue> {
    return this.http.post<SponsorAdminVue>('/api/admin/sponsors', s);
  }

  modifierSponsor(id: string, s: SponsorRequete): Observable<SponsorAdminVue> {
    return this.http.put<SponsorAdminVue>(`/api/admin/sponsors/${id}`, s);
  }

  supprimerSponsor(id: string): Observable<void> {
    return this.http.delete<void>(`/api/admin/sponsors/${id}`);
  }

  importerLogoSponsor(id: string, fichier: File): Observable<SponsorAdminVue> {
    const corps = new FormData();
    corps.append('fichier', fichier);
    return this.http.put<SponsorAdminVue>(`/api/admin/sponsors/${id}/logo`, corps);
  }

  retirerLogoSponsor(id: string): Observable<SponsorAdminVue> {
    return this.http.delete<SponsorAdminVue>(`/api/admin/sponsors/${id}/logo`);
  }

  ordonnerSponsors(ids: string[]): Observable<SponsorAdminVue[]> {
    return this.http.put<SponsorAdminVue[]>('/api/admin/sponsors/ordre', { ids });
  }
}

/** Message lisible à partir d'une erreur HTTP (ProblemDetail ou générique). */
function enteteJeton(jeton: string): HttpHeaders {
  return new HttpHeaders({ 'X-Jeton-Commande': jeton });
}

export function messageErreur(err: unknown, defaut = 'Une erreur est survenue'): string {
  if (err instanceof HttpErrorResponse) {
    const pb = err.error as ProblemDetail | null;
    if (pb?.detail) return pb.detail;
    if (err.status === 0) return 'Serveur injoignable, vérifiez votre connexion';
    if (err.status === 429) return 'Trop de requêtes, réessayez dans un instant';
  }
  return defaut;
}
