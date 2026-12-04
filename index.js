const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion
} = require('@whiskeysockets/baileys');
const pino = require('pino');
const readline = require('readline');

const BOT_NAME = 'SHIELD AFRICA';
const BOT_NUMBER = '243984423708';
const LINK_REGEX = /(https?:\/\/[^\s]+|www\.[^\s]+|chat\.whatsapp\.com\/[^\s]+|t\.me\/[^\s]+|[a-z0-9-]+\.(com|net|org|io|me|gg|xyz|co|info|biz|tv|cc|link|click|shop|top|site|online|store|app|dev|github\.io)([^\s]*))/i;

const rl = 
  input: process.stdin,
  output: process.stdout
});

const question = (query) => new Promise((resolve) => rl.question(query, resolve));

function extractText(msg) {
  const m = msg.message;
  if (!m) return '';
  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.documentMessage?.caption ||
    ''
  ).trim();
}

async function isBotAdmin(sock, groupJid) {
  try {
    const metadata = await sock.groupMetadata(groupJid);
    const botJid = sock.user?.id ? `${sock.user.id.split(':')[0]}@s.whatsapp.net` : `${BOT_NUMBER}@s.whatsapp.net`;
    const participant = metadata.participants.find((p) => p.id === botJid);
    return Boolean(participant && (participant.admin === 'admin' || participant.admin === 'superadmin'));
  } catch (err) {
    console.error(`[${BOT_NAME}] Erreur vérification admin :`, err.message);
    return false;
  }
}

async function startBot() {
  const { state, saveCreds } = await useMultiFileAuthState('./auth_info');
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version,
    logger: pino({ level: 'silent' }),
    auth: state,
    printQRInTerminal: false,
    browser: ['Ubuntu', 'Chrome', '20.0.04']
  });

  sock.ev.on('creds.update', saveCreds);

  if (!sock.authState.creds.registered) {
    const phoneInput = await question(`Entrez le numéro du bot (${BOT_NUMBER}) : `);
    const cleanPhone = (phoneInput || BOT_NUMBER).replace(/[^0-9]/g, '');
    await new Promise((r) => setTimeout(r, 2000));
    const code = await sock.requestPairingCode(cleanPhone);
    console.log(`[${BOT_NAME}] Code d'appairage à 8 chiffres : ${code?.match(/.{1,4}/g)?.join('-') || code}`);
  }

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect } = update;
    if (connection === 'open') {
      console.log(`[${BOT_NAME}] Bot connecté avec succès sur WhatsApp (${BOT_NUMBER}) !`);
    } else if (connection === 'close') {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
      console.log(`[${BOT_NAME}] Connexion fermée (code ${statusCode}). Reconnexion : ${shouldReconnect}`);
      if (shouldReconnect) {
        setTimeout(() => startBot(), 3000);
      } else {
        console.log(`[${BOT_NAME}] Session déconnectée sur WhatsApp. Supprimez auth_info et relancez pour ré-appairer.`);
      }
    }
  });

  sock.ev.on('group-participants.update', async (event) => {
    const { id: groupJid, participants, action } = event;
    if (!groupJid.endsWith('@g.us')) return;
    if (action === 'add') {
      const adminOk = await isBotAdmin(sock, groupJid);
      if (!adminOk) return;
      for (const userJid of participants) {
        const num = userJid.split('@')[0];
        await sock.sendMessage(groupJid, {
          text: `Bienvenue @${num} dans le groupe ! Respectez les règles et évitez tout lien non autorisé.`,
          mentions: [userJid]
        });
      }
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const msg of messages) {
      if (!msg.message || msg.key.fromMe) continue;
      const remoteJid = msg.key.remoteJid;
      if (!remoteJid || !remoteJid.endsWith('@g.us')) continue;

      const text = extractText(msg);
      const senderJid = msg.key.participant || msg.participant;
      if (!senderJid) continue;

      if (text.toLowerCase() === '!ping') {
        await sock.sendMessage(remoteJid, { text: `🏓 ${BOT_NAME} est actif et connecté.` }, { quoted: msg });
        continue;
      }

      if (LINK_REGEX.test(text)) {
        const adminOk = await isBotAdmin(sock, remoteJid);
        if (!adminOk) {
          console.log(`[${BOT_NAME}] Lien détecté dans ${remoteJid}, mais le bot n'est pas admin.`);
          continue;
        }
        try {
          await sock.sendMessage(remoteJid, { delete: msg.key });
          await sock.groupParticipantsUpdate(remoteJid, [senderJid], 'remove');
          const senderNum = senderJid.split('@')[0];
          await sock.sendMessage(remoteJid, {
            text: `🛡️ *${BOT_NAME}* : Lien supprimé et membre retiré (@${senderNum}) : les liens ne sont pas autorisés ici.`,
            mentions: [senderJid]
          });
        } catch (err) {
          console.error(`[${BOT_NAME}] Erreur modération :`, err.message);
        }
      }
    }
  });
}

startBot().catch((err) => {
  console.error(`[${BOT_NAME}] Erreur critique :`, err);
});
const http = require('http');
const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('Bot is running');
});
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});

