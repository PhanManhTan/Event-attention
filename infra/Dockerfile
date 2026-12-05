FROM node:22-alpine
WORKDIR /app
COPY backend/package*.json ./backend/
RUN cd backend && npm install --omit=dev
COPY backend ./backend
COPY frontend ./frontend
ENV PORT=3000
ENV DATA_DIR=/data
EXPOSE 3000
WORKDIR /app/backend
CMD ["node", "server.js"]
