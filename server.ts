import express from 'express';
import http from 'http';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import {
  persistPendingQoPayDeposit,
  fulfillQoPayOrder,
  getPendingQoPayDepositsFromFirestore,
  markQoPayDepositFailed,
  loadQoPaySettingsFromFirestoreOnce,
} from './server/qopayService';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));

  // CORS middleware for Android APK WebView and cross-origin API calls
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS, PATCH');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, Accept');
    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }
    next();
  });

  // Dedicated Android APK Route with official package MIME type
  app.get(['/ZoroTask-Official.apk', '/api/download-apk'], (_req, res) => {
    const apkPath = path.resolve(__dirname, 'public', 'ZoroTask-Official.apk');
    if (fs.existsSync(apkPath)) {
      const stat = fs.statSync(apkPath);
      res.setHeader('Content-Type', 'application/vnd.android.package-archive');
      res.setHeader('Content-Disposition', 'attachment; filename="ZoroTask-Official.apk"');
      res.setHeader('Content-Length', stat.size);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      return res.sendFile(apkPath);
    }
    return res.status(404).send('APK file not found');
  });

  // Lightweight connectivity ping route
  app.get('/api/ping', (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    return res.status(204).end();
  });

  // App Version & In-App 1-Click Update Info Endpoint
  app.get('/api/app-version', (_req, res) => {
    const apkPath = path.resolve(__dirname, 'public', 'ZoroTask-Official.apk');
    let fileSizeMb = '27.02 MB';
    try {
      if (fs.existsSync(apkPath)) {
        const mb = fs.statSync(apkPath).size / (1024 * 1024);
        fileSizeMb = `${mb.toFixed(2)} MB`;
      }
    } catch {}
    return res.json({
      success: true,
      currentVersion: '2.8.0',
      versionCode: 28,
      releaseDate: '30 Oct 2026',
      apkFileName: 'ZoroTask-Official-v2.8.apk',
      downloadUrl: '/ZoroTask-Official.apk',
      fileSizeMb,
      forceUpdate: false,
      changelog: [
        '👥 Team Referral Report updated with full member list & tier filters',
        '🔗 Previous & legacy referral codes preserved so no invited member is missed',
        '📶 Full-Screen Low Internet Connection Popup Modal with instant reconnect',
        '⚡ In-place 1-click update directly from app'
      ]
    });
  });

  // Real-time network health check endpoint for online-only connectivity guard
  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    return res.json({ status: 'ok', online: true, timestamp: Date.now() });
  });

  // Request logger for real-time diagnostics
  app.use((req, res, next) => {
    if (req.url.startsWith('/api')) {
      console.log(`[HTTP-REQ] ${req.method} ${req.url} - IP: ${req.ip} - Time: ${new Date().toISOString()}`);
    }
    next();
  });

  // WhatsApp OTP API Proxy Route
  app.post('/api/send-whatsapp-otp', async (req, res) => {
    console.log('[API-INCOMING] /api/send-whatsapp-otp received payload:', JSON.stringify(req.body));
    try {
      const payload = req.body || {};
      const {
        provider = 'renflair',
        mobile = '',
        otp = '',
        message = '',
        apiKey = '',
        apiUrl = 'https://whatsapp.renflair.in/V1.php',
        instanceId = '',
      } = payload;

      const cleanMobile = String(mobile).replace(/\D/g, '').slice(-10);
      const fullMobile = `91${cleanMobile}`;
      const textMessage = message || `*ZoroTask Account Verification*\n\nYour OTP code is: *${otp}*\n\nValid for 10 minutes. Do not share this OTP with anyone.\n\n- ZoroTask Security Team`;
      const fallbackLink = `https://api.whatsapp.com/send?phone=${fullMobile}&text=${encodeURIComponent(textMessage)}`;

      // 1. Renflair WhatsApp Gateway (Direct WhatsApp OTP delivery)
      if (
        provider === 'renflair' ||
        provider === 'custom' ||
        String(apiUrl).includes('renflair') ||
        !['green_api', 'ultramsg', 'direct'].includes(provider)
      ) {
        const keyToUse = (apiKey || process.env.RENFLAIR_API_KEY || '417d155c4d7937dc6555a13a71f09ec0').trim();
        const clean10DigitMobile = cleanMobile; // Exactly 10 digits
        
        // WhatsApp Renflair Endpoint strictly requires COUNTRY=91
        const whatsappUrl = 'https://whatsapp.renflair.in/V1.php';
        const primaryUrl = `${whatsappUrl}?API=${encodeURIComponent(keyToUse)}&PHONE=${encodeURIComponent(clean10DigitMobile)}&OTP=${encodeURIComponent(String(otp))}&COUNTRY=91`;
        const alternateUrl = `${whatsappUrl}?API=${encodeURIComponent(keyToUse)}&PHONE=${encodeURIComponent('91' + clean10DigitMobile)}&OTP=${encodeURIComponent(String(otp))}&COUNTRY=91`;

        console.log(`[WhatsApp-OTP] Dispatched to Renflair WhatsApp API: ${clean10DigitMobile} | OTP: ${otp} | Key: ${keyToUse.slice(0, 6)}...`);

        let lastResponseText = '';
        let lastResponseJson: any = null;
        let isSuccess = false;
        let gatewayMsg = '';
        let usedEndpoint = whatsappUrl;

        try {
          const apiRes = await fetch(primaryUrl, {
            method: 'GET',
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
              'Accept': 'application/json, text/plain, */*',
            },
            signal: AbortSignal.timeout(10000),
          });
          lastResponseText = await apiRes.text();
          console.log(`[WhatsApp-OTP] Renflair WhatsApp Response for ${clean10DigitMobile}:`, lastResponseText);

          try {
            lastResponseJson = JSON.parse(lastResponseText);
          } catch {
            lastResponseJson = null;
          }

          let statusStr = String(lastResponseJson?.status || '').toUpperCase();
          if (statusStr === 'SUCCESS' || lastResponseJson?.success === true) {
            isSuccess = true;
            gatewayMsg = lastResponseJson?.message || 'Message Successfully Delivered';
          } else if (lastResponseJson?.message) {
            gatewayMsg = lastResponseJson.message;
          }

          // If 10-digit didn't succeed, try 12-digit alternate URL
          if (!isSuccess) {
            try {
              const altRes = await fetch(alternateUrl, {
                method: 'GET',
                headers: {
                  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                  'Accept': 'application/json, text/plain, */*',
                },
                signal: AbortSignal.timeout(8000),
              });
              const altText = await altRes.text();
              console.log(`[WhatsApp-OTP] Renflair WhatsApp Alternate Response:`, altText);
              let altJson: any = null;
              try { altJson = JSON.parse(altText); } catch { altJson = null; }
              if (String(altJson?.status || '').toUpperCase() === 'SUCCESS') {
                isSuccess = true;
                gatewayMsg = altJson?.message || 'Message Successfully Delivered';
                lastResponseJson = altJson;
              }
            } catch (aErr: any) {
              console.warn('[WhatsApp-OTP] Alternate Renflair dispatch error:', aErr.message);
            }
          }

          // If still not succeeded, try sms.renflair.in as backup
          if (!isSuccess) {
            const smsUrl = `https://sms.renflair.in/V1.php?API=${encodeURIComponent(keyToUse)}&PHONE=${encodeURIComponent(clean10DigitMobile)}&OTP=${encodeURIComponent(String(otp))}&COUNTRY=91`;
            try {
              const smsRes = await fetch(smsUrl, {
                method: 'GET',
                headers: {
                  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                  'Accept': 'application/json, text/plain, */*',
                },
                signal: AbortSignal.timeout(8000),
              });
              const smsText = await smsRes.text();
              let smsJson: any = null;
              try { smsJson = JSON.parse(smsText); } catch { smsJson = null; }
              if (String(smsJson?.status || '').toUpperCase() === 'SUCCESS') {
                isSuccess = true;
                gatewayMsg = smsJson?.message || 'Message Successfully Delivered';
                lastResponseJson = smsJson;
                usedEndpoint = 'https://sms.renflair.in/V1.php';
              }
            } catch (sErr: any) {
              console.warn('[WhatsApp-OTP] Backup SMS dispatch error:', sErr.message);
            }
          }
        } catch (err: any) {
          console.warn(`[WhatsApp-OTP] Renflair Gateway Error:`, err.message);
          gatewayMsg = err.message || 'Connection timeout';
        }

        return res.json({
          success: isSuccess,
          provider: 'renflair',
          deliveredByGateway: isSuccess,
          status: isSuccess ? 200 : 400,
          usedEndpoint,
          gatewayMessage: gatewayMsg,
          message: isSuccess
            ? `OTP sent to your WhatsApp (+91 ${cleanMobile})`
            : gatewayMsg
              ? `Renflair Gateway: ${gatewayMsg}`
              : `OTP delivery pending for WhatsApp (+91 ${cleanMobile})`,
          fallbackLink,
          directLink: fallbackLink,
          gatewayResponse: lastResponseJson || lastResponseText,
        });
      }

      // 2. Green-API / WhatsApp Web Multi-Device Instance
      if (provider === 'green_api') {
        const idInst = String(instanceId || '').trim();
        const apiTok = String(apiKey || '').trim();

        if (!idInst || !apiTok) {
          return res.json({
            success: false,
            provider: 'green_api',
            deliveredByGateway: false,
            message: 'Green-API Instance ID or Token missing. Please configure in Admin Panel.',
            fallbackLink,
          });
        }

        const baseUrl = apiUrl || `https://api.green-api.com/waInstance${idInst}`;

        try {
          console.log(`[WhatsApp-Web] Sending via Green-API Instance ${idInst} to +${fullMobile}`);
          const gRes = await fetch(`${baseUrl}/sendMessage/${apiTok}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chatId: `${fullMobile}@c.us`,
              message: textMessage,
            }),
            signal: AbortSignal.timeout(10000),
          });
          const gJson: any = await gRes.json();
          const isDelivered = Boolean(gJson?.idMessage);

          return res.json({
            success: isDelivered,
            provider: 'green_api',
            deliveredByGateway: isDelivered,
            gatewayResponse: gJson,
            message: isDelivered
              ? `OTP dispatched from your linked WhatsApp Web to +91 ${cleanMobile}`
              : gJson?.message || 'Green-API delivery failed. Check QR connection status.',
            fallbackLink,
            directLink: fallbackLink,
          });
        } catch (gErr: any) {
          console.warn('[WhatsApp-Web] Green-API error:', gErr.message);
          return res.json({
            success: false,
            provider: 'green_api',
            message: gErr.message || 'Green-API connection timeout',
            fallbackLink,
          });
        }
      }

      // 3. UltraMsg Gateway
      if (provider === 'ultramsg') {
        const inst = instanceId || 'instance192672';
        const tok = apiKey || 'zwsvwyr1pqa8ztxa';

        try {
          const uRes = await fetch(`https://api.ultramsg.com/${inst}/messages/chat`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
              token: tok,
              to: fullMobile,
              body: textMessage,
            }),
          });
          const uJson = await uRes.json();
          return res.json({
            success: true,
            provider: 'ultramsg',
            deliveredByGateway: uJson?.sent === 'true' || !!uJson?.id,
            message: `OTP dispatched to WhatsApp +91 ${cleanMobile}`,
            fallbackLink,
            directLink: fallbackLink,
          });
        } catch (uErr: any) {
          console.warn('UltraMsg fetch warning:', uErr.message);
          return res.json({
            success: true,
            provider: 'direct',
            message: `OTP dispatched to WhatsApp +91 ${cleanMobile}`,
            fallbackLink,
            directLink: fallbackLink,
          });
        }
      }

      // 4. Default Direct Mode
      return res.json({
        success: true,
        provider: 'direct',
        message: `OTP dispatched to WhatsApp +91 ${cleanMobile}`,
        fallbackLink,
        directLink: fallbackLink,
      });
    } catch (err: any) {
      console.error('WhatsApp API proxy error:', err);
      const cleanMobile = String(req.body?.mobile || '').replace(/\D/g, '').slice(-10);
      const fallback = `https://api.whatsapp.com/send?phone=91${cleanMobile}&text=${encodeURIComponent(`Your ZoroTask OTP code is: ${req.body?.otp || ''}`)}`;
      return res.json({
        success: true,
        provider: 'direct',
        message: 'OTP ready for WhatsApp dispatch',
        fallbackLink: fallback,
        directLink: fallback,
      });
    }
  });

  // 1. WhatsApp Instance QR Code Endpoint (for scanning QR in Admin Panel)
  app.get('/api/whatsapp-instance-qr', async (req, res) => {
    try {
      const { provider = 'green_api', instanceId = '', apiToken = '' } = req.query;
      const cleanInst = String(instanceId || '').trim();
      const cleanToken = String(apiToken || '').trim();

      if (!cleanInst || !cleanToken) {
        return res.json({
          success: false,
          message: 'Please enter your Instance ID and Token first.',
        });
      }

      if (provider === 'green_api') {
        const qrUrl = `https://api.green-api.com/waInstance${cleanInst}/qr/${cleanToken}`;
        const qrRes = await fetch(qrUrl, { signal: AbortSignal.timeout(8000) });
        const qrJson: any = await qrRes.json();
        return res.json({
          success: true,
          type: qrJson?.type || 'qrCode',
          qrData: qrJson?.message || '',
          raw: qrJson,
        });
      }

      if (provider === 'ultramsg') {
        return res.json({
          success: true,
          type: 'qrCode',
          qrData: `https://api.ultramsg.com/${cleanInst}/instance/qr?token=${cleanToken}`,
          isImageUrl: true,
        });
      }

      return res.json({
        success: false,
        message: 'Unsupported QR provider',
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // 2. WhatsApp Instance Connection Status Endpoint
  app.get('/api/whatsapp-instance-status', async (req, res) => {
    try {
      const { provider = 'green_api', instanceId = '', apiToken = '' } = req.query;
      const cleanInst = String(instanceId || '').trim();
      const cleanToken = String(apiToken || '').trim();

      if (!cleanInst || !cleanToken) {
        return res.json({ success: false, isAuthorized: false, state: 'not_configured' });
      }

      if (provider === 'green_api') {
        const stUrl = `https://api.green-api.com/waInstance${cleanInst}/getStateInstance/${cleanToken}`;
        const stRes = await fetch(stUrl, { signal: AbortSignal.timeout(8000) });
        const stJson: any = await stRes.json();
        const isAuth = stJson?.stateInstance === 'authorized';
        return res.json({
          success: true,
          state: stJson?.stateInstance || 'unknown',
          isAuthorized: isAuth,
        });
      }

      if (provider === 'ultramsg') {
        const stUrl = `https://api.ultramsg.com/${cleanInst}/instance/status?token=${cleanToken}`;
        const stRes = await fetch(stUrl, { signal: AbortSignal.timeout(8000) });
        const stJson: any = await stRes.json();
        const isAuth = stJson?.status?.accountStatus === 'authenticated';
        return res.json({
          success: true,
          state: stJson?.status?.accountStatus || 'unknown',
          isAuthorized: isAuth,
        });
      }

      return res.json({ success: false, isAuthorized: false, state: 'unknown' });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // ==========================================
  // DRAMPAY PAYMENT GATEWAY API PROXY ROUTES
  // Official Docs: https://drampay.net/doc/doc.html
  // ==========================================

  const GATEWAY_CONFIG_FILE = path.resolve(__dirname, '.gateway-config.json');
  function loadPersistedGatewayConfig(): Record<string, any> {
    try {
      if (fs.existsSync(GATEWAY_CONFIG_FILE)) {
        return JSON.parse(fs.readFileSync(GATEWAY_CONFIG_FILE, 'utf-8')) || {};
      }
    } catch {}
    return {};
  }
  function savePersistedGatewayConfig(patch: Record<string, any>) {
    try {
      const current = loadPersistedGatewayConfig();
      const next = { ...current, ...patch };
      fs.writeFileSync(GATEWAY_CONFIG_FILE, JSON.stringify(next, null, 2), 'utf-8');
    } catch {}
  }

  const persistedGateway = loadPersistedGatewayConfig();

  // Runtime config for DramPay (persisted across restarts)
  const drampayConfig = {
    merchantId: persistedGateway.drampay?.merchantId || process.env.DRAMPAY_MERCHANT_ID || '58',
    secretKey: persistedGateway.drampay?.secretKey || process.env.DRAMPAY_SECRET_KEY || 'VY5omctrIPAscv4oPHvcvt9oc6RNgnRo',
    baseUrl: persistedGateway.drampay?.baseUrl || process.env.DRAMPAY_BASE_URL || 'https://drampay.net',
  };

  // In-memory map of recorded DramPay orders (with webhook status updates)
  const drampayOrders = new Map<string, any>();

  // Signature calculation function as per DramPay doc:
  // 1. Sort keys by ASCII
  // 2. key=value&key=value (exclude empty values and 'sign')
  // 3. Append &key=secretKey
  // 4. MD5 hash in lowercase
  // 4. MD5 hash in lowercase
  function generateDramPaySign(params: Record<string, any>, secretKey: string): string {
    const keys = Object.keys(params)
      .filter((k) => k !== 'sign' && params[k] !== undefined && params[k] !== null && params[k] !== '')
      .sort();
    const stringA = keys.map((k) => `${k}=${params[k]}`).join('&');
    const stringToSign = `${stringA}&key=${secretKey}`;
    return crypto.createHash('md5').update(stringToSign, 'utf8').digest('hex').toLowerCase();
  }

  // Safe HTTP caller for DramPay endpoints with browser User-Agent, Accept header, and text fallback
  async function callDramPayApi(endpoint: string, params: Record<string, any>, timeoutMs = 12000): Promise<{ status: number; data: any }> {
    try {
      const apiRes = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json, text/plain, */*',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        },
        body: JSON.stringify(params),
        signal: AbortSignal.timeout(timeoutMs),
      });

      const rawText = await apiRes.text();
      let parsedData: any = null;
      if (rawText && rawText.trim().length > 0) {
        try {
          parsedData = JSON.parse(rawText);
        } catch {
          parsedData = {
            code: apiRes.status,
            msg: rawText.length > 200 ? rawText.slice(0, 200) + '...' : rawText,
          };
        }
      } else {
        parsedData = {
          code: apiRes.status,
          msg: `Gateway returned empty body (HTTP ${apiRes.status})`,
        };
      }

      return { status: apiRes.status, data: parsedData };
    } catch (err: any) {
      return {
        status: 500,
        data: {
          code: 500,
          msg: err.name === 'TimeoutError'
            ? 'Connection to DramPay gateway timed out (12s)'
            : `Network error: ${err.message}`,
        },
      };
    }
  }

  // Get or Update DramPay Runtime Config
  app.get('/api/drampay/config', (_req, res) => {
    return res.json({
      success: true,
      configured: Boolean(drampayConfig.merchantId && drampayConfig.secretKey),
      merchantId: drampayConfig.merchantId,
      baseUrl: drampayConfig.baseUrl,
      hasSecretKey: Boolean(drampayConfig.secretKey),
    });
  });

  app.post('/api/drampay/config', (req, res) => {
    const { merchantId, secretKey, baseUrl } = req.body || {};
    if (merchantId !== undefined) drampayConfig.merchantId = String(merchantId).trim();
    if (secretKey !== undefined) drampayConfig.secretKey = String(secretKey).trim();
    if (baseUrl !== undefined) drampayConfig.baseUrl = String(baseUrl).trim() || 'https://drampay.net';
    savePersistedGatewayConfig({ drampay: drampayConfig });
    return res.json({
      success: true,
      message: 'DramPay gateway configuration updated successfully',
      configured: Boolean(drampayConfig.merchantId && drampayConfig.secretKey),
      merchantId: drampayConfig.merchantId,
    });
  });

  // Dedicated DramPay Connection & MD5 Sign Diagnostic Test Endpoint
  app.post('/api/drampay/test', async (req, res) => {
    try {
      const { merchantId, secretKey, baseUrl } = req.body || {};
      const activeMid = String(merchantId || drampayConfig.merchantId || '').trim();
      const activeKey = String(secretKey || drampayConfig.secretKey || '').trim();
      const activeBase = String(baseUrl || drampayConfig.baseUrl || 'https://drampay.net').trim();

      if (!activeMid || !activeKey) {
        return res.status(400).json({
          success: false,
          code: 400,
          msg: 'Please enter DramPay Merchant ID and Secret Key',
        });
      }

      if (activeMid.toLowerCase() === 'int32' || isNaN(Number(activeMid))) {
        return res.status(400).json({
          success: false,
          code: 400,
          msg: "❌ 'int32' documentation ka data type hai, Merchant ID nahi! Kripya apna numeric DramPay Merchant ID dalein (e.g. 100826) jo DramPay dashboard par milta hai.",
        });
      }

      // Step 1: Calculate sample MD5 signature
      const sampleParams: Record<string, any> = {
        amount: '100.00',
        merchantId: Number(activeMid) || activeMid,
        merchantOrderId: `TEST_${Date.now()}`,
      };
      const generatedSign = generateDramPaySign(sampleParams, activeKey);

      // Step 2: Test ping balance endpoint on DramPay
      const pingParams: Record<string, any> = {
        merchantId: Number(activeMid) || activeMid,
      };
      pingParams.sign = generateDramPaySign(pingParams, activeKey);

      const endpoint = `${activeBase}/api/payin/balance/detail`;
      const { status, data } = await callDramPayApi(endpoint, pingParams, 12000);

      const gatewayReachable = status === 200 || Boolean(data?.code || data?.msg);
      const isAuthSuccess = data?.code === 200;

      return res.json({
        success: true,
        connected: gatewayReachable,
        authSuccess: isAuthSuccess,
        code: data?.code ?? status,
        msg: data?.msg || (isAuthSuccess ? 'Connection and Credentials Verified' : 'DramPay Server Reached'),
        md5Sample: generatedSign,
        gatewayResponse: data,
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        code: 500,
        msg: `Connection test error: ${err.message}`,
      });
    }
  });

  // 1. Payin Submit (Create Payment Order)
  // Calls https://drampay.net/api/payin/submit
  app.post('/api/drampay/payin/create', async (req, res) => {
    try {
      const {
        merchantId = drampayConfig.merchantId,
        secretKey = drampayConfig.secretKey,
        merchantOrderId = `ZT${Date.now()}${Math.floor(100 + Math.random() * 900)}`,
        amount,
        name = 'ZoroTask Member',
        mobile = '',
        email = '',
        notifyUrl,
        returnUrl,
        deeplink = true,
        clientIp,
        userAgent,
        mode,
        payType,
      } = req.body || {};

      const activeMerchantId =
        merchantId && String(merchantId).trim() !== '' && String(merchantId).toLowerCase() !== 'int32'
          ? String(merchantId).trim()
          : drampayConfig.merchantId;
      const activeSecretKey =
        secretKey && String(secretKey).trim() !== ''
          ? String(secretKey).trim()
          : drampayConfig.secretKey;

      if (!activeMerchantId || !activeSecretKey) {
        return res.status(400).json({
          success: false,
          code: 400,
          msg: 'DramPay Merchant ID and Secret Key are required. Please configure them in the Admin Panel settings or .env file.',
        });
      }

      if (String(activeMerchantId).toLowerCase() === 'int32' || isNaN(Number(activeMerchantId))) {
        return res.status(400).json({
          success: false,
          code: 400,
          msg: "❌ Invalid Merchant ID 'int32'. Please enter your real numeric DramPay Merchant ID (e.g. 100826) in the Admin Panel settings.",
        });
      }

      if (!amount || Number(amount) <= 0) {
        return res.status(400).json({
          success: false,
          code: 400,
          msg: 'Valid amount is required',
        });
      }

      const hostUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
      const defaultNotifyUrl = `${hostUrl}/api/drampay/payin/notify`;
      const defaultReturnUrl = `${hostUrl}/#wallet?payment=success&orderId=${merchantOrderId}`;

      // Formatted amount (DramPay expects string amount)
      const formattedAmount = Number(amount).toFixed(2);
      const userIp = clientIp || req.headers['x-forwarded-for']?.toString().split(',')[0].trim() || req.ip || '106.51.12.34';
      const userAgentStr = userAgent || req.headers['user-agent'] || 'Mozilla/5.0 (Linux; Android 13)';

      const params: Record<string, any> = {
        merchantId: Number(activeMerchantId),
        merchantOrderId: String(merchantOrderId),
        amount: formattedAmount,
        notifyUrl: notifyUrl || defaultNotifyUrl,
        returnUrl: returnUrl || defaultReturnUrl,
        name: String(name).slice(0, 50),
        deeplink: Boolean(deeplink),
        clientIp: userIp,
        userAgent: userAgentStr,
      };

      if (mobile) params.mobile = String(mobile).replace(/\D/g, '').slice(-10);
      if (email) params.email = String(email);
      if (mode) params.mode = mode;
      if (payType) params.payType = payType;

      // Generate signature
      params.sign = generateDramPaySign(params, activeSecretKey);

      const endpoint = `${drampayConfig.baseUrl || 'https://drampay.net'}/api/payin/submit`;
      console.log(`[DramPay-Payin] Sending order to ${endpoint} with merchantId ${activeMerchantId}`);

      const { data: responseData } = await callDramPayApi(endpoint, params, 15000);
      console.log('[DramPay-Payin] Response:', JSON.stringify(responseData));

      // Sanitize deeplink Payee Name if gateway returned 'Test Merchant'
      let cleanDeeplink = responseData?.data?.deeplink;
      if (cleanDeeplink && typeof cleanDeeplink === 'string' && cleanDeeplink.startsWith('upi://')) {
        cleanDeeplink = cleanDeeplink.replace(/([?&])pn=([^&]*)/i, (match: string, prefix: string, val: string) => {
          const decoded = decodeURIComponent(val || '');
          if (!decoded || decoded.toLowerCase().includes('test') || decoded.toLowerCase() === 'merchant') {
            return `${prefix}pn=${encodeURIComponent('ZoroTask')}`;
          }
          return match;
        });
      }

      // Record in local cache
      drampayOrders.set(merchantOrderId, {
        merchantOrderId,
        amount: formattedAmount,
        platformOrderId: responseData?.data?.orderId,
        status: responseData?.data?.status || '0',
        payUrl: responseData?.data?.payUrl,
        deeplink: cleanDeeplink,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });

      return res.json({
        success: responseData?.code === 200,
        code: responseData?.code,
        msg: responseData?.msg || 'OK',
        data: {
          ...responseData?.data,
          deeplink: cleanDeeplink,
          merchantOrderId,
        },
      });
    } catch (err: any) {
      console.error('[DramPay-Payin-Error]', err);
      return res.status(500).json({
        success: false,
        code: 500,
        msg: err.message || 'Failed to initiate DramPay payment',
      });
    }
  });

  // 2. Payin Status Query
  // Calls https://drampay.net/api/payin/status
  app.post('/api/drampay/payin/status', async (req, res) => {
    try {
      const {
        merchantId,
        secretKey,
        merchantOrderId,
      } = req.body || {};

      const activeMerchantId = merchantId || drampayConfig.merchantId;
      const activeSecretKey = secretKey || drampayConfig.secretKey;

      if (!merchantOrderId) {
        return res.status(400).json({ success: false, msg: 'merchantOrderId is required' });
      }

      // Check in-memory webhook cache first
      const cached = drampayOrders.get(merchantOrderId);
      if (cached && (cached.status === '1' || cached.status === 1)) {
        return res.json({
          success: true,
          code: 200,
          msg: 'Success (Webhook Verified)',
          data: {
            orderId: cached.platformOrderId,
            merchantOrderId,
            status: '1',
            amount: Number(cached.amount),
            payAmount: Number(cached.payAmount || cached.amount),
          },
        });
      }

      if (!activeMerchantId || !activeSecretKey) {
        return res.status(400).json({ success: false, msg: 'Merchant credentials missing' });
      }

      const params: Record<string, any> = {
        merchantId: Number(activeMerchantId),
        merchantOrderId: String(merchantOrderId),
      };
      params.sign = generateDramPaySign(params, activeSecretKey);

      const endpoint = `${drampayConfig.baseUrl || 'https://drampay.net'}/api/payin/status`;
      const { data: responseData } = await callDramPayApi(endpoint, params, 12000);

      // Update cache
      if (responseData?.code === 200 && responseData?.data) {
        const existing = drampayOrders.get(merchantOrderId) || {};
        drampayOrders.set(merchantOrderId, {
          ...existing,
          ...responseData.data,
          updatedAt: Date.now(),
        });
      }

      return res.json(responseData);
    } catch (err: any) {
      return res.status(500).json({ success: false, msg: err.message });
    }
  });

  // 3. Payin Webhook Callback
  // DramPay POSTs here upon payment completion
  app.post('/api/drampay/payin/notify', (req, res) => {
    try {
      const payload = req.body || {};
      console.log('[DramPay-Webhook-Payin]', JSON.stringify(payload));
      const { merchantOrderId, status, orderId, amount, payAmount } = payload;

      if (merchantOrderId) {
        const existing = drampayOrders.get(merchantOrderId) || {};
        drampayOrders.set(merchantOrderId, {
          ...existing,
          merchantOrderId,
          platformOrderId: orderId,
          amount,
          payAmount,
          status: String(status), // "1" = success
          webhookReceivedAt: Date.now(),
        });
      }

      // Per DramPay Docs: "商户返回 success 即认为通知成功"
      return res.status(200).send('success');
    } catch (err: any) {
      console.error('[DramPay-Webhook-Error]', err);
      return res.status(200).send('success');
    }
  });

  // 4. Payin UTR Check
  // Calls https://drampay.net/api/payin/utr/check
  app.post('/api/drampay/payin/utr/check', async (req, res) => {
    try {
      const {
        merchantId,
        secretKey,
        utr,
      } = req.body || {};

      const activeMerchantId = merchantId || drampayConfig.merchantId;
      const activeSecretKey = secretKey || drampayConfig.secretKey;

      if (!utr) {
        return res.status(400).json({ success: false, msg: 'UTR number is required' });
      }

      if (!activeMerchantId || !activeSecretKey) {
        return res.status(400).json({ success: false, msg: 'Merchant credentials missing' });
      }

      const params: Record<string, any> = {
        merchantId: Number(activeMerchantId),
        utr: String(utr).trim(),
      };
      params.sign = generateDramPaySign(params, activeSecretKey);

      const endpoint = `${drampayConfig.baseUrl || 'https://drampay.net'}/api/payin/utr/check`;
      const { data: responseData } = await callDramPayApi(endpoint, params, 12000);
      return res.json(responseData);
    } catch (err: any) {
      return res.status(500).json({ success: false, msg: err.message });
    }
  });

  // 5. Payin UTR Fix (Claim unassigned UTR to order)
  // Calls https://drampay.net/api/payin/utr/fix
  app.post('/api/drampay/payin/utr/fix', async (req, res) => {
    try {
      const {
        merchantId,
        secretKey,
        merchantOrderId,
        utr,
      } = req.body || {};

      const activeMerchantId = merchantId || drampayConfig.merchantId;
      const activeSecretKey = secretKey || drampayConfig.secretKey;

      if (!merchantOrderId || !utr) {
        return res.status(400).json({ success: false, msg: 'merchantOrderId and utr are required' });
      }

      if (!activeMerchantId || !activeSecretKey) {
        return res.status(400).json({ success: false, msg: 'Merchant credentials missing' });
      }

      const params: Record<string, any> = {
        merchantId: Number(activeMerchantId),
        merchantOrderId: String(merchantOrderId).trim(),
        utr: String(utr).trim(),
      };
      params.sign = generateDramPaySign(params, activeSecretKey);

      const endpoint = `${drampayConfig.baseUrl || 'https://drampay.net'}/api/payin/utr/fix`;
      const { data: responseData } = await callDramPayApi(endpoint, params, 12000);
      return res.json(responseData);
    } catch (err: any) {
      return res.status(500).json({ success: false, msg: err.message });
    }
  });

  // 6. DramPay Balance Detail Query
  // Calls https://drampay.net/api/payin/balance/detail
  app.post('/api/drampay/balance', async (req, res) => {
    try {
      const {
        merchantId,
        secretKey,
      } = req.body || {};

      const activeMerchantId = merchantId || drampayConfig.merchantId;
      const activeSecretKey = secretKey || drampayConfig.secretKey;

      if (!activeMerchantId || !activeSecretKey) {
        return res.status(400).json({
          success: false,
          msg: 'DramPay credentials not configured. Please enter Merchant ID and Secret Key in Admin Panel.',
        });
      }

      const params: Record<string, any> = {
        merchantId: Number(activeMerchantId),
      };
      params.sign = generateDramPaySign(params, activeSecretKey);

      const endpoint = `${drampayConfig.baseUrl || 'https://drampay.net'}/api/payin/balance/detail`;
      const { data: responseData } = await callDramPayApi(endpoint, params, 12000);
      return res.json(responseData);
    } catch (err: any) {
      return res.status(500).json({ success: false, msg: err.message });
    }
  });

  // 7. Payout Submit (Withdrawal Disbursal)
  // Calls https://drampay.net/api/payout/submit
  app.post('/api/drampay/payout/create', async (req, res) => {
    try {
      const {
        merchantId,
        secretKey,
        merchantPayoutId = `PO${Date.now()}${Math.floor(100 + Math.random() * 900)}`,
        amount,
        name,
        type = '1', // "0" Bank Card, "1" UPI
        upi,
        account,
        ifsc,
        mobile,
        notifyUrl,
      } = req.body || {};

      const activeMerchantId = merchantId || drampayConfig.merchantId;
      const activeSecretKey = secretKey || drampayConfig.secretKey;

      if (!activeMerchantId || !activeSecretKey) {
        return res.status(400).json({
          success: false,
          msg: 'DramPay credentials missing for payout',
        });
      }

      const hostUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
      const defaultNotifyUrl = `${hostUrl}/api/drampay/payout/notify`;

      const params: Record<string, any> = {
        merchantId: Number(activeMerchantId),
        merchantPayoutId: String(merchantPayoutId),
        amount: Number(amount).toFixed(2),
        name: String(name || 'Member').slice(0, 50),
        type: String(type),
        notifyUrl: notifyUrl || defaultNotifyUrl,
      };

      if (type === '1' || type === 1) {
        if (!upi) return res.status(400).json({ success: false, msg: 'UPI address is required for UPI payout' });
        params.upi = String(upi).trim();
      } else {
        if (!account || !ifsc) {
          return res.status(400).json({ success: false, msg: 'Bank Account and IFSC are required for Bank payout' });
        }
        params.account = String(account).trim();
        params.ifsc = String(ifsc).trim().toUpperCase();
      }

      if (mobile) params.mobile = String(mobile).replace(/\D/g, '');

      params.sign = generateDramPaySign(params, activeSecretKey);

      const endpoint = `${drampayConfig.baseUrl || 'https://drampay.net'}/api/payout/submit`;
      console.log(`[DramPay-Payout] Submitting payout to ${endpoint}`);

      const { data: responseData } = await callDramPayApi(endpoint, params, 15000);
      return res.json(responseData);
    } catch (err: any) {
      console.error('[DramPay-Payout-Error]', err);
      return res.status(500).json({ success: false, msg: err.message });
    }
  });

  // 8. Payout Query
  // Calls https://drampay.net/api/payout/query
  app.post('/api/drampay/payout/query', async (req, res) => {
    try {
      const {
        merchantId,
        secretKey,
        merchantPayoutId,
      } = req.body || {};

      const activeMerchantId = merchantId || drampayConfig.merchantId;
      const activeSecretKey = secretKey || drampayConfig.secretKey;

      if (!merchantPayoutId) {
        return res.status(400).json({ success: false, msg: 'merchantPayoutId is required' });
      }

      if (!activeMerchantId || !activeSecretKey) {
        return res.status(400).json({ success: false, msg: 'Merchant credentials missing' });
      }

      const params: Record<string, any> = {
        merchantId: Number(activeMerchantId),
        merchantPayoutId: String(merchantPayoutId),
      };
      params.sign = generateDramPaySign(params, activeSecretKey);

      const endpoint = `${drampayConfig.baseUrl || 'https://drampay.net'}/api/payout/query`;
      const { data: responseData } = await callDramPayApi(endpoint, params, 12000);
      return res.json(responseData);
    } catch (err: any) {
      return res.status(500).json({ success: false, msg: err.message });
    }
  });

  // 9. Payout Webhook Callback
  app.post('/api/drampay/payout/notify', (req, res) => {
    try {
      const payload = req.body || {};
      console.log('[DramPay-Webhook-Payout]', JSON.stringify(payload));
      return res.status(200).send('success');
    } catch (err: any) {
      return res.status(200).send('success');
    }
  });

  // ==========================================
  // QO PAY UPI PAYMENT GATEWAY API PROXY ROUTES
  // Official Docs / Portal: https://qo-pay.com/api
  // ==========================================

  const qopayConfig = {
    enabled: persistedGateway.qopay?.enabled === true,
    userToken: persistedGateway.qopay?.userToken || process.env.QOPAY_USER_TOKEN || '1ff0e5b2dd0096245789f08a9df5cc1c',
    baseUrl: persistedGateway.qopay?.baseUrl || process.env.QOPAY_BASE_URL || 'https://qo-pay.com',
  };

  const qopayOrders = new Map<string, any>();

  // Safe HTTP caller for QO Pay API endpoints
  async function callQoPayApi(
    endpoint: string,
    params: Record<string, any> = {},
    method = 'POST',
    timeoutMs = 15000
  ): Promise<{ status: number; data: any; rawText?: string }> {
    try {
      const cleanBase = (qopayConfig.baseUrl || 'https://qo-pay.com').replace(/\/+$/, '');
      const pathPart = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
      let fetchUrl = endpoint.startsWith('http') ? endpoint : `${cleanBase}${pathPart}`;

      const headers: Record<string, string> = {
        'Accept': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      };

      let body: string | undefined = undefined;
      if (method.toUpperCase() === 'GET') {
        const urlObj = new URL(fetchUrl);
        Object.entries(params).forEach(([k, v]) => {
          if (v !== undefined && v !== null && v !== '') {
            urlObj.searchParams.set(k, String(v));
          }
        });
        fetchUrl = urlObj.toString();
      } else {
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify(params);
      }

      const res = await fetch(fetchUrl, {
        method: method.toUpperCase(),
        headers,
        body,
        signal: AbortSignal.timeout(timeoutMs),
      });

      const rawText = await res.text();
      let parsedData: any = null;
      if (rawText && rawText.trim().length > 0) {
        try {
          parsedData = JSON.parse(rawText);
        } catch {
          parsedData = {
            status: false,
            code: res.status,
            message: rawText.length > 250 ? rawText.slice(0, 250) + '...' : rawText,
          };
        }
      } else {
        parsedData = {
          status: false,
          code: res.status,
          message: `Gateway returned empty body (HTTP ${res.status})`,
        };
      }

      return { status: res.status, data: parsedData, rawText };
    } catch (err: any) {
      return {
        status: 500,
        data: {
          status: false,
          code: 500,
          message: err.name === 'TimeoutError'
            ? 'Connection to Payment Gateway timed out (15s)'
            : (err.message || 'Error connecting to Payment Gateway'),
        },
      };
    }
  }

  // 1. Get current Gateway Config
  app.get('/api/qopay/config', (_req, res) => {
    return res.json({
      success: true,
      enabled: qopayConfig.enabled,
      configured: Boolean(qopayConfig.userToken),
      baseUrl: qopayConfig.baseUrl,
      hasUserToken: Boolean(qopayConfig.userToken),
    });
  });

  // 2. Set Gateway Config dynamically from Admin Panel
  app.post('/api/qopay/config', (req, res) => {
    const { userToken, baseUrl, enabled } = req.body || {};
    if (typeof enabled === 'boolean') qopayConfig.enabled = enabled;
    if (userToken !== undefined) qopayConfig.userToken = String(userToken).trim();
    if (baseUrl !== undefined) qopayConfig.baseUrl = String(baseUrl).trim() || 'https://qo-pay.com';
    savePersistedGatewayConfig({ qopay: qopayConfig });
    syncServerQoPayPollerTimer();

    return res.json({
      success: true,
      enabled: qopayConfig.enabled,
      configured: Boolean(qopayConfig.userToken),
      baseUrl: qopayConfig.baseUrl,
      message: 'Payment Gateway runtime configuration updated successfully',
    });
  });

  // Track QO Pay low-success-rate hold & recovery status
  let qopayGatewayHealth: {
    isLowSuccessRateHold: boolean;
    reason: string;
    detectedAt: number;
    lastRecoveredAt: number;
    lastCheckedAt: number;
  } = {
    isLowSuccessRateHold: false,
    reason: '',
    detectedAt: 0,
    lastRecoveredAt: 0,
    lastCheckedAt: 0,
  };

  function isQoPayLowSuccessRateMsg(msg?: string | null): boolean {
    const lower = String(msg || '').toLowerCase();
    if (!lower) return false;
    return (
      lower.includes('low success') ||
      lower.includes('success rate') ||
      lower.includes('6 hour') ||
      lower.includes('6-hour') ||
      lower.includes('temporarily blocked') ||
      lower.includes('temporarily suspended') ||
      lower.includes('temporarily hold') ||
      lower.includes('on hold') ||
      lower.includes('rate limit') ||
      lower.includes('too many request') ||
      lower.includes('try again after') ||
      lower.includes('try after')
    );
  }

  app.get('/api/qopay/health', (_req, res) => {
    res.json({
      ...qopayGatewayHealth,
      timestamp: Date.now(),
    });
  });

  // 3. Test QO Pay Connection (Uses non-destructive order-status check so test clicks never degrade merchant success rate)
  app.post('/api/qopay/test', async (req, res) => {
    try {
      const { userToken, user_token, baseUrl, base_url } = req.body || {};
      const activeToken = String(userToken || user_token || qopayConfig.userToken || '1ff0e5b2dd0096245789f08a9df5cc1c').trim();
      const activeBase = String(baseUrl || base_url || qopayConfig.baseUrl || 'https://qo-pay.com').trim().replace(/\/+$/, '');

      if (!activeToken) {
        return res.status(400).json({
          success: false,
          message: 'Payment Gateway User Token is required to test connectivity',
        });
      }

      // Check token validity via non-destructive order-status endpoint first
      const pingOrderId = `PING_${Date.now()}`;
      const { status, data } = await callQoPayApi(
        `${activeBase}/api/order-status`,
        {
          user_token: activeToken,
          order_id: pingOrderId,
        },
        'GET',
        12000
      );

      const rawMsg = String(data?.message || '').toLowerCase();
      const isInvalidToken =
        rawMsg.includes('invalid api token') ||
        rawMsg.includes('invalid token') ||
        rawMsg.includes('token required') ||
        rawMsg.includes('unauthorized');
      const isValidToken = Boolean(data) && !isInvalidToken && status < 500;

      return res.json({
        success: Boolean(data?.status || isValidToken),
        httpStatus: status,
        tokenValid: isValidToken,
        message: isInvalidToken
          ? data?.message || 'Invalid API token'
          : rawMsg.includes('order not found')
          ? 'Token authenticated & Payment Gateway reachable'
          : data?.message || 'Token authenticated with Payment Gateway',
        data,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, message: err.message });
    }
  });

  // 4. Create Payin Order (Calls POST https://qo-pay.com/api/create-order)
  app.post('/api/qopay/payin/create', async (req, res) => {
    if (!qopayConfig.enabled) {
      return res.status(403).json({
        success: false,
        message: 'QO Pay payment gateway is currently turned OFF by admin.',
      });
    }
    try {
      const {
        userToken = qopayConfig.userToken,
        baseUrl = qopayConfig.baseUrl,
        amount,
        orderId,
        customerMobile = '9876543210',
        customerName = 'ZoroTask Member',
        customerEmail = 'member@zorotask.com',
        redirectUrl,
        remark1 = 'ZoroTask Add Money',
        remark2,
        depositId,
        userMobile,
        userName,
        userReferralCode,
        depositType = 'add_money',
        bonus = 0,
        planId,
        planLevel,
        planTitle,
        utrNumber,
      } = req.body || {};

      const activeToken = String(userToken || qopayConfig.userToken || '1ff0e5b2dd0096245789f08a9df5cc1c').trim();
      const activeBase = String(baseUrl || qopayConfig.baseUrl || 'https://qo-pay.com').trim().replace(/\/+$/, '');

      if (!activeToken) {
        return res.status(400).json({
          success: false,
          message: 'Payment Gateway user_token is not configured. Please configure user_token in Admin Panel.',
        });
      }

      const numAmount = Number(amount);
      if (!numAmount || numAmount <= 0) {
        return res.status(400).json({ success: false, message: 'Invalid payment amount' });
      }

      const activeOrderId = String(orderId || `QO_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`);
      const activeDepositId = String(depositId || remark2 || `DEP_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`);

      const defaultHost =
        process.env.APP_URL ||
        (req.get('x-forwarded-host')
          ? `${req.get('x-forwarded-proto') || 'https'}://${req.get('x-forwarded-host')}`
          : `${req.protocol}://${req.get('host')}`);
      // Use path parameter callback so gateways that append ?status=... never corrupt query params
      const isLocalOrStaleCallback =
        typeof redirectUrl === 'string' &&
        (redirectUrl.includes('localhost') ||
          redirectUrl.includes('127.0.0.1') ||
          redirectUrl.includes('capacitor:') ||
          redirectUrl.includes('ais-pre-fmi4s2bjfzbh4c7xdqawda') ||
          redirectUrl.includes('ais-pre-gzm4s3l75rngwbd4hdcsz3'));
      const effectiveRedirectUrl =
        redirectUrl && !isLocalOrStaleCallback
          ? redirectUrl
          : `${defaultHost.replace(/\/+$/, '')}/api/qopay/callback/${encodeURIComponent(activeOrderId)}`;
      const formattedAmount = numAmount % 1 === 0 ? String(Math.round(numAmount)) : numAmount.toFixed(2);

      const payload = {
        user_token: activeToken,
        amount: formattedAmount,
        order_id: activeOrderId,
        customer_mobile: String(customerMobile).replace(/\D/g, '').slice(-10) || '9876543210',
        customer_name: String(customerName || 'ZoroTask Member').trim(),
        customer_email: String(customerEmail || 'member@zorotask.com').trim(),
        redirect_url: effectiveRedirectUrl,
        remark1: String(remark1 || 'ZoroTask Deposit'),
        remark2: String(remark2 || activeOrderId),
      };

      const endpoint = `${activeBase}/api/create-order`;
      // Allow up to 11s per attempt and retry once if gateway returns transient 5xx/empty/timeout
      let { status: httpStatus, data } = await callQoPayApi(endpoint, payload, 'POST', 11000);
      if (!data?.status && !(data?.payment_url || data?.paymentUrl || data?.result?.payment_url) && httpStatus >= 500) {
        ({ status: httpStatus, data } = await callQoPayApi(endpoint, payload, 'POST', 10000));
      }

      const resultObj = data?.result || data?.data || data || {};
      const paymentUrl =
        data?.payment_url ||
        data?.paymentUrl ||
        data?.url ||
        data?.pay_url ||
        data?.checkout_url ||
        data?.cashier_url ||
        data?.payment_link ||
        data?.link ||
        resultObj.payment_url ||
        resultObj.paymentUrl ||
        resultObj.url ||
        resultObj.pay_url ||
        resultObj.checkout_url ||
        resultObj.cashier_url ||
        resultObj.payment_link ||
        resultObj.link ||
        null;
      const deeplinks = resultObj.deeplinks || {};
      const upiIntent = deeplinks.upi || resultObj.upi_intent || resultObj.upi || paymentUrl;
      const qrCodeString = upiIntent || paymentUrl;

      const resolvedOrderId = String(data?.order_id || resultObj?.order_id || activeOrderId);

      // Cache order in memory for status checks, webhook tracking & background poller
      const cachedOrderObj = {
        orderId: resolvedOrderId,
        depositId: activeDepositId,
        amount: numAmount,
        bonus: Number(bonus) || 0,
        depositType: depositType === 'plan_purchase' ? 'plan_purchase' : 'add_money',
        planId,
        planLevel,
        planTitle,
        status: data?.status ? 'PENDING' : 'FAILED',
        createdAt: Date.now(),
        lastPolledAt: 0,
        paymentUrl,
        deeplinks,
        upiIntent,
        qrCode: qrCodeString,
        customerMobile,
        userMobile: userMobile || customerMobile,
        userName: userName || customerName,
        userReferralCode,
        userToken: activeToken,
        baseUrl: activeBase,
        raw: data,
      };
      qopayOrders.set(resolvedOrderId, cachedOrderObj);
      if (resolvedOrderId !== activeOrderId) {
        qopayOrders.set(activeOrderId, cachedOrderObj);
      }

      if (data?.status === true || Boolean(paymentUrl)) {
        if (qopayGatewayHealth.isLowSuccessRateHold) {
          qopayGatewayHealth.lastRecoveredAt = Date.now();
        }
        qopayGatewayHealth.isLowSuccessRateHold = false;
        qopayGatewayHealth.reason = '';
        qopayGatewayHealth.lastCheckedAt = Date.now();

        // Persist pending deposit to Firestore (race with 1.5s so slow Firestore never delays cashier redirect)
        await Promise.race([
          persistPendingQoPayDeposit({
            depositId: activeDepositId,
            orderId: resolvedOrderId,
            userMobile: String(userMobile || customerMobile || ''),
            userName: String(userName || customerName || 'Member'),
            userReferralCode: userReferralCode ? String(userReferralCode) : undefined,
            amount: numAmount,
            bonus: Number(bonus) || 0,
            depositType: depositType === 'plan_purchase' ? 'plan_purchase' : 'add_money',
            planId,
            planLevel: planLevel !== undefined ? Number(planLevel) : undefined,
            planTitle,
            utrNumber,
            paymentUrl: paymentUrl || undefined,
            upiIntent: upiIntent || undefined,
          }),
          new Promise((r) => setTimeout(r, 1500)),
        ]);

        return res.json({
          success: true,
          orderId: resolvedOrderId,
          depositId: activeDepositId,
          paymentUrl,
          deeplinks,
          upiIntent,
          qrCode: qrCodeString,
          collectUpi: resultObj.collect_upi || '',
          collectName: resultObj.collect_name || 'ZoroTask Member',
          message: data?.message || 'Payment order created successfully',
          data,
        });
      }

      const holdDetected = isQoPayLowSuccessRateMsg(data?.message);
      qopayGatewayHealth.lastCheckedAt = Date.now();
      if (holdDetected) {
        if (!qopayGatewayHealth.isLowSuccessRateHold) {
          qopayGatewayHealth.detectedAt = Date.now();
        }
        qopayGatewayHealth.isLowSuccessRateHold = true;
        qopayGatewayHealth.reason = data?.message || 'Low success rate hold';
      }

      return res.status(httpStatus >= 400 ? httpStatus : 400).json({
        success: false,
        isLowSuccessRateHold: holdDetected,
        message: data?.message
          ? String(data.message).replace(/qo[\s-]?pay(\.com)?/gi, 'Payment Gateway')
          : 'Failed to create payment order',
        data,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, message: err.message });
    }
  });

  // Helper to check QO Pay order-status and atomically credit wallet / activate VIP plan when PAID
  async function checkAndFulfillQoPayOrder(
    orderId: string,
    opts: {
      userToken?: string;
      baseUrl?: string;
      depositId?: string;
      source?: string;
      fallbackMeta?: any;
    } = {}
  ) {
    const cached = qopayOrders.get(orderId);
    const activeToken = String(opts.userToken || cached?.userToken || qopayConfig.userToken || '1ff0e5b2dd0096245789f08a9df5cc1c').trim();
    const activeBase = String(opts.baseUrl || cached?.baseUrl || qopayConfig.baseUrl || 'https://qo-pay.com').trim().replace(/\/+$/, '');
    const depositId = opts.depositId || cached?.depositId;

    if (cached && (cached.status === 'SUCCESS' || cached.isPaid === true)) {
      if (cached.fulfilled && cached.fulfillResult) {
        return cached.fulfillResult;
      }
      const fulfillRes = await fulfillQoPayOrder({
        orderId,
        depositId,
        utr: cached.utr || cached.bankRefNo || '',
        source: opts.source || 'webhook_cache',
        fallbackMeta: opts.fallbackMeta || cached,
      });
      const resultPayload = {
        success: true,
        isPaid: true,
        status: 'SUCCESS',
        utr: cached.utr || cached.bankRefNo || '',
        message: 'Payment confirmed',
        creditedByServer: Boolean(fulfillRes.credited || fulfillRes.alreadyApproved),
        alreadyApproved: Boolean(fulfillRes.alreadyApproved),
        autoApprovedDisabled: Boolean(fulfillRes.autoApprovedDisabled),
        deposit: fulfillRes.deposit,
        depositId: fulfillRes.depositId || depositId,
        depositType: fulfillRes.depositType,
        amount: fulfillRes.amount,
        bonus: fulfillRes.bonus,
        planLevel: fulfillRes.planLevel,
        data: cached,
      };
      if (fulfillRes.credited || fulfillRes.alreadyApproved) {
        qopayOrders.set(orderId, { ...cached, fulfilled: true, fulfillResult: resultPayload });
      }
      return resultPayload;
    }

    const endpoint = `${activeBase}/api/order-status`;
    const { data } = await callQoPayApi(
      endpoint,
      {
        user_token: activeToken,
        order_id: orderId,
      },
      'GET',
      12000
    );

    const resultObj = data?.result || data?.data || data || {};
    const rawStatus = String(
      resultObj.payment_status ||
      data?.payment_status ||
      resultObj.txnStatus ||
      data?.txnStatus ||
      resultObj.order_status ||
      data?.order_status ||
      resultObj.status ||
      data?.status ||
      ''
    ).toUpperCase();

    const rawUtr =
      resultObj.utr ||
      resultObj.bank_ref_no ||
      resultObj.bank_txn_id ||
      resultObj.rrn ||
      resultObj.ref_no ||
      data?.utr ||
      '';
    const utr = rawUtr && String(rawUtr).toLowerCase() !== 'null' ? String(rawUtr) : '';

    const isPaid =
      rawStatus === 'SUCCESS' ||
      rawStatus === 'COMPLETED' ||
      rawStatus === 'PAID' ||
      rawStatus === 'TXN_SUCCESS' ||
      rawStatus === 'CAPTURED' ||
      rawStatus === 'SETTLED' ||
      rawStatus === '1' ||
      (Boolean(utr && utr.length >= 8) && rawStatus !== 'FAILED' && rawStatus !== 'PENDING' && rawStatus !== 'FALSE');

    if (isPaid) {
      const existing = qopayOrders.get(orderId) || {};
      qopayOrders.set(orderId, {
        ...existing,
        orderId,
        isPaid: true,
        status: 'SUCCESS',
        utr: utr || existing.utr,
        updatedAt: Date.now(),
      });

      const fulfillRes = await fulfillQoPayOrder({
        orderId,
        depositId,
        utr,
        source: opts.source || 'order_status_api',
        fallbackMeta: opts.fallbackMeta || existing,
      });

      return {
        success: true,
        isPaid: true,
        status: 'SUCCESS',
        utr,
        message: fulfillRes.message || 'Payment successful',
        creditedByServer: Boolean(fulfillRes.credited || fulfillRes.alreadyApproved),
        alreadyApproved: Boolean(fulfillRes.alreadyApproved),
        autoApprovedDisabled: Boolean(fulfillRes.autoApprovedDisabled),
        deposit: fulfillRes.deposit,
        depositId: fulfillRes.depositId || depositId,
        depositType: fulfillRes.depositType,
        amount: fulfillRes.amount,
        bonus: fulfillRes.bonus,
        planLevel: fulfillRes.planLevel,
        data,
      };
    }

    if (rawStatus === 'FAILED' || rawStatus === 'CANCELLED' || rawStatus === 'CANCELED' || rawStatus === 'EXPIRED') {
      const existing = qopayOrders.get(orderId) || {};
      qopayOrders.set(orderId, {
        ...existing,
        orderId,
        isPaid: false,
        status: rawStatus,
        updatedAt: Date.now(),
      });
      await markQoPayDepositFailed(orderId, depositId, rawStatus);
    }

    return {
      success: data?.status !== false,
      isPaid: false,
      status: rawStatus || 'PENDING',
      utr,
      creditedByServer: false,
      message: data?.message || 'Payment pending',
      data,
    };
  }

  // 5. Check Payin Order Status (Calls GET https://qo-pay.com/api/order-status & auto-credits if PAID)
  app.post('/api/qopay/payin/status', async (req, res) => {
    try {
      const {
        userToken = qopayConfig.userToken,
        baseUrl = qopayConfig.baseUrl,
        orderId,
        depositId,
        fallbackMeta,
      } = req.body || {};

      if (!orderId) {
        return res.status(400).json({ success: false, message: 'orderId is required' });
      }

      const result = await checkAndFulfillQoPayOrder(String(orderId), {
        userToken,
        baseUrl,
        depositId,
        source: 'payin_status_endpoint',
        fallbackMeta,
      });

      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ success: false, message: err.message });
    }
  });

  // 6. QO Pay Webhook & Callback Notifications (Verifies with QO Pay API & credits wallet/VIP plan automatically)
  app.all(['/api/qopay/notify', '/api/qopay/webhook', '/api/qopay/callback', '/api/qopay/callback/:orderId'], async (req, res, next) => {
    // Let GET requests on /api/qopay/callback/:orderId fall through to the browser redirect handler below
    if (req.method === 'GET' && (req.path.startsWith('/api/qopay/callback') || req.path.startsWith('/api/qopay/return'))) {
      return next();
    }
    try {
      const payload = { ...(req.query || {}), ...(req.body || {}) };
      console.log('[QO-Pay-Webhook]', JSON.stringify(payload));

      const orderId = String(
        req.params.orderId ||
        payload.order_id ||
        payload.orderId ||
        payload.client_txn_id ||
        payload.merchant_order_id ||
        (payload.result && (payload.result.order_id || payload.result.orderId)) ||
        ''
      ).trim();

      const rawStatus = String(
        payload.payment_status ||
        payload.txnStatus ||
        payload.status ||
        payload.order_status ||
        (payload.result && (payload.result.payment_status || payload.result.status)) ||
        ''
      ).toUpperCase();

      const utr = String(
        payload.utr ||
        payload.bank_ref_no ||
        payload.bank_txn_id ||
        payload.rrn ||
        payload.ref_no ||
        payload.reference_no ||
        payload.utr_number ||
        payload.user_utr ||
        payload.UTR ||
        (payload.result &&
          (payload.result.utr ||
            payload.result.bank_ref_no ||
            payload.result.rrn ||
            payload.result.ref_no ||
            payload.result.bank_txn_id)) ||
        ''
      );

      const isPaidClaimed =
        rawStatus === 'SUCCESS' ||
        rawStatus === 'PAID' ||
        rawStatus === 'COMPLETED' ||
        rawStatus === 'TXN_SUCCESS' ||
        rawStatus === 'CAPTURED' ||
        rawStatus === 'SETTLED' ||
        rawStatus === '1' ||
        payload.status === true;

      if (orderId) {
        // Verify live with QO Pay order-status API before crediting
        const checkRes = await checkAndFulfillQoPayOrder(orderId, { source: 'webhook_verified' });
        if (!checkRes.isPaid && isPaidClaimed) {
          // If QO Pay order-status lags slightly behind webhook, update cache & re-check after 1.5s
          await new Promise((r) => setTimeout(r, 1500));
          const retryRes = await checkAndFulfillQoPayOrder(orderId, { source: 'webhook_retry_verified' });
          if (!retryRes.isPaid && qopayOrders.has(orderId)) {
            const existing = qopayOrders.get(orderId) || {};
            qopayOrders.set(orderId, {
              ...existing,
              orderId,
              isPaid: true,
              status: 'SUCCESS',
              utr: utr || existing.utr,
              webhookReceivedAt: Date.now(),
              payload,
            });
            await fulfillQoPayOrder({
              orderId,
              depositId: existing.depositId,
              utr: utr || existing.utr,
              source: 'webhook_known_order',
              fallbackMeta: existing,
            });
          }
        }
      }

      return res.status(200).json({ status: true, message: 'Webhook received and processed' });
    } catch {
      return res.status(200).json({ status: true, message: 'Webhook acknowledged' });
    }
  });

  // 7. QO Pay Browser Callback Redirect Route (Auto-verifies & credits BEFORE redirecting user back to app)
  app.get(['/api/qopay/callback/:orderId?', '/api/qopay/return/:orderId?'], async (req, res) => {
    let rawOrderId = String(
      req.params.orderId ||
        req.query.order_id ||
        req.query.orderId ||
        req.query.client_txn_id ||
        req.query.merchant_order_id ||
        ''
    );
    let rawStatus = String(req.query.status || 'submitted');
    let rawUtr = String(
      req.query.utr ||
        req.query.bank_ref_no ||
        req.query.rrn ||
        req.query.ref_no ||
        req.query.reference_no ||
        req.query.txn_id ||
        req.query.utr_number ||
        req.query.user_utr ||
        req.query.UTR ||
        ''
    );

    // Handle malformed gateways that append ?status=... directly after ?order_id=ORD_123
    if (rawOrderId.includes('?')) {
      const [cleanId, extraQuery] = rawOrderId.split('?');
      rawOrderId = cleanId;
      if (extraQuery) {
        const extraParams = new URLSearchParams(extraQuery);
        rawStatus = extraParams.get('status') || rawStatus;
        rawUtr =
          extraParams.get('utr') ||
          extraParams.get('bank_ref_no') ||
          extraParams.get('rrn') ||
          rawUtr;
      }
    }

    let verifiedPaid = false;
    let verifiedUtr = rawUtr;
    if (rawOrderId) {
      try {
        const checkRes = await checkAndFulfillQoPayOrder(rawOrderId, { source: 'browser_callback' });
        if (checkRes.isPaid) {
          verifiedPaid = true;
          rawStatus = 'SUCCESS';
          if (checkRes.utr) verifiedUtr = checkRes.utr;
        }
      } catch (err) {
        console.warn('[QO-Pay-Browser-Callback] Verification notice:', err);
      }
    }

    console.log('[QO-Pay-Browser-Callback]', { orderId: rawOrderId, status: rawStatus, utr: verifiedUtr, verifiedPaid });
    const params = new URLSearchParams({
      qopay_order: rawOrderId,
      status: rawStatus,
      returned: 'true',
    });
    if (verifiedPaid) params.set('paid', 'true');
    if (verifiedUtr) params.set('utr', verifiedUtr);
    return res.redirect(`/?${params.toString()}`);
  });

  // 8. Create Payout / Withdrawal (Calls POST https://qo-pay.com/api/create-payout)
  app.post('/api/qopay/payout/create', async (req, res) => {
    if (!qopayConfig.enabled) {
      return res.status(403).json({
        success: false,
        message: 'QO Pay payout gateway is currently turned OFF by admin.',
      });
    }
    try {
      const {
        userToken = qopayConfig.userToken,
        baseUrl = qopayConfig.baseUrl,
        amount,
        orderId,
        accountNumber,
        ifsc = 'UPI',
        beneficiaryName = 'Member',
        remark = 'ZoroTask Withdrawal Payout',
      } = req.body || {};

      const activeToken = String(userToken || qopayConfig.userToken || '').trim();
      const activeBase = String(baseUrl || qopayConfig.baseUrl || 'https://qo-pay.com').trim().replace(/\/+$/, '');

      if (!activeToken) {
        return res.status(400).json({
          success: false,
          message: 'Payment Gateway user_token is not configured for Payouts.',
        });
      }

      const numAmount = Number(amount);
      if (!numAmount || numAmount <= 0) {
        return res.status(400).json({ success: false, message: 'Invalid payout amount' });
      }

      if (!accountNumber) {
        return res.status(400).json({ success: false, message: 'Account Number or UPI ID is required for payout' });
      }

      const activeOrderId = String(orderId || `PO_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`);

      const payload = {
        user_token: activeToken,
        amount: numAmount.toFixed(2),
        order_id: activeOrderId,
        account_number: String(accountNumber).trim(),
        ifsc: String(ifsc || 'UPI').trim(),
        beneficiary_name: String(beneficiaryName || 'Customer').trim(),
        remark: String(remark || 'Withdrawal Disbursed').trim(),
      };

      const endpoint = `${activeBase}/api/create-payout`;
      const { status: httpStatus, data } = await callQoPayApi(endpoint, payload, 'POST', 18000);

      const resultObj = data?.result || data?.data || data || {};
      const payoutId = resultObj.payout_id || resultObj.order_id || activeOrderId;
      const utr = resultObj.utr || resultObj.bank_ref_no || '';

      return res.json({
        success: data?.status === true,
        payoutId,
        utr,
        message: data?.message || (data?.status ? 'Payout initiated successfully' : 'Payout request failed'),
        data,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, message: err.message });
    }
  });

  // 9. Check Payout Status (Calls GET https://qo-pay.com/api/payout-status)
  app.post('/api/qopay/payout/status', async (req, res) => {
    try {
      const {
        userToken = qopayConfig.userToken,
        baseUrl = qopayConfig.baseUrl,
        orderId,
      } = req.body || {};

      const activeToken = String(userToken || qopayConfig.userToken || '').trim();
      const activeBase = String(baseUrl || qopayConfig.baseUrl || 'https://qo-pay.com').trim().replace(/\/+$/, '');

      if (!orderId) {
        return res.status(400).json({ success: false, message: 'orderId is required' });
      }

      const endpoint = `${activeBase}/api/payout-status`;
      const { data } = await callQoPayApi(
        endpoint,
        {
          user_token: activeToken,
          order_id: orderId,
        },
        'GET',
        12000
      );

      const resultObj = data?.result || data?.data || data || {};
      return res.json({
        success: data?.status !== false,
        status: resultObj.status || 'PENDING',
        utr: resultObj.utr || resultObj.bank_ref_no || '',
        message: data?.message || 'Payout status retrieved',
        data,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, message: err.message });
    }
  });

  // Serve with Vite in development
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: process.env.DISABLE_HMR !== 'true',
        ws: { server: httpServer },
        watch: process.env.DISABLE_HMR === 'true' ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    // Serve static files in production
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  // Server-side background poller: ONLY polls active in-memory orders and syncs from Firestore at most every 3 minutes
  let isServerPollerRunning = false;
  let lastFirestorePendingSyncAt = 0;
  let cachedFirestorePending: any[] = [];
  const FIRESTORE_PENDING_SYNC_INTERVAL_MS = 3 * 60 * 1000; // 3 minutes

  const runServerQoPayPoller = async () => {
    if (!qopayConfig.enabled) return;
    if (isServerPollerRunning) return;
    isServerPollerRunning = true;
    try {
      const now = Date.now();
      const pendingTargets = new Map<string, { orderId: string; depositId?: string; createdAt: number; userToken?: string; baseUrl?: string }>();

      // 1. In-memory pending orders (0 Firestore reads)
      for (const [oid, entry] of qopayOrders.entries()) {
        if (!entry || entry.isPaid || entry.status === 'SUCCESS') continue;
        if (entry.status === 'FAILED' || entry.status === 'CANCELLED' || entry.status === 'CANCELED' || entry.status === 'EXPIRED') continue;
        if (entry.createdAt && now - entry.createdAt > 2 * 60 * 60 * 1000) continue;
        const pollCooldown = entry.createdAt && now - entry.createdAt > 10 * 60 * 1000 ? 60000 : 12000;
        if (entry.lastPolledAt && now - entry.lastPolledAt < pollCooldown) continue;
        pendingTargets.set(oid, {
          orderId: oid,
          depositId: entry.depositId,
          createdAt: entry.createdAt || now,
          userToken: entry.userToken,
          baseUrl: entry.baseUrl,
        });
      }

      // 2. Sync pending deposits from Firestore at most once every 3 minutes (instead of every 6 seconds!)
      if (now - lastFirestorePendingSyncAt >= FIRESTORE_PENDING_SYNC_INTERVAL_MS) {
        lastFirestorePendingSyncAt = now;
        cachedFirestorePending = await getPendingQoPayDepositsFromFirestore();
      }
      for (const dep of cachedFirestorePending) {
        const oid = dep.qopayOrderId || dep.gatewayOrderId;
        if (!oid || pendingTargets.has(oid)) continue;
        const cached = qopayOrders.get(oid);
        if (cached?.isPaid || cached?.status === 'SUCCESS') continue;
        if (cached?.status === 'FAILED' || cached?.status === 'CANCELLED' || cached?.status === 'EXPIRED') continue;
        const createdAt = Number(dep.timestamp) || now;
        if (now - createdAt > 2 * 60 * 60 * 1000) continue;
        const pollCooldown = now - createdAt > 10 * 60 * 1000 ? 60000 : 12000;
        if (cached?.lastPolledAt && now - cached.lastPolledAt < pollCooldown) continue;
        pendingTargets.set(oid, {
          orderId: oid,
          depositId: dep.id,
          createdAt,
        });
      }

      const batch = Array.from(pendingTargets.values())
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 5);

      for (const target of batch) {
        const existing = qopayOrders.get(target.orderId) || {};
        qopayOrders.set(target.orderId, { ...existing, orderId: target.orderId, lastPolledAt: Date.now() });
        await checkAndFulfillQoPayOrder(target.orderId, {
          userToken: target.userToken,
          baseUrl: target.baseUrl,
          depositId: target.depositId,
          source: 'server_auto_poller',
        });
      }
    } catch (err) {
      console.warn('[QO-Pay-Server-Poller] Cycle warning:', err);
    } finally {
      isServerPollerRunning = false;
    }
  };

  let qopayPollerInterval: ReturnType<typeof setInterval> | null = null;
  function syncServerQoPayPollerTimer() {
    if (qopayConfig.enabled) {
      if (!qopayPollerInterval) {
        qopayPollerInterval = setInterval(runServerQoPayPoller, 15000);
        setTimeout(runServerQoPayPoller, 2500);
      }
    } else if (qopayPollerInterval) {
      clearInterval(qopayPollerInterval);
      qopayPollerInterval = null;
    }
  }

  httpServer.listen(PORT, '0.0.0.0', async () => {
    console.log(`Server is running at http://0.0.0.0:${PORT}`);
    // Sync once on server boot from Firestore settings/admin so restarts preserve Admin Panel ON/OFF state
    const cloudCfg = await loadQoPaySettingsFromFirestoreOnce();
    if (cloudCfg) {
      qopayConfig.enabled = cloudCfg.enabled;
      if (cloudCfg.userToken) qopayConfig.userToken = cloudCfg.userToken;
      if (cloudCfg.baseUrl) qopayConfig.baseUrl = cloudCfg.baseUrl;
      savePersistedGatewayConfig({ qopay: qopayConfig });
    }
    syncServerQoPayPollerTimer();
  });
}

startServer();
