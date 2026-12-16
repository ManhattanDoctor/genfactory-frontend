FROM public.ecr.aws/docker/library/nginx:stable-alpine
# Keep the media layer reusable when the nginx base image changes.
COPY --link public/media/ /usr/share/nginx/html/media/
COPY dist/ /usr/share/nginx/html/
COPY docker/genfactory/default.conf.template /etc/nginx/conf.d/default.conf
COPY docker/genfactory/15-check-api.sh /docker-entrypoint.d/15-check-api.sh
RUN chmod +x /docker-entrypoint.d/15-check-api.sh
EXPOSE 8080
HEALTHCHECK --interval=5s --timeout=3s --start-period=5s --retries=3 CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
