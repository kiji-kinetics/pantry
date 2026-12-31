#!/bin/sh
# Run once as the gateway user with the gateway computer's fixed shop address.
# A new key invalidates the earlier certificate. Reconnect the panels to Pantry
# after changing the address or replacing the certificate.
set -eu
umask 077
host=${1:-}
if [ "$#" -ne 1 ] || ! printf '%s\n' "$host" | awk -F. '
  NR != 1 || NF != 4 {exit 1}
  {
    for (i = 1; i <= 4; i++)
      if ($i !~ /^(0|[1-9][0-9]?[0-9]?)$/ || $i > 255) exit 1
    if ($1 == 10 || ($1 == 172 && $2 >= 16 && $2 <= 31) ||
        ($1 == 192 && $2 == 168) || $0 == "127.0.0.1") next
    exit 1
  }'; then
  echo "Usage: setup-panels.sh <fixed private IPv4 address of this gateway>" >&2
  exit 1
fi
folder=${PANTRY_GATEWAY_HOME:-$HOME/.pantry-gateway}
mkdir -p "$folder"
work=$(mktemp -d "$folder/.panel-setup.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
trap 'exit 1' INT TERM HUP

# Keep the leaf key only. This CA cannot issue another certificate after setup.
cat > "$work/openssl.cnf" <<EOF_CERT
[req]
distinguished_name=dn
[dn]
[ca_cert]
basicConstraints=critical,CA:TRUE,pathlen:0
keyUsage=critical,keyCertSign,cRLSign
subjectKeyIdentifier=hash
[server_cert]
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature
extendedKeyUsage=serverAuth
subjectAltName=IP:$host
authorityKeyIdentifier=keyid
EOF_CERT
openssl ecparam -name prime256v1 -genkey -noout -out "$work/ca-key.pem"
openssl req -new -x509 -sha256 -days 3650 -key "$work/ca-key.pem" \
  -config "$work/openssl.cnf" -extensions ca_cert -subj "/CN=Kiji panel LAN" \
  -out "$work/panel-ca.pem"
openssl ecparam -name prime256v1 -genkey -noout -out "$work/panel-key.pem"
openssl req -new -key "$work/panel-key.pem" -subj "/CN=$host" -out "$work/server.csr"
openssl x509 -req -sha256 -days 1095 -in "$work/server.csr" \
  -CA "$work/panel-ca.pem" -CAkey "$work/ca-key.pem" -CAcreateserial \
  -extfile "$work/openssl.cnf" -extensions server_cert -out "$work/panel-cert.pem"
openssl verify -CAfile "$work/panel-ca.pem" "$work/panel-cert.pem"
printf '{"host":"%s"}\n' "$host" > "$work/panels.json"
for file in panel-ca.pem panel-key.pem panel-cert.pem panels.json; do
  mv "$work/$file" "$folder/$file"
done
echo "Restart the gateway to serve https://$host:8443/v1/panel."
