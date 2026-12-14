package sn.billetterie.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationConverter;
import org.springframework.security.web.SecurityFilterChain;

/**
 * API stateless : chaque requête porte un access token Keycloak (Bearer).
 * Les autorisations sont vérifiées ici (par URL) ET par @PreAuthorize (par méthode).
 */
@Configuration
@EnableWebSecurity
@EnableMethodSecurity
public class SecurityConfig {

    @Bean
    SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
        http
            // Pas de cookie de session => pas de CSRF possible ; le token est dans l'en-tête Authorization
            .csrf(csrf -> csrf.disable())
            .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .authorizeHttpRequests(auth -> auth
                // Infra
                .requestMatchers("/actuator/health", "/actuator/health/**").permitAll()
                .requestMatchers("/api/docs", "/api/docs/**", "/api/swagger-ui.html", "/api/swagger-ui/**").permitAll()
                // Visiteur (non connecté) : catalogue + plan des places + flux SSE
                .requestMatchers("/api/public/**").permitAll()
                .requestMatchers(HttpMethod.GET, "/api/evenements", "/api/evenements/**").permitAll()
                .requestMatchers(HttpMethod.GET, "/api/sponsors", "/api/sponsors/**").permitAll()
                // Achat sans compte : pas de JWT, accès à la commande par jeton secret (AchatInviteService)
                .requestMatchers("/api/invite/**").permitAll()
                .requestMatchers(HttpMethod.GET, "/api/demo/whatsapp/**").permitAll()
                // Webhook : pas de JWT, mais signature HMAC vérifiée dans le contrôleur (J3)
                .requestMatchers(HttpMethod.POST, "/api/paiements/webhook").permitAll()
                // Espaces par rôle
                .requestMatchers("/api/organisateur/**").hasRole("ORGANISATEUR")
                .requestMatchers("/api/reservations", "/api/reservations/**").hasRole("CLIENT")
                .requestMatchers("/api/paiements/initier", "/api/simulateur/**", "/api/billets/mes-billets").hasRole("CLIENT")
                .requestMatchers("/api/remboursements/mes").hasRole("CLIENT")
                .requestMatchers("/api/remboursements").hasAnyRole("CLIENT", "ORGANISATEUR")
                .requestMatchers("/api/controleur/**", "/api/billets/valider").hasRole("CONTROLEUR")
                .requestMatchers("/api/admin/**", "/api/audit", "/api/audit/**").hasRole("ADMIN")
                // Tout le reste : utilisateur authentifié
                .anyRequest().authenticated())
            .oauth2ResourceServer(oauth2 -> oauth2
                .jwt(jwt -> jwt.jwtAuthenticationConverter(jwtAuthenticationConverter())));
        return http.build();
    }

    @Bean
    JwtAuthenticationConverter jwtAuthenticationConverter() {
        JwtAuthenticationConverter converter = new JwtAuthenticationConverter();
        converter.setJwtGrantedAuthoritiesConverter(new KeycloakRealmRoleConverter());
        // Principal = "sub" (identifiant Keycloak stable, utilisé pour la propriété des ressources)
        return converter;
    }
}
