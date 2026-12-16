#!/usr/bin/env bash
# Installed on the genfactory.ru host. Staging is performed by each API's Actions.
set -Eeuo pipefail
umask 077
[[ $# == 2 && $1 =~ ^[0-9a-f]{40}$ && $2 =~ ^[0-9a-f]{40}$ ]]
gnosis_revision=$1
templates_revision=$2
cd "$HOME/genfactory-demo"
exec 9>"$HOME/.genfactory-production.lock"
flock -w 30 9
stage="releases/$gnosis_revision"
templates="$HOME/genfactory-production"
for attempt in {1..100}; do
    if [[ -s "$templates/releases/$templates_revision.image" && -s "$stage/image" ]]; then break; fi
    if (( attempt % 4 == 1 )); then echo 'Waiting for the reviewed API images from GitHub Actions'; fi
    sleep 15
done
[[ -s "$templates/releases/$templates_revision.image" && -s "$stage/image" ]] || { echo 'Missing staged API revision' >&2; exit 1; }
export API_IMAGE
API_IMAGE=$(cat "$stage/image")
[[ "$API_IMAGE" =~ ^ghcr.io/manhattandoctor/gnosis-backend/gnosis-api@sha256:[0-9a-f]{64}$ ]]
revision() { docker inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$1"; }
test "$(revision "$API_IMAGE")" = "$gnosis_revision"
test "$(revision "$(cat "$templates/releases/$templates_revision.image")")" = "$templates_revision"
db=genfactory-demo-db-1
api=genfactory-demo-api-1
sql() { docker exec -i "$db" sh -ec 'exec psql -XqAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'; }
dump() { docker exec "$db" sh -ec 'exec pg_dump -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DB"'; }
idle() { test "$(sql <<<"select (select count(*) from conversation where status='LOADING')+(select count(*) from ai_async_job where status='PROCESSING')")" = 0; }
update_gnosis() {
    local backup clone old_image db_image legacy
    mkdir -p backups
    backup=$(mktemp -d "$PWD/backups/release-XXXXXXXX")
    old_image=$(docker inspect -f '{{.Image}}' "$api")
    db_image=$(docker inspect -f '{{.Image}}' "$db")
    printf '%s\n' "$old_image" > "$backup/previous-image"
    cp -p api.env compose.yaml db.env 01-vector.sql "$backup/"
    # A release for a different file bucket or OAuth client must not overwrite live settings.
    for key in S3_FILE_BUCKET_NAME KEYCLOAK_CLIENT_SECRET; do
        cmp -s <(grep "^$key=" api.env) <(grep "^$key=" "$stage/api.env") || { echo "Production setting differs: $key" >&2; return 1; }
    done
    dump > "$backup/rehearsal.dump"
    clone="genfactory-rehearse-${backup##*/}"
    docker run -d --name "$clone" --network none -e POSTGRES_HOST_AUTH_METHOD=trust "$db_image" >/dev/null
    (
        trap 'docker rm -fv "$clone" >/dev/null' EXIT
        for i in {1..60}; do docker exec "$clone" pg_isready -qh 127.0.0.1 -U postgres && break; sleep 1; done
        docker exec "$clone" createdb -h 127.0.0.1 -U postgres rehearsal
        docker exec -i "$clone" pg_restore -h 127.0.0.1 -U postgres --exit-on-error --single-transaction --no-owner --no-acl -d rehearsal < "$backup/rehearsal.dump"
        opts=(--rm --network "container:$clone" --workdir /tmp -e POSTGRES_DB_HOST=127.0.0.1 -e POSTGRES_DB_PORT=5432 -e POSTGRES_USER=postgres -e POSTGRES_DB=rehearsal)
        if [[ $(docker exec "$clone" psql -U postgres -d rehearsal -XAtc "select name from migrations order by id desc limit 1") == AddAiModelProviderDescription16271212600060 ]]; then
            docker run "${opts[@]}" "$API_IMAGE" node /application/build/src/upgradeLegacyDatabase.js
        fi
        docker run "${opts[@]}" "$API_IMAGE" node /application/build/src/initializeDemoDatabase.js
    )
    idle || { echo 'Generation active, retry after completion.' >&2; return 1; }
    docker stop --time 60 "$api" >/dev/null
    # Until schema initialization succeeds the old container can be safely restarted.
    trap 'cp -p "$backup/api.env" "$backup/compose.yaml" "$backup/01-vector.sql" .; docker start genfactory-demo-api-1 >/dev/null || true' ERR
    idle
    dump > "$backup/gnosis.dump"
    sha256sum "$backup/gnosis.dump" > "$backup/SHA256SUMS"
    legacy=$(sql <<< 'select name from migrations order by id desc limit 1')
    if [[ "$legacy" == AddAiModelProviderDescription16271212600060 ]]; then
        docker compose -f "$stage/compose.yaml" --project-directory "$PWD" run -T --rm --no-deps init node src/upgradeLegacyDatabase.js
    fi
    install -m 600 "$stage/api.env" api.env
    install -m 600 "$stage/compose.yaml" compose.yaml
    install -m 644 "$stage/01-vector.sql" 01-vector.sql
    docker compose config -q
    docker compose run -T --rm --no-deps init
    trap - ERR
    docker compose up -d --no-deps --pull never api
    curl -fsS --retry 30 --retry-delay 2 --retry-all-errors --max-time 4 http://127.0.0.1:30005/api/config >/dev/null
    test "$(revision "$api")" = "$gnosis_revision"
}
if [[ "$(revision "$api")" != "$gnosis_revision" ]]; then
    update_gnosis
elif ! docker inspect -f '{{range .HostConfig.ExtraHosts}}{{println .}}{{end}}' "$api" | grep -Fxq 'genfactory.ru:host-gateway'; then
    idle || { echo 'Generation active, retry after completion.' >&2; exit 1; }
    docker compose up -d --no-deps --pull never api
fi
if [[ "$(revision genfactory-production-api-1)" != "$templates_revision" ]]; then
    bash "$templates/deploy-db.sh" production promote "$templates_revision"
fi
test "$(revision genfactory-production-api-1)" = "$templates_revision"
# The public IP has no NAT loopback on this host. Validate the actual TLS virtual host.
curl -fsS --retry 30 --retry-delay 2 --retry-all-errors --max-time 4 http://127.0.0.1:30005/api/config >/dev/null
docker exec genfactory-production-api-1 node -e "fetch('https://api.genfactory.ru/api/config',{signal:AbortSignal.timeout(10000)}).then(async r=>{if(!r.ok || (await r.json()).keycloak.realm!=='gnosis')process.exit(1)}).catch(()=>process.exit(1))"
curl -fsS --noproxy '*' --resolve api.genfactory.ru:443:127.0.0.1 https://api.genfactory.ru/api/config | jq -e '.keycloak.realm=="gnosis"' >/dev/null
docker exec genfactory-production-api-1 node -e "
  const api = 'http://127.0.0.1:' + process.env.WEB_PORT;
  Promise.all(['/config', '/template', '/session'].map(path => fetch(api + path, {signal:AbortSignal.timeout(10000)})))
    .then(async ([config, templates, session]) => {
      if (!config.ok || (await config.json()).gnosisApiUrl !== 'https://api.genfactory.ru/api' ||
          !templates.ok || !(await templates.json()).items.length || session.status !== 401) process.exit(1);
    }).catch(() => process.exit(1))"
printf 'Production API revisions verified: Gnosis %s, Genfactory %s\n' "$gnosis_revision" "$templates_revision"
