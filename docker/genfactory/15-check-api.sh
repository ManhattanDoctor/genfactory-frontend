#!/bin/sh
set -eu
if ! printf '%s\n' "$API_URL" | grep -Eq '^https?://[A-Za-z0-9][A-Za-z0-9.-]*(:[0-9]{1,5})?$'; then
  echo 'API_URL must be an HTTP(S) origin without a path, query or credentials.' >&2
  exit 1
fi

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
