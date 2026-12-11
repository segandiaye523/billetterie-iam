package sn.billetterie.config;

import io.swagger.v3.oas.models.Components;
import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.info.Info;
import io.swagger.v3.oas.models.security.SecurityRequirement;
import io.swagger.v3.oas.models.security.SecurityScheme;
import io.swagger.v3.oas.models.servers.Server;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
public class OpenApiConfig {

    @Bean
    OpenAPI billetterieOpenApi() {
        return new OpenAPI()
                .info(new Info()
                        .title("API Billetterie Sécurisée avec IAM Keycloak")
                        .version("1.0.0")
                        .description("Resource Server OAuth2/OIDC (Keycloak, RBAC, MFA TOTP obligatoire F18, révocation SSO F19), "
                                + "réservation anti-survente 3 couches, paiement Mobile Money signé HMAC-SHA256 idempotent, "
                                + "billets QR signés RS256 sans PII et journal d'audit chiffré AES-256-GCM (F20)."))
                .addServersItem(new Server().url("/"))
                .components(new Components().addSecuritySchemes("bearer",
                        new SecurityScheme().type(SecurityScheme.Type.HTTP).scheme("bearer").bearerFormat("JWT")))
                .addSecurityItem(new SecurityRequirement().addList("bearer"));
    }
}
