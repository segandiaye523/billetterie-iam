import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-acces-refuse',
  imports: [RouterLink],
  template: `
    <section class="carte">
      <h1 class="erreur">Accès refusé (403)</h1>
      <p>Votre compte ne dispose pas du rôle nécessaire pour accéder à cette page.</p>
      <a routerLink="/">Retour aux événements</a>
    </section>
  `,
})
export class AccesRefuseComponent {}
