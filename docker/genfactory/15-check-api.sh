#!/bin/sh
set -eu

check_origin() {
    case "$1" in
        *[!A-Za-z0-9.:/-]*) return 1 ;;
    esac
    printf '%s\n' "$1" | grep -Eq '^https?://[A-Za-z0-9][A-Za-z0-9.-]*(:[0-9]{1,5})?$' || return 1
    case "${1#*://}" in
        *:*) port=${1##*:}; [ "$port" -gt 0 ] && [ "$port" -le 65535 ] || return 1 ;;
    esac
}

check_origin "${GENFACTORY_API_URL:-}" || { echo 'Invalid or missing GENFACTORY_API_URL' >&2; exit 1; }

printf '{"apiUrl":"%s"}\n' "$GENFACTORY_API_URL" > /usr/share/nginx/html/config.json

# The same image can use a different public showcase on each installation.
showcase=${SHOWCASE_URL:-}
case "$showcase" in
    *[!A-Za-z0-9.:/_-]*|*/../*|*/./*) echo 'Invalid SHOWCASE_URL' >&2; exit 1 ;;
esac
if [ -z "$showcase" ]; then
    echo 'try_files $uri =404;' > /etc/nginx/showcase.conf
elif printf '%s\n' "$showcase" | grep -Eq '^https://[a-zA-Z0-9.-]+(/[a-zA-Z0-9._-]+)*$'; then
    printf 'rewrite ^/showcase/(.*)$ %s/$1 redirect;\n' "$showcase" > /etc/nginx/showcase.conf
else
    echo 'Invalid SHOWCASE_URL' >&2
    exit 1
fi
