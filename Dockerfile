FROM node:20-bookworm-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl python3 ffmpeg  && curl -fsSL https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp  && chmod 755 /usr/local/bin/yt-dlp  && rm -rf /var/lib/apt/lists/*
COPY package.json ./
RUN npm install --omit=dev
COPY . .
ENV NODE_ENV=production
ENV MUSIC_PROXY_PORT=8090
EXPOSE 8090
CMD ["sh", "-c", "yt-dlp -U >/dev/null 2>&1 || true; node index.js"]
