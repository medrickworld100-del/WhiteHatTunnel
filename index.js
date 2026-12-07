const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore
} = require("@whiskeysockets/baileys");
const pino = require("pino");
const express = require("express");
const fs = require("fs");
const config = require("./config");

const app = express();
const PORT = process.env.PORT || 3000;

app.get("/", (req, res) => {
  res.send(`${config.botName} est actif et fonctionne parfaitement.`);
});

app.listen(PORT, () => {
  console.log(`[Serveur Web] Ecoute sur le port ${PORT}`);
});

const logger = pino({ level: "silent" });
const linkRegex = /(https?:\/\/[^\s]+)|(www\.[^\s]+)|(chat\.whatsapp\.com\/[^\s]+)|(t\.me\/[^\s]+)/i;

async function startBot() {
  const { state, saveCreds } = await useMultiFileAuthState("./auth_info");
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version,
    logger,
    printQRInTerminal: !config.phoneNumberForPairing,
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, logger)
    },
    browser: ["Ubuntu", "Chrome", "20.0.04"],
    syncFullHistory: false
  });

  if (config.phoneNumberForPairing && !sock.authState.creds.registered) {
    const cleanNumber = config.phoneNumberForPairing.replace(/[^0-9]/g, "");
    setTimeout(async () => {
      try {
        const code = await sock.requestPairingCode(cleanNumber);
        console.log("========================================");
        console.log("VOTRE CODE DE CONNEXION WHATSAPP :", code);
        console.log("========================================");
      } catch (err) {
        console.error("Erreur generation code de jumelage :", err.message);
      }
    }, 4000);
  }

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", (update) => {
    const { connection, lastDisconnect } = update;
    if (connection === "close") {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
      console.log("[Connexion] Fermee. Reconnexion :", shouldReconnect);
      if (shouldReconnect) {
        setTimeout(startBot, 3000);
      }
    } else if (connection === "open") {
      console.log(`[Connexion] ${config.botName} connecte avec succes !`);
    }
  });

  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify") return;
    for (const msg of messages) {
      try {
        if (!msg.message || msg.key.fromMe) continue;

        const remoteJid = msg.key.remoteJid;
        const isGroup = remoteJid.endsWith("@g.us");
        const sender = isGroup ? (msg.key.participant || msg.participant) : remoteJid;

        const text =
          msg.message.conversation ||
          msg.message.extendedTextMessage?.text ||
          msg.message.imageMessage?.caption ||
          msg.message.videoMessage?.caption ||
          "";

        if (isGroup) {
          // 1. Reaction automatique
          if (config.autoReact && text.trim().length > 0) {
            await sock.sendMessage(remoteJid, {
              react: { text: config.reactionEmoji, key: msg.key }
            }).catch(() => {});
          }

          // 2. Anti-lien + Expulsion
          if (config.autoDeleteLinks && linkRegex.test(text)) {
            const metadata = await sock.groupMetadata(remoteJid);
            const admins = metadata.participants
              .filter((p) => p.admin === "admin" || p.admin === "superadmin")
              .map((p) => p.id);

            const isSenderAdmin = admins.includes(sender);
            const botId = sock.user.id.split(":")[0] + "@s.whatsapp.net";
            const isBotAdmin = admins.includes(botId);

            if (config.allowAdminsLinks && isSenderAdmin) continue;

            if (isBotAdmin) {
              await sock.sendMessage(remoteJid, { delete: msg.key });
              if (config.autoBanOnLink && !isSenderAdmin) {
                await sock.groupParticipantsUpdate(remoteJid, [sender], "remove");
              }
            }
          }
        } else {
          // Reponse en message prive
          if (text.toLowerCase() === "ping" || text.toLowerCase() === ".menu") {
            await sock.sendMessage(remoteJid, {
              text: `*${config.botName}* est en ligne.\nModeration de groupe active (Anti-lien, Auto-ban, Reactions).`
            });
          }
        }
      } catch (e) {
        console.error("Erreur traitement message :", e.message);
      }
    }
  });
}

startBot();
