# Вікторина — self-hosted

## Запуск
    npm install && npm start        # http://localhost:3000
    # або Docker:
    docker build -t quiz . && docker run -p 3000:3000 -v quizdata:/data quiz

Змінні: PORT, DATA_DIR (медіа, за замовч. ./data), MAX_UPLOAD_MB (50).

## Хостинг
Потрібен будь-який хост із Node 18+ та підтримкою WebSocket (VPS, Render, Railway, Fly.io).
За nginx/Caddy додайте проксі WebSocket (Upgrade). Для HTTPS клієнт сам переходить на wss://.
Кімнати зберігаються в пам’яті (перезапуск сервера їх скидає); медіа — у DATA_DIR.
