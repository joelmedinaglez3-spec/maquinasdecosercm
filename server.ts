import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const DATA_DIR = path.resolve(__dirname, '.data');
const CLAIM_FILE = path.join(DATA_DIR, 'admin-claim.json');

interface StoredAdminClaim {
  username: string;
  salt: string;
  hash: string;
  claimedAt: string;
}

let cachedClaim: StoredAdminClaim | null = null;

function loadClaim(): StoredAdminClaim | null {
  if (cachedClaim) return cachedClaim;
  try {
    if (fs.existsSync(CLAIM_FILE)) {
      const raw = fs.readFileSync(CLAIM_FILE, 'utf8');
      const parsed = JSON.parse(raw) as StoredAdminClaim;
      if (parsed && typeof parsed.username === 'string' && typeof parsed.salt === 'string' && typeof parsed.hash === 'string') {
        cachedClaim = parsed;
        return parsed;
      }
    }
  } catch {
    // Ignore corrupt file
  }
  return null;
}

function saveClaimExclusive(claim: StoredAdminClaim): boolean {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(CLAIM_FILE, JSON.stringify(claim, null, 2), { mode: 0o600, flag: 'wx' });
    cachedClaim = claim;
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'EEXIST') {
      return false;
    }
    if (cachedClaim) return false;
    cachedClaim = claim;
    return true;
  }
}

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 5;
const loginAttempts = new Map<string, { count: number; resetAt: number }>();

function getClientIp(req: express.Request): string {
  return (req.ip || req.socket?.remoteAddress || 'unknown').toString();
}

function isRateLimited(ip: string): boolean {
  const entry = loginAttempts.get(ip);
  if (!entry) return false;
  if (Date.now() > entry.resetAt) {
    loginAttempts.delete(ip);
    return false;
  }
  return entry.count >= MAX_FAILED_ATTEMPTS;
}

function recordFailedAttempt(ip: string): void {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || now > entry.resetAt) {
    loginAttempts.set(ip, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

function clearFailedAttempts(ip: string): void {
  loginAttempts.delete(ip);
}

function hasEnvAdmin(): boolean {
  return Boolean(process.env.ADMIN_USERNAME?.trim() && process.env.ADMIN_PASSWORD?.trim());
}

function hashPasswordScrypt(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function safeEqualStrings(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

interface AdminTokenPayload {
  username: string;
  role: 'admin';
  iat: number;
  exp: number;
}

function signAdminToken(username: string): string {
  const now = Date.now();
  const payload: AdminTokenPayload = {
    username,
    role: 'admin',
    iat: now,
    exp: now + 1000 * 60 * 60 * 12, // 12 hours
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyAdminToken(token: string): AdminTokenPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [encoded, sig] = parts;
    const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
    if (!safeEqualStrings(sig, expectedSig)) return null;
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as AdminTokenPayload;
    if (!payload || payload.role !== 'admin' || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

function requireAdminAuth(req: express.Request, res: express.Response, next: express.NextFunction): void {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const payload = token ? verifyAdminToken(token) : null;
  if (!payload) {
    res.status(401).json({ error: 'Sesión administrativa no válida o expirada.' });
    return;
  }
  (req as express.Request & { adminUser?: AdminTokenPayload }).adminUser = payload;
  next();
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'talleres-medina-cm' });
  });

  // Admin credential status (never exposes secrets or hashes)
  app.get('/api/admin/auth/status', (_req, res) => {
    const envConfigured = hasEnvAdmin();
    const claimed = Boolean(loadClaim());
    res.json({
      configured: envConfigured || claimed,
      mode: envConfigured ? 'env' : claimed ? 'claimed' : 'unclaimed',
    });
  });

  // One-time atomic bootstrap route when ADMIN_USERNAME/ADMIN_PASSWORD are not set
  app.post('/api/admin/auth/claim', (req, res) => {
    const ip = getClientIp(req);
    if (isRateLimited(ip)) {
      res.status(429).json({
        error: 'Demasiados intentos. Espera 15 minutos antes de intentar nuevamente.',
      });
      return;
    }
    if (hasEnvAdmin()) {
      res.status(403).json({ error: 'Las credenciales administrativas ya están definidas de forma permanente en el servidor.' });
      return;
    }
    if (loadClaim()) {
      res.status(409).json({ error: 'El acceso administrativo ya fue configurado previamente.' });
      return;
    }
    const { username, password } = req.body ?? {};
    if (typeof username !== 'string' || typeof password !== 'string') {
      recordFailedAttempt(ip);
      res.status(400).json({ error: 'Usuario y contraseña requeridos.' });
      return;
    }
    const cleanUser = username.trim();
    if (cleanUser.length < 3 || cleanUser.length > 64 || password.length < 6 || password.length > 128) {
      recordFailedAttempt(ip);
      res.status(400).json({ error: 'Usuario (mín. 3 caracteres) y contraseña (mín. 6 caracteres) inválidos.' });
      return;
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = hashPasswordScrypt(password, salt);
    const saved = saveClaimExclusive({
      username: cleanUser,
      salt,
      hash,
      claimedAt: new Date().toISOString(),
    });
    if (!saved) {
      res.status(409).json({ error: 'El acceso administrativo ya fue configurado previamente.' });
      return;
    }
    clearFailedAttempts(ip);
    const token = signAdminToken(cleanUser);
    res.json({ ok: true, token, username: cleanUser });
  });

  // Admin login verified strictly on server with IP rate limiting
  app.post('/api/admin/auth/login', (req, res) => {
    const ip = getClientIp(req);
    if (isRateLimited(ip)) {
      res.status(429).json({
        error: 'Demasiados intentos fallidos. Por seguridad, espera 15 minutos antes de intentar de nuevo.',
      });
      return;
    }
    const { username, password } = req.body ?? {};
    if (typeof username !== 'string' || typeof password !== 'string') {
      recordFailedAttempt(ip);
      res.status(400).json({ error: 'Ingresa usuario y contraseña.' });
      return;
    }
    const cleanUser = username.trim();

    if (hasEnvAdmin()) {
      const envUser = process.env.ADMIN_USERNAME!.trim();
      const envPass = process.env.ADMIN_PASSWORD!;
      if (safeEqualStrings(cleanUser, envUser) && safeEqualStrings(password, envPass)) {
        clearFailedAttempts(ip);
        const token = signAdminToken(cleanUser);
        res.json({ ok: true, token, username: cleanUser });
        return;
      }
      recordFailedAttempt(ip);
      res.status(401).json({ error: 'Usuario o contraseña incorrectos.' });
      return;
    }

    const claim = loadClaim();
    if (!claim) {
      res.status(412).json({ error: 'Aún no se ha configurado la contraseña administrativa inicial.' });
      return;
    }
    const candidateHash = hashPasswordScrypt(password, claim.salt);
    if (safeEqualStrings(cleanUser, claim.username) && safeEqualStrings(candidateHash, claim.hash)) {
      clearFailedAttempts(ip);
      const token = signAdminToken(cleanUser);
      res.json({ ok: true, token, username: cleanUser });
      return;
    }
    recordFailedAttempt(ip);
    res.status(401).json({ error: 'Usuario o contraseña incorrectos.' });
  });

  app.get('/api/admin/auth/verify', requireAdminAuth, (req, res) => {
    const adminUser = (req as express.Request & { adminUser?: AdminTokenPayload }).adminUser;
    res.json({ ok: true, username: adminUser?.username });
  });

  // WhatsApp Business Cloud API configuration status (no secrets exposed)
  app.get('/api/whatsapp/status', requireAdminAuth, (_req, res) => {
    const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
    const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
    res.json({
      configured: Boolean(token && phoneId),
      provider: token && phoneId ? 'Meta WhatsApp Business Cloud API' : 'Enlace directo wa.me (manual)',
    });
  });

  // Send real WhatsApp message via Meta Cloud API when configured; never simulate delivery
  app.post('/api/whatsapp/send', requireAdminAuth, async (req, res) => {
    const { to, message } = req.body ?? {};
    if (typeof to !== 'string' || typeof message !== 'string') {
      res.status(400).json({ error: 'Destinatario y mensaje son obligatorios.' });
      return;
    }
    const digits = to.replace(/\D/g, '');
    if (digits.length < 10 || digits.length > 15) {
      res.status(400).json({ error: 'Número de WhatsApp inválido.' });
      return;
    }
    const cleanMsg = message.trim();
    if (cleanMsg.length < 1 || cleanMsg.length > 2000) {
      res.status(400).json({ error: 'Mensaje fuera de rango permitido.' });
      return;
    }

    const accessToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
    const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
    const apiVersion = (process.env.WHATSAPP_API_VERSION || 'v21.0').replace(/[^a-zA-Z0-9.]/g, '');

    if (!accessToken || !phoneNumberId) {
      res.json({
        configured: false,
        sent: false,
        reason: 'API oficial de WhatsApp Business no configurada en el servidor. Utiliza el enlace preparado para enviar manualmente.',
      });
      return;
    }

    try {
      const endpoint = `https://graph.facebook.com/${apiVersion}/${encodeURIComponent(phoneNumberId)}/messages`;
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: digits,
          type: 'text',
          text: { preview_url: true, body: cleanMsg },
        }),
      });
      const data = (await response.json()) as { messages?: { id: string }[]; error?: { message?: string } };
      if (!response.ok) {
        res.status(502).json({
          configured: true,
          sent: false,
          error: data.error?.message || 'Error al enviar mensaje con WhatsApp Business Cloud API.',
        });
        return;
      }
      res.json({
        configured: true,
        sent: true,
        messageId: data.messages?.[0]?.id || null,
      });
    } catch (err) {
      res.status(502).json({
        configured: true,
        sent: false,
        error: err instanceof Error ? err.message : 'Fallo de conexión con WhatsApp Cloud API.',
      });
    }
  });

  // Public rate-limited helper to auto-send fixed "machine received & analyzing" WhatsApp via Meta Cloud API when configured
  const publicWaAttempts = new Map<string, { count: number; resetAt: number }>();
  const isPublicWaRateLimited = (ip: string): boolean => {
    const entry = publicWaAttempts.get(ip);
    if (!entry) return false;
    if (Date.now() > entry.resetAt) {
      publicWaAttempts.delete(ip);
      return false;
    }
    return entry.count >= 8;
  };
  const recordPublicWaHit = (ip: string): void => {
    const now = Date.now();
    const entry = publicWaAttempts.get(ip);
    if (!entry || now > entry.resetAt) {
      publicWaAttempts.set(ip, { count: 1, resetAt: now + 10 * 60 * 1000 });
    } else {
      entry.count += 1;
    }
  };

  const sendCloudWhatsappText = async (toDigits: string, bodyText: string) => {
    const accessToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
    const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
    const apiVersion = (process.env.WHATSAPP_API_VERSION || 'v21.0').replace(/[^a-zA-Z0-9.]/g, '');
    if (!accessToken || !phoneNumberId) {
      return { configured: false, sent: false };
    }
    const endpoint = `https://graph.facebook.com/${apiVersion}/${encodeURIComponent(phoneNumberId)}/messages`;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: toDigits,
        type: 'text',
        text: { preview_url: true, body: bodyText },
      }),
    });
    return { configured: true, sent: response.ok };
  };

  app.post('/api/whatsapp/auto-notify-received', async (req, res) => {
    const ip = getClientIp(req);
    if (isPublicWaRateLimited(ip)) {
      res.status(429).json({ configured: false, sent: false, error: 'Demasiadas solicitudes.' });
      return;
    }
    recordPublicWaHit(ip);

    const { to, clientName, serviceNumber, machineBrand, machineType, portalUrl } = req.body ?? {};
    if (typeof to !== 'string') {
      res.status(400).json({ configured: false, sent: false });
      return;
    }
    const digits = to.replace(/\D/g, '');
    const normalized = digits.length === 10 ? `52${digits}` : digits;
    if (normalized.length < 10 || normalized.length > 15) {
      res.status(400).json({ configured: false, sent: false });
      return;
    }

    const safeName = typeof clientName === 'string' ? clientName.trim().slice(0, 80) : 'Cliente';
    const safeNum = typeof serviceNumber === 'number' || typeof serviceNumber === 'string' ? String(serviceNumber).slice(0, 12) : '';
    const safeBrand = typeof machineBrand === 'string' ? machineBrand.trim().slice(0, 50) : '';
    const safeType = typeof machineType === 'string' ? machineType.trim().slice(0, 50) : '';
    const safeUrl = typeof portalUrl === 'string' && /^https?:\/\//.test(portalUrl) ? portalUrl.slice(0, 300) : '';

    const message =
      `Hola ${safeName}, te saludamos de Máquinas de Coser CM – Talleres Medina` +
      (safeNum ? ` (Servicio #${safeNum}` : '') +
      (safeBrand || safeType ? ` · ${safeBrand} ${safeType}` : '') +
      (safeNum ? ')' : '') +
      `.\n\nConfirmamos que ya recibimos tu máquina y estamos analizando la situación para darte un diagnóstico preciso y tu cotización.` +
      (safeUrl ? ` Seguimiento en tiempo real: ${safeUrl}` : '');

    try {
      const result = await sendCloudWhatsappText(normalized, message);
      res.json(result);
    } catch {
      res.json({ configured: true, sent: false });
    }
  });

  // Forwards Blog/Offers WhatsApp registration ONLY to admin's server-side number (never exposed to browser)
  app.post('/api/whatsapp/notify-admin-lead', async (req, res) => {
    const ip = getClientIp(req);
    if (isPublicWaRateLimited(ip)) {
      res.status(429).json({ configured: false, sent: false });
      return;
    }
    recordPublicWaHit(ip);

    const { whatsapp, name, interestedPostTitle } = req.body ?? {};
    if (typeof whatsapp !== 'string') {
      res.status(400).json({ configured: false, sent: false });
      return;
    }
    const leadDigits = whatsapp.replace(/\D/g, '');
    if (leadDigits.length < 10 || leadDigits.length > 15) {
      res.status(400).json({ configured: false, sent: false });
      return;
    }

    const adminNumber = (process.env.ADMIN_WHATSAPP_NUMBER || '').replace(/\D/g, '');
    const normalizedAdmin = adminNumber.length === 10 ? `52${adminNumber}` : adminNumber;
    if (normalizedAdmin.length < 10) {
      res.json({ configured: false, sent: false });
      return;
    }

    const safeName = typeof name === 'string' && name.trim() ? name.trim().slice(0, 80) : 'Visitante';
    const safeOffer =
      typeof interestedPostTitle === 'string' && interestedPostTitle.trim()
        ? `\nOferta de interés: ${interestedPostTitle.trim().slice(0, 120)}`
        : '';
    const msg =
      `Nuevo registro privado en Blog y Ofertas – Talleres Medina.\n` +
      `Nombre: ${safeName}\nWhatsApp del cliente: ${leadDigits}${safeOffer}`;

    try {
      const result = await sendCloudWhatsappText(normalizedAdmin, msg);
      res.json(result);
    } catch {
      res.json({ configured: true, sent: false });
    }
  });


  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Talleres Medina CM server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
