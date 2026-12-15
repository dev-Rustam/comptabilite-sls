FROM node:22-alpine
WORKDIR /app
RUN apk add --no-cache tesseract-ocr tesseract-ocr-data-fra tesseract-ocr-data-eng poppler-utils imagemagick imagemagick-jpeg imagemagick-heic imagemagick-webp
COPY server.js ./
COPY public ./public
RUN mkdir -p /data && chown -R node:node /data
ENV HOST=0.0.0.0 \
    PORT=3000 \
    COMPTA_DATA=/data \
    NODE_ENV=production
EXPOSE 3000
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/health || exit 1
CMD ["node", "server.js"]
