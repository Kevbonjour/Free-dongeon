const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const rooms = new Map();
const socketRooms = new Map();

app.get("/health", (req, res) => {
  res.json({ ok: true });
});

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "..", "index.html"));
});

function createCode() {
  return crypto.randomBytes(3).toString("hex").toUpperCase();
}

function leaveRoom(socket) {
  const code = socketRooms.get(socket.id);
  if (!code) return;

  socketRooms.delete(socket.id);
  const room = rooms.get(code);
  if (!room) return;

  if (room.host === socket.id) {
    io.to(code).emit("room:closed");
    for (const id of room.players) {
      socketRooms.delete(id);
    }
    io.in(code).socketsLeave(code);
    rooms.delete(code);
  } else {
    room.players.delete(socket.id);
    socket.leave(code);
    io.to(code).emit("player:left", { id: socket.id });
  }
}

io.on("connection", (socket) => {
  socket.on("room:create", (callback) => {
    let code = createCode();
    while (rooms.has(code)) code = createCode();

    rooms.set(code, {
      host: socket.id,
      players: new Set([socket.id])
    });

    socketRooms.set(socket.id, code);
    socket.join(code);

    if (callback) callback({ ok: true, code, id: socket.id });
  });

  socket.on("room:join", ({ code } = {}, callback) => {
    code = String(code || "").toUpperCase();
    const room = rooms.get(code);

    if (!room) {
      if (callback) callback({ ok: false, error: "Salon introuvable" });
      return;
    }

    if (room.players.size >= 8) {
      if (callback) callback({ ok: false, error: "Salon complet" });
      return;
    }

    room.players.add(socket.id);
    socketRooms.set(socket.id, code);
    socket.join(code);

    socket.to(code).emit("player:joined", { id: socket.id });

    if (callback) callback({
      ok: true,
      code,
      id: socket.id,
      players: [...room.players].filter(id => id !== socket.id)
    });
  });

  socket.on("player:state", (state) => {
    const code = socketRooms.get(socket.id);
    if (code) socket.to(code).emit("player:state", {
      id: socket.id,
      state
    });
  });

  socket.on("room:leave", () => leaveRoom(socket));
  socket.on("disconnect", () => leaveRoom(socket));
});

const PORT = process.env.PORT || 3000;

server.listen(PORT, "0.0.0.0", () => {
  console.log("Free Dungeon multijoueur lancé sur le port " + PORT);
});
