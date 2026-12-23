# Sketchdrop

Sketchdrop is a real-time multiplayer drawing and guessing game. One player draws a word, and the others race to guess it in chat.

## Stack

- React + Vite client
- Express + Socket.io server
- Single-service deployment: the server serves the built client from `dist/`

## Scripts

- `npm run dev` — start the server and Vite dev server together
- `npm run dev -- --host` — same, reachable from other devices on your LAN
- `npm run build` — build the client into `dist/`
- `npm start` — serve the built client and Socket.io on `PORT` (default `3001`)
- `npm run lint` — run Oxlint
