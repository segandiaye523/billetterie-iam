#!/bin/sh
# Génère un certificat TLS auto-signé au premier démarrage s'il est absent.
# Exécuté automatiquement par l'entrypoint officiel nginx (/docker-entrypoint.d/).
set -e
CERT_DIR=/etc/nginx/certs
if [ ! -f "$CERT_DIR/cert.pem" ] || [ ! -f "$CERT_DIR/key.pem" ]; then
  echo "[certs] Génération d'un certificat TLS ECDSA P-256 auto-signé pour localhost..."
  mkdir -p "$CERT_DIR"
  openssl req -x509 -nodes -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -days 825 \
    -keyout "$CERT_DIR/key.pem" -out "$CERT_DIR/cert.pem" \
    -subj "/C=SN/L=Dakar/O=Billetterie IAM/CN=localhost" \
    -addext "subjectAltName=DNS:localhost,IP:127.0.0.1"
  chmod 600 "$CERT_DIR/key.pem"
else
  echo "[certs] Certificat existant réutilisé."
fi
