#!/usr/bin/env bash
set -euo pipefail
trap 'echo "Container smoke failed at line $LINENO" >&2' ERR
image=${1:-genfactory-check}
frontend="genfactory-smoke-$$"
fixture_dir=$(mktemp -d)
cleanup() {
    docker rm -f "$frontend" >/dev/null 2>&1 || true
    rm -rf "$fixture_dir"
}
trap cleanup EXIT
docker run -d --name "$frontend" -p 127.0.0.1::8080 -e SHOWCASE_URL=https://cdn.example.org/public/showcase -e GENFACTORY_API_URL=https://backend.example.org "$image" >/dev/null
port=$(docker inspect --format '{{(index (index .NetworkSettings.Ports "8080/tcp") 0).HostPort}}' "$frontend")
base="http://127.0.0.1:$port"
ready=false
for ((attempt=0; attempt<30; attempt++)); do
    if [[ $(docker inspect --format '{{.State.Health.Status}}' "$frontend") == healthy ]]; then
        ready=true
        break
    fi
    sleep 1
done
if [[ "$ready" != true ]]; then
    echo 'Smoke frontend did not become healthy' >&2
    docker logs "$frontend" >&2
    exit 1
fi
[[ $(curl -sS -o /dev/null -w '%{redirect_url}' "$base/showcase/modes/example.webp") == 'https://cdn.example.org/public/showcase/modes/example.webp' ]]
curl --fail --silent --show-error "$base/healthz" | grep -q '^ok$'
curl -fsSI "$base/genfactory-sw.js" | grep -qi 'cache-control: no-store'
curl -fsS "$base/genfactory-sw.js" | grep -q 'GENFACTORY_VERSION'
curl -fsS "$base/image?conversation=49" > "$fixture_dir/index.html"
grep -qi '<!doctype html>' "$fixture_dir/index.html"
curl -fsSI "$base/auth/callback?code=smoke-secret-marker" | grep -qi 'cache-control: no-cache'
[[ $(curl -fsS "$base/config.json") == '{"apiUrl":"https://backend.example.org"}' ]]
curl -fsSI "$base/config.json" | grep -qi 'cache-control: no-store'
for path in assets/missing.js genfactory/api/config api/config socket.io/; do
    [[ $(curl -s -o /dev/null -w '%{http_code}' "$base/$path") == 404 ]]
done
asset=$(sed -n 's/.*src="\(\/assets\/[^\"]*\.js\)".*/\1/p' "$fixture_dir/index.html" | head -1)
[[ -n "$asset" ]]
curl -fsSI "$base$asset" | grep -qi 'cache-control: public, max-age=31536000, immutable'
if docker logs "$frontend" 2>&1 | grep -q smoke-secret-marker; then
    echo 'Query string appeared in runtime logs' >&2
    exit 1
fi
if docker run --rm -e GENFACTORY_API_URL=https://example.com/invalid-path "$image" nginx -t >/dev/null 2>&1; then
    echo 'Invalid GENFACTORY_API_URL was accepted' >&2
    exit 1
fi
if docker run --rm -e GENFACTORY_API_URL=http://127.0.0.1:3025 -e 'SHOWCASE_URL=https://bad.example/x;return' "$image" nginx -t >/dev/null 2>&1; then
    echo 'Invalid SHOWCASE_URL was accepted' >&2
    exit 1
fi
echo 'Container smoke passed: SPA, callback, runtime config, static routes, cache, query redaction, runtime validation.'
