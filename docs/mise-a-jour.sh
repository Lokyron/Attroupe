#!/bin/bash
# Voie de secours, sans passer par GitHub (la voie normale est dans README.md, « Mettre à jour le serveur »).
# Met la version de ce dossier en production sur le serveur, à lancer depuis le Mac relié au réseau de la maison.
# L'image est construite avant : docker buildx build --platform linux/amd64 -t attroupe-mobile:prod --load . && docker save attroupe-mobile:prod | gzip -1 > <archive>
# Usage : ATTROUPE_HOTE=utilisateur@adresse ATTROUPE_CLE=~/.ssh/ma_cle docs/mise-a-jour.sh <archive.tgz>
# Sauvegarde les données (serveur arrêté), installe, attend que l'application réponde ; sinon remet l'ancienne image et les anciennes données.
set -euo pipefail
ARCHIVE=$1; HOTE=${ATTROUPE_HOTE:?"Indique le serveur : ATTROUPE_HOTE=utilisateur@adresse"}; DOSSIER=$(cd "$(dirname "$0")/.." && pwd)
SSH=(ssh -i "${ATTROUPE_CLE:-$HOME/.ssh/id_ed25519}" -o BatchMode=yes -o ConnectTimeout=8)
"${SSH[@]}" $HOTE 'test -f /opt/attroupe/.env && docker inspect attroupe-mobile >/dev/null' || { echo "Serveur injoignable ou installation introuvable : rien n'a été modifié."; exit 1; }
echo "Envoi de l'image…"
"${SSH[@]}" $HOTE 'docker tag attroupe-mobile:local attroupe-mobile:avant && gunzip | docker load' < "$ARCHIVE"
echo "Envoi des sources…"
tar -C "$DOSSIER" --no-xattrs --exclude node_modules --exclude client/dist --exclude data --exclude '.env*' --exclude .git --exclude .claude --exclude .DS_Store --exclude docker-compose.override.yml -czf - . | "${SSH[@]}" $HOTE 'tar -xzf - --no-same-owner -C /opt/attroupe'
"${SSH[@]}" $HOTE 'bash -s' <<'DISTANT'
set -euo pipefail
cd /opt/attroupe
export ATTROUPE_IMAGE=attroupe-mobile:local # l'image envoyée d'ici, même si .env suit celle de GitHub
DATA=$(docker inspect attroupe-mobile --format '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Source}}{{end}}{{end}}')
test -d "$DATA"
S=/opt/sauvegardes/$(date +%Y%m%d-%H%M%S); mkdir -p "$S"; chmod 700 /opt/sauvegardes "$S"
retour() { trap - ERR; echo "ÉCHEC : retour à la version précédente."; docker logs --tail 20 attroupe-mobile || true; docker compose stop attroupe || true
  if [ -f "$S/data.tar" ]; then find "$DATA" -mindepth 1 -delete; tar -xpf "$S/data.tar" -C "$DATA"; fi
  docker tag attroupe-mobile:avant attroupe-mobile:local; docker compose up -d --no-build attroupe; exit 1; }
trap retour ERR
docker compose stop attroupe
tar -cpf "$S/data.part" -C "$DATA" .; mv "$S/data.part" "$S/data.tar"
echo "Sauvegarde : $S/data.tar ($(du -h "$S/data.tar" | cut -f1))"
docker tag attroupe-mobile:prod attroupe-mobile:local
docker compose up -d --no-build attroupe
for i in $(seq 60); do docker exec attroupe-mobile wget -qO- http://127.0.0.1:3000/api/sante 2>/dev/null && { echo " en ligne"; exit 0; }; sleep 1; done
retour
DISTANT
