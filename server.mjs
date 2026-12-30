import { createHash, createHmac, pbkdf2, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { MongoClient } from "mongodb";
import nodemailer from "nodemailer";
import { createRealtime } from "./realtime.mjs";
import { calculateRiderPayoutPaise, validDeliveryDistance } from "./payout.mjs";
import { buildDailyReport, createDailyReportScheduler, getReportCatchUpRanges } from "./reports.mjs";
import { createFcmService } from "./fcm.mjs";

const appDirectory = dirname(fileURLToPath(import.meta.url));
const passwordHash = promisify(pbkdf2);
const passwordIterations = 600_000;
const otpLifetimeSeconds = 5 * 60;
const otpMinimumIntervalSeconds = 60;
const otpHourlyLimit = 5;
const otpAttemptLimit = 5;
const sessionLifetimeSeconds = 60 * 60 * 24 * 7;
const cookieName = "achapot_session";
const port = Number(process.env.PORT || 4170);
let realtime = null;
let appPublicUrl = null;
const publicUrlSetting = process.env.APP_PUBLIC_URL?.trim() || process.env.RENDER_EXTERNAL_URL?.trim();
if (publicUrlSetting) {
  try {
    appPublicUrl = new URL(publicUrlSetting);
  } catch {
    throw new Error("APP_PUBLIC_URL or RENDER_EXTERNAL_URL must be a valid HTTPS URL.");
  }
  if (
    appPublicUrl.protocol !== "https:"
    || appPublicUrl.username
    || appPublicUrl.password
    || appPublicUrl.pathname !== "/"
    || appPublicUrl.search
    || appPublicUrl.hash
  ) {
    throw new Error("APP_PUBLIC_URL or RENDER_EXTERNAL_URL must be an HTTPS origin without a path or credentials.");
  }
}
const localOrigin = `http://localhost:${port}`;
const localIpOrigin = `http://127.0.0.1:${port}`;
const allowedHosts = new Set([
  `127.0.0.1:${port}`,
  `localhost:${port}`,
  ...(appPublicUrl ? [appPublicUrl.host.toLowerCase()] : [])
]);
const additionalOrigins = (process.env.CORS_ORIGIN || "")
  .split(",")
  .map(origin => origin.trim())
  .filter(Boolean);
const allowedOrigins = new Set([
  localIpOrigin,
  localOrigin,
  ...(appPublicUrl ? [appPublicUrl.origin] : []),
  ...additionalOrigins
]);
const otpPepperSetting = process.env.OTP_PEPPER || "";
const decodedOtpPepper = Buffer.from(otpPepperSetting, "base64url");
const otpPepper = decodedOtpPepper.length >= 32
  ? decodedOtpPepper
  : createHash("sha256").update(otpPepperSetting).digest();
const merchantUpiVpa = (process.env.UPI_MERCHANT_VPA || "raninarubam621@oksbi").trim();
const dailyReportConfig = {
  recipient: process.env.REPORT_EMAIL?.trim() || "",
  timeZone: process.env.REPORT_TIMEZONE || "Asia/Kolkata",
  hour: Number(process.env.REPORT_HOUR || 22),
  minute: Number(process.env.REPORT_MINUTE || 0)
};
const dailyReportEnabled = process.env.DAILY_REPORT_ENABLED !== "false" && Boolean(dailyReportConfig.recipient);
const orderableDishes = new Map([
  [1, { name: "Chicken Biryani", restaurantName: "Mellow", pricePaise: 24900 }],
  [2, { name: "Butter Chicken", restaurantName: "Mellow", pricePaise: 29900 }],
  [3, { name: "Chilli Chicken", restaurantName: "Mellow", pricePaise: 22900 }],
  [4, { name: "Chicken Fried Rice", restaurantName: "Mellow", pricePaise: 19900 }],
  [5, { name: "Barbecued Pork Ribs", restaurantName: "Mellow", pricePaise: 39900 }],
  [6, { name: "Chicken and Corn Soup", restaurantName: "Mellow", pricePaise: 14900 }],
  [7, { name: "Garlic Cheese Bread", restaurantName: "Laziz Pizza", pricePaise: 14900 }],
  [8, { name: "Peri Peri French Fries", restaurantName: "Laziz Pizza", pricePaise: 12900 }],
  [9, { name: "Chicken Nuggets", restaurantName: "Laziz Pizza", pricePaise: 16900 }]
]);
const knownRestaurantNames = [...new Set(
  [...orderableDishes.values()].map(dish => dish.restaurantName)
)];
const pwaIconFiles = new Map([
  ["/achapot-icon-192.png", "achapot-icon-192.png"],
  ["/achapot-icon-512.png", "achapot-icon-512.png"]
]);

const mongoUri = process.env.MONGODB_URI?.trim() || "";
if (!mongoUri) {
  throw new Error("MONGODB_URI is missing. Add your MongoDB Atlas connection string to the environment.");
}
if (!Number.isInteger(port) || port < 1024 || port > 65535) {
  throw new Error("PORT must be a valid unprivileged TCP port.");
}
if (!otpPepperSetting || (otpPepperSetting.length < 32 && !process.env.RENDER_EXTERNAL_URL) || otpPepper.length < 32) {
  throw new Error("OTP_PEPPER is missing or too short. Use at least 32 characters locally or let Render generate it.");
}
if (!/^[A-Za-z0-9._-]{2,64}@[A-Za-z0-9.-]{2,64}$/.test(merchantUpiVpa)) {
  throw new Error("UPI_MERCHANT_VPA must be a valid merchant UPI address.");
}
if (!Number.isInteger(dailyReportConfig.hour) || dailyReportConfig.hour < 0 || dailyReportConfig.hour > 23
  || !Number.isInteger(dailyReportConfig.minute) || dailyReportConfig.minute < 0 || dailyReportConfig.minute > 59) {
  throw new Error("REPORT_HOUR and REPORT_MINUTE must define a valid daily report time.");
}
try {
  new Intl.DateTimeFormat("en-US", { timeZone: dailyReportConfig.timeZone }).format();
} catch {
  throw new Error("REPORT_TIMEZONE must be a valid IANA timezone.");
}
if (process.env.DAILY_REPORT_ENABLED !== "false" && !dailyReportConfig.recipient) {
  console.warn("Daily reports disabled: REPORT_EMAIL is not set.");
}
if (dailyReportConfig.recipient && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(dailyReportConfig.recipient)) {
  throw new Error("REPORT_EMAIL must be a valid email address.");
}

const mongoClient = new MongoClient(mongoUri, {
  maxPoolSize: 5,
  serverSelectionTimeoutMS: 5000
});
await mongoClient.connect();
const database = mongoClient.db(process.env.MONGODB_DATABASE || "achapot");
const accounts = database.collection("accounts");
const authEvents = database.collection("auth_events");
const authSessions = database.collection("auth_sessions");
const otpChallenges = database.collection("otp_challenges");
const customerOrders = database.collection("customer_orders");
const dailyReports = database.collection("daily_reports");
const deviceTokens = database.collection("device_tokens");

await Promise.all([
  accounts.createIndex({ id: 1 }, { unique: true }),
  accounts.createIndex({ role: 1, email: 1 }, { unique: true }),
  accounts.createIndex({ role: 1, phone: 1 }, { unique: true }),
  authSessions.createIndex({ token_hash: 1 }, { unique: true }),
  authSessions.createIndex({ expires_at: 1 }),
  authEvents.createIndex({ occurred_at: -1 }),
  authEvents.createIndex({ account_id: 1 }),
  otpChallenges.createIndex({ id: 1 }, { unique: true }),
  otpChallenges.createIndex({ role: 1, phone: 1, created_at: -1 }),
  otpChallenges.createIndex({ expires_at: 1 }),
  customerOrders.createIndex({ id: 1 }, { unique: true }),
  customerOrders.createIndex({ account_id: 1, created_at: -1 }),
  customerOrders.createIndex({ rider_id: 1, status: 1 }),
  customerOrders.createIndex({ restaurant_name: 1, created_at: -1 }),
  customerOrders.createIndex({ status: 1, created_at: -1 }),
  customerOrders.createIndex({ updated_at: 1, status: 1 }),
  dailyReports.createIndex({ report_key: 1 }, { unique: true }),
  deviceTokens.createIndex({ token: 1 }, { unique: true }),
  deviceTokens.createIndex({ account_id: 1 }),
  deviceTokens.createIndex({ role: 1, restaurant_name: 1 })
]);
const fcm = createFcmService({ deviceTokens, accounts });
if (fcm.enabled) {
  console.log("FCM push notifications enabled: FIREBASE_SERVICE_ACCOUNT_JSON loaded.");
} else {
  console.warn("FCM push notifications disabled: set FIREBASE_SERVICE_ACCOUNT_JSON in the environment to enable them.");
}
await authSessions.deleteMany({ expires_at: { $lt: new Date() } });
await otpChallenges.deleteMany({ created_at: { $lt: new Date(Date.now() - 24 * 60 * 60 * 1000) } });

const dummySalt = randomBytes(16);
const dummyHash = await passwordHash("not-a-real-password", dummySalt, passwordIterations, 32, "sha256");

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function setSecurityHeaders(response) {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("X-Frame-Options", "DENY");
  response.setHeader("Cache-Control", "no-store");
}

function sendJson(response, status, value, extraHeaders = {}) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    ...extraHeaders
  });
  response.end(JSON.stringify(value));
}

function sendError(response, status, message) {
  sendJson(response, status, { error: message });
}

function parseCookie(request, name) {
  const cookieHeader = request.headers.cookie || "";
  for (const part of cookieHeader.split(";")) {
    const [key, ...valueParts] = part.trim().split("=");
    if (key === name) return valueParts.join("=");
  }
  return "";
}

function getSessionToken(request) {
  const authorization = request.headers.authorization || "";
  const [scheme, token] = authorization.split(" ");
  if (scheme?.toLowerCase() === "bearer" && token) return token;
  return parseCookie(request, cookieName);
}

function hashSessionToken(token) {
  return createHash("sha256").update(token).digest("base64url");
}

function setSessionCookie(response, token) {
  const secureAttribute = appPublicUrl ? "; Secure" : "";
  response.setHeader("Set-Cookie", `${cookieName}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${sessionLifetimeSeconds}${secureAttribute}`);
}

function clearSessionCookie(response) {
  const secureAttribute = appPublicUrl ? "; Secure" : "";
  response.setHeader("Set-Cookie", `${cookieName}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secureAttribute}`);
}

function validateRole(role) {
  if (!["customer", "rider", "restaurant"].includes(role)) {
    throw new HttpError(400, "Choose customer, delivery rider, or restaurant.");
  }
  return role;
}

function isEmail(value) {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function isE164Phone(value) {
  return /^\+[1-9]\d{1,14}$/.test(value);
}

function validateOtpPurpose(purpose) {
  if (purpose !== "signup" && purpose !== "login") {
    throw new HttpError(400, "Choose signup or login for the OTP purpose.");
  }
  return purpose;
}

function hashOtp(challengeId, code) {
  return createHmac("sha256", otpPepper).update(`${challengeId}:${code}`).digest();
}

function parseSenderAddress(fromHeader) {
  const match = String(fromHeader || "").match(/^\s*(?:"?([^"<]*?)"?\s*)?<([^>]+)>\s*$/);
  if (match) return { name: match[1].trim() || "ACHAPOT", email: match[2].trim() };
  return { name: "ACHAPOT", email: String(fromHeader || "").trim() };
}

function getSmtpConfiguration() {
  const brevoApiKey = process.env.BREVO_API_KEY?.trim() || "";
  const from = process.env.SMTP_FROM?.trim() || "";
  if (brevoApiKey && from) {
    return { mode: "brevo-api", apiKey: brevoApiKey, from };
  }
  const host = process.env.SMTP_HOST?.trim();
  const port = Number(process.env.SMTP_PORT || 587);
  const smtpUser = process.env.SMTP_USER?.trim() || "";
  const smtpPassword = process.env.SMTP_PASSWORD || process.env.SMTP_PASS || "";
  const secureSetting = process.env.SMTP_SECURE;
  const missing = [];
  if (!host) missing.push("SMTP_HOST");
  if (!from) missing.push("SMTP_FROM");
  if (!Number.isInteger(port) || port < 1 || port > 65535) missing.push("SMTP_PORT");
  if (Boolean(smtpUser) !== Boolean(smtpPassword)) missing.push(smtpUser ? "SMTP_PASSWORD/SMTP_PASS" : "SMTP_USER");
  if (missing.length) {
    console.error("SMTP configuration incomplete. Check env vars:", missing.join(", "));
    throw new HttpError(503, "Email delivery is not configured. Add SMTP settings and restart the service.");
  }
  if (secureSetting !== undefined && secureSetting !== "true" && secureSetting !== "false") {
    throw new HttpError(503, "Email delivery settings are invalid. Check SMTP_SECURE and restart the service.");
  }
  return {
    host,
    port,
    secure: secureSetting ? secureSetting === "true" : port === 465,
    from,
    auth: smtpUser ? { user: smtpUser, pass: smtpPassword } : undefined
  };
}

async function sendSignupOtpEmail(configuration, recipient, code) {
  const subject = "Your ACHAPOT verification code";
  const text = `Your ACHAPOT verification code is ${code}. It expires in 5 minutes. If you did not request this code, you can ignore this email.`;
  const html = `<p>Your ACHAPOT verification code is <strong style="font-size:20px;letter-spacing:4px;">${code}</strong>.</p><p>It expires in 5 minutes. If you did not request this code, you can ignore this email.</p>`;

  if (configuration.mode === "brevo-api") {
    try {
      const response = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
          "api-key": configuration.apiKey,
          "Content-Type": "application/json",
          "Accept": "application/json"
        },
        body: JSON.stringify({
          sender: parseSenderAddress(configuration.from),
          to: [{ email: recipient }],
          subject,
          textContent: text,
          htmlContent: html
        }),
        signal: AbortSignal.timeout(12_000)
      });
      if (!response.ok) {
        const bodyText = await response.text().catch(() => "");
        console.error(`OTP Brevo API delivery failed: status=${response.status} detail=${bodyText.slice(0, 200)}`);
        throw new HttpError(502, "Could not send the verification email via Brevo API. Check BREVO_API_KEY and SMTP_FROM.");
      }
      return;
    } catch (error) {
      if (error instanceof HttpError) throw error;
      console.error("OTP Brevo API request error:", error?.code || error?.name || "unknown", String(error?.message || "").slice(0, 200));
      throw new HttpError(502, "Could not reach Brevo email service. Please try again.");
    }
  }

  const transporter = nodemailer.createTransport({
    ...configuration,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 12_000
  });
  try {
    await transporter.sendMail({
      from: configuration.from,
      to: recipient,
      subject,
      text,
      html
    });
  } catch (error) {
    const safeMessage = String(error?.message || "")
      .replace(configuration.auth?.pass || "__NO_PASS__", "[REDACTED]")
      .slice(0, 240);
    console.error(
      `OTP email delivery failed: code=${error?.code || "none"} responseCode=${error?.responseCode || "none"} command=${error?.command || "none"} message=${safeMessage}`
    );
    throw new HttpError(502, "Could not send the verification email. Check the SMTP settings and try again.");
  } finally {
    transporter.close();
  }
}

function readString(value, label, maxLength) {
  if (typeof value !== "string") throw new HttpError(400, `Enter a valid ${label}.`);
  const result = value.trim();
  if (!result || result.length > maxLength) throw new HttpError(400, `Enter a valid ${label}.`);
  return result;
}

function readOptionalString(value, label, maxLength) {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string" || value.length > maxLength) throw new HttpError(400, `Enter a valid ${label}.`);
  return value.trim();
}

async function readJson(request) {
  if ((request.headers["content-type"] || "").split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new HttpError(415, "Send this request as JSON.");
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 16 * 1024) throw new HttpError(413, "The request is too large.");
    chunks.push(chunk);
  }
  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "The request data is invalid.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError(400, "The request data is invalid.");
  }
  return body;
}

function userFromDocument(document) {
  return {
    id: document.id,
    name: document.name,
    email: document.email,
    phone: document.phone,
    role: document.role,
    restaurant_name: document.restaurant_name || null,
    upi_id: document.role === "rider" ? document.upi_id || null : null
  };
}

function orderJson(order) {
  const {_id, payment, ...value} = order;
  return value;
}

function riderPayoutJson(order) {
  const hasDistance = typeof order.delivery_distance_m === "number"
    && Number.isFinite(order.delivery_distance_m)
    && order.delivery_distance_m >= 0;
  const distance = hasDistance ? order.delivery_distance_m : null;
  const delivered = order.status === "DELIVERED";
  const storedPayout = typeof order.rider_payout_paise === "number"
    && Number.isFinite(order.rider_payout_paise)
    && order.rider_payout_paise >= 0;
  return {
    delivery_distance_m: distance,
    rider_payout_paise: delivered
      ? (storedPayout ? order.rider_payout_paise : calculateRiderPayoutPaise(distance || 0))
      : null,
    estimated_rider_payout_paise: !delivered && order.status !== "READY_FOR_PICKUP" && distance !== null
      ? calculateRiderPayoutPaise(distance)
      : null
  };
}

function riderOrderJson(order, riderId) {
  const value = {
    id: order.id,
    items: order.items,
    subtotal_paise: order.subtotal_paise,
    delivery_fee_paise: order.delivery_fee_paise,
    total_paise: order.total_paise,
    status: order.status,
    rider_id: order.rider_id,
    restaurant_name: order.restaurant_name,
    restaurant_names: order.restaurant_names,
    created_at: order.created_at,
    updated_at: order.updated_at
  };
  if (order.rider_id === riderId) {
    return {
      ...value,
      ...riderPayoutJson(order),
      customer_name: order.customer_name,
      customer_phone: order.customer_phone,
      delivery_address: order.delivery_address,
      delivery_details: order.delivery_details
    };
  }
  return value;
}

async function recordAuthEvent({ accountId = null, role, eventType, identifier, succeeded }) {
  await authEvents.insertOne({
    account_id: accountId,
    role,
    event_type: eventType,
    identifier,
    succeeded,
    occurred_at: new Date()
  });
}

async function createSession(accountId) {
  const token = randomBytes(32).toString("base64url");
  const tokenHash = hashSessionToken(token);
  const expiresAt = new Date(Date.now() + sessionLifetimeSeconds * 1000);
  await authSessions.deleteMany({ expires_at: { $lt: new Date() } });
  await authSessions.insertOne({
    token_hash: tokenHash,
    account_id: accountId,
    created_at: new Date(),
    expires_at: expiresAt
  });
  return token;
}

async function handleRegister(request, response) {
  const body = await readJson(request);
  const role = validateRole(body.role);
  const name = readString(body.name, "name", 100);
  const email = readString(body.email, "email", 254).toLowerCase();
  const phone = readString(body.phone, "phone number", 16);
  const password = typeof body.password === "string" ? body.password : "";
  const restaurantName = role === "restaurant"
    && body.restaurantName !== undefined
    && body.restaurantName !== null
    && body.restaurantName !== ""
    ? readString(body.restaurantName, "restaurant name", 100)
    : null;
  if (restaurantName && !knownRestaurantNames.includes(restaurantName)) {
    throw new HttpError(400, "Choose a restaurant from the ACHAPOT menu.");
  }
  if (!isEmail(email)) throw new HttpError(400, "Enter a valid email address.");
  if (!isE164Phone(phone)) throw new HttpError(400, "Enter a phone number in E.164 format.");
  if (password.length < 8 || Buffer.byteLength(password, "utf8") > 1024) {
    throw new HttpError(400, "Password must be at least 8 characters and no more than 1024 bytes.");
  }

  const otpChallengeId = readString(body.otpChallengeId, "verification challenge", 36);
  if (!/^[0-9a-f-]{36}$/i.test(otpChallengeId)) {
    throw new HttpError(400, "Verify your email before creating your account.");
  }
  const verification = await otpChallenges.findOne({
    id: otpChallengeId,
    role,
    purpose: "signup",
    phone,
    email,
    consumed_at: { $ne: null },
    registered_at: null,
    verified_at: { $gt: new Date(Date.now() - 10 * 60 * 1000) },
    expires_at: { $gt: new Date() }
  });
  if (!verification) {
    throw new HttpError(403, "Verify your email before creating your account.");
  }

  const id = randomUUID();
  const salt = randomBytes(16);
  const hash = await passwordHash(password, salt, passwordIterations, 32, "sha256");
  let accountCreated = false;
  try {
    await accounts.insertOne({
      id,
      role,
      name,
      email,
      phone,
      ...(restaurantName ? { restaurant_name: restaurantName } : {}),
      password_salt: salt.toString("base64url"),
      password_hash: hash.toString("base64url"),
      password_iterations: passwordIterations,
      created_at: new Date()
    });
    accountCreated = true;
    const user = userFromDocument({ id, role, name, email, phone, restaurant_name: restaurantName });
    await recordAuthEvent({ accountId: id, role, eventType: "signup", identifier: email, succeeded: true });
    const token = await createSession(id);
    await otpChallenges.updateOne(
      { id: otpChallengeId, registered_at: null },
      { $set: { registered_at: new Date() } }
    );
    setSessionCookie(response, token);
    sendJson(response, 201, { user, sessionToken: token });
  } catch (error) {
    if (accountCreated) {
      await authSessions.deleteMany({ account_id: id }).catch(() => {});
      await accounts.deleteOne({ id }).catch(() => {});
    }
    if (error?.code === 11000) {
      await authEvents.insertOne({
        account_id: null,
        role,
        event_type: "signup",
        identifier: email,
        succeeded: false,
        occurred_at: new Date()
      });
      throw new HttpError(409, "An account with that email or phone number already exists for this account type.");
    }
    throw error;
  }
}

async function handleLogin(request, response) {
  const body = await readJson(request);
  const role = validateRole(body.role);
  const identifier = readString(body.identifier, "email or phone number", 254);
  const password = typeof body.password === "string" ? body.password : "";
  if (Buffer.byteLength(password, "utf8") > 1024) {
    throw new HttpError(400, "The password is too long.");
  }

  const email = identifier.toLowerCase();
  const lookupByEmail = identifier.includes("@") && isEmail(email);
  const lookupByPhone = !identifier.includes("@") && isE164Phone(identifier);
  let account = null;
  if (lookupByEmail || lookupByPhone) {
    account = await accounts.findOne({
      role,
      [lookupByEmail ? "email" : "phone"]: lookupByEmail ? email : identifier
    });
  }

  const salt = account ? Buffer.from(account.password_salt, "base64url") : dummySalt;
  const iterations = account ? account.password_iterations : passwordIterations;
  const expectedHash = account ? Buffer.from(account.password_hash, "base64url") : dummyHash;
  const actualHash = await passwordHash(password, salt, iterations, expectedHash.length, "sha256");
  const passwordMatches = actualHash.length === expectedHash.length && timingSafeEqual(actualHash, expectedHash);
  const succeeded = Boolean(account && passwordMatches);

  if (!succeeded) {
    await recordAuthEvent({
      accountId: account?.id || null,
      role,
      eventType: "login",
      identifier,
      succeeded: false
    });
    throw new HttpError(401, "Account type, phone/email, or password is incorrect.");
  }

  await recordAuthEvent({ accountId: account.id, role, eventType: "login", identifier, succeeded: true });
  const token = await createSession(account.id);
  setSessionCookie(response, token);
  sendJson(response, 200, { user: userFromDocument(account), sessionToken: token });
}

async function handleLogout(request, response) {
  await readJson(request);
  const token = getSessionToken(request);
  if (token) {
    const tokenHash = hashSessionToken(token);
    const session = await authSessions.findOne({ token_hash: tokenHash });
    if (session) {
      await authSessions.deleteOne({ token_hash: tokenHash });
      const account = await accounts.findOne({ id: session.account_id });
      if (account) {
        await recordAuthEvent({
          accountId: account.id,
          role: account.role,
          eventType: "logout",
          identifier: account.email,
          succeeded: true
        });
      }
    }
  }
  clearSessionCookie(response);
  sendJson(response, 200, { ok: true });
}

async function getSessionAccount(request) {
  const token = getSessionToken(request);
  if (!token) return null;
  const session = await authSessions.findOne({
    token_hash: hashSessionToken(token),
    expires_at: { $gt: new Date() }
  });
  if (!session) return null;
  const account = await accounts.findOne({ id: session.account_id });
  return account ? userFromDocument(account) : null;
}

async function handleMe(request, response) {
  sendJson(response, 200, { user: await getSessionAccount(request) });
}

const ORDER_STATUS_ALIASES = {
  PENDING: "PLACED",
  PLACED: "PLACED",
  PREPARING: "PREPARING",
  READY: "READY_FOR_PICKUP",
  READY_FOR_PICKUP: "READY_FOR_PICKUP",
  PICKED_UP: "OUT_FOR_DELIVERY",
  OUT_FOR_DELIVERY: "OUT_FOR_DELIVERY",
  ARRIVED: "ARRIVED",
  DELIVERED: "DELIVERED"
};
const ORDER_TRANSITIONS = {
  PLACED: ["PREPARING"],
  PREPARING: ["READY_FOR_PICKUP"],
  READY_FOR_PICKUP: ["OUT_FOR_DELIVERY"],
  OUT_FOR_DELIVERY: ["ARRIVED", "DELIVERED"],
  ARRIVED: ["DELIVERED"],
  DELIVERED: []
};

function normalizeOrderStatus(value) {
  const key = String(value || "").trim().toUpperCase().replace(/[\s-]+/g, "_");
  return ORDER_STATUS_ALIASES[key] || null;
}

async function handleCustomerOrders(request, response) {
  const account = await getSessionAccount(request);
  if (!account) throw new HttpError(401, "Sign in to view your orders.");
  if (account.role !== "customer") throw new HttpError(403, "Customer access required.");
  const orders = await customerOrders.find({ account_id: account.id }).sort({ created_at: -1 }).toArray();
  sendJson(response, 200, { orders: orders.map(orderJson) });
}

async function handleRiderOrders(request, response) {
  const account = await getSessionAccount(request);
  if (!account) throw new HttpError(401, "Sign in to view rider orders.");
  if (account.role !== "rider") throw new HttpError(403, "Rider access required.");
  const orders = await customerOrders.find({
    $or: [
      { rider_id: account.id },
      { status: "READY_FOR_PICKUP", rider_id: null },
      { status: "READY_FOR_PICKUP", rider_id: { $exists: false } }
    ]
  }).sort({ created_at: -1 }).toArray();
  sendJson(response, 200, { orders: orders.map(order => riderOrderJson(order, account.id)) });
}

async function handleRestaurantOrders(request, response) {
  const account = await getSessionAccount(request);
  if (!account) throw new HttpError(401, "Sign in to view restaurant orders.");
  if (account.role !== "restaurant" || !account.restaurant_name) {
    throw new HttpError(403, "Restaurant access required.");
  }
  const orders = await customerOrders.find({
    restaurant_name: account.restaurant_name
  }).sort({ created_at: -1 }).toArray();
  sendJson(response, 200, { orders: orders.map(orderJson) });
}

async function handleRiderUpi(request, response) {
  const account = await getSessionAccount(request);
  if (!account) throw new HttpError(401, "Sign in to register a UPI ID.");
  if (account.role !== "rider") throw new HttpError(403, "Rider access required.");
  const body = await readJson(request);
  const upiId = readString(body.upiId, "UPI ID", 100).toLowerCase();
  if (!/^[A-Za-z0-9._-]{2,64}@[A-Za-z0-9.-]{2,64}$/.test(upiId)) {
    throw new HttpError(400, "Enter a valid UPI ID, for example name@bank.");
  }
  const result = await accounts.updateOne(
    { id: account.id, role: "rider" },
    { $set: { upi_id: upiId, upi_updated_at: new Date() } }
  );
  if (result.matchedCount !== 1) throw new HttpError(404, "Rider account not found.");
  const updated = await accounts.findOne({ id: account.id });
  sendJson(response, 200, { user: userFromDocument(updated) });
}

async function handleBindRestaurant(request, response) {
  const account = await getSessionAccount(request);
  if (!account) throw new HttpError(401, "Sign in to bind a restaurant.");
  if (account.role !== "restaurant") throw new HttpError(403, "Restaurant access required.");
  if (account.restaurant_name) throw new HttpError(409, "This account already has a restaurant.");
  const body = await readJson(request);
  const restaurantName = readString(body.restaurantName, "restaurant name", 100);
  if (!knownRestaurantNames.includes(restaurantName)) {
    throw new HttpError(400, "Choose a restaurant from the ACHAPOT menu.");
  }
  const result = await accounts.updateOne(
    { id: account.id, role: "restaurant", restaurant_name: null },
    { $set: { restaurant_name: restaurantName } }
  );
  if (result.matchedCount !== 1) {
    throw new HttpError(409, "This account already has a restaurant.");
  }
  const updated = await accounts.findOne({ id: account.id });
  await deviceTokens.updateMany(
    { account_id: account.id },
    { $set: { restaurant_name: restaurantName, updated_at: new Date() } }
  );
  sendJson(response, 200, { user: userFromDocument(updated) });
}

async function handleRegisterDeviceToken(request, response) {
  const account = await getSessionAccount(request);
  if (!account) throw new HttpError(401, "Sign in to register notifications.");
  const body = await readJson(request);
  const token = readString(body.token, "device token", 4096);
  const platform = body.platform === undefined ? "android" : readString(body.platform, "platform", 16).toLowerCase();
  if (!["android", "ios", "web"].includes(platform)) {
    throw new HttpError(400, "Unsupported device platform.");
  }
  const now = new Date();
  await deviceTokens.updateOne(
    { token },
    {
      $set: {
        token,
        account_id: account.id,
        role: account.role,
        restaurant_name: account.restaurant_name || null,
        platform,
        updated_at: now
      },
      $setOnInsert: { created_at: now }
    },
    { upsert: true }
  );
  sendJson(response, 200, { ok: true, pushEnabled: fcm.enabled });
}

async function handleUnregisterDeviceToken(request, response) {
  const account = await getSessionAccount(request);
  if (!account) throw new HttpError(401, "Sign in to manage notifications.");
  const body = await readJson(request);
  const token = readString(body.token, "device token", 4096);
  await deviceTokens.deleteOne({ token, account_id: account.id });
  sendJson(response, 200, { ok: true });
}

async function handleAcceptOrder(request, response, orderId) {
  const account = await getSessionAccount(request);
  if (!account) throw new HttpError(401, "Sign in to accept orders.");
  if (account.role !== "rider") throw new HttpError(403, "Rider access required.");
  const order = await customerOrders.findOne({ id: orderId });
  if (!order) throw new HttpError(404, "Order not found.");
  if (order.status !== "READY_FOR_PICKUP") throw new HttpError(409, "This order is not ready for pickup.");
  const result = await customerOrders.updateOne(
    {
      id: orderId,
      status: "READY_FOR_PICKUP",
      $or: [
        { rider_id: null },
        { rider_id: { $exists: false } },
        { rider_id: account.id }
      ]
    },
    { $set: { rider_id: account.id, updated_at: new Date() } }
  );
  if (result.matchedCount !== 1) {
    throw new HttpError(409, "Another rider has accepted this order or its status changed.");
  }
  const updated = await customerOrders.findOne({ id: orderId });
  realtime?.emitOrderUpdate(updated, "order_accepted");
  void fcm.notifyOrderEvent(updated, "order_accepted");
  sendJson(response, 200, { order: riderOrderJson(updated, account.id) });
}

async function handleOrderStatus(request, response, orderId) {
  const account = await getSessionAccount(request);
  if (!account) throw new HttpError(401, "Sign in to update orders.");
  const body = await readJson(request);
  const nextStatus = normalizeOrderStatus(body.status);
  if (!nextStatus) throw new HttpError(400, "Choose a valid order status.");
  const order = await customerOrders.findOne({ id: orderId });
  if (!order) throw new HttpError(404, "Order not found.");
  const currentStatus = normalizeOrderStatus(order.status);
  if (!currentStatus) throw new HttpError(409, "This order has an unsupported status.");

  if (account.role === "restaurant") {
    if (!["PREPARING", "READY_FOR_PICKUP"].includes(nextStatus)) {
      throw new HttpError(403, "Restaurants can set preparing or ready-for-pickup status.");
    }
    if (!account.restaurant_name || order.restaurant_name !== account.restaurant_name) {
      throw new HttpError(403, "This order belongs to another restaurant.");
    }
  } else if (account.role === "rider") {
    if (!["OUT_FOR_DELIVERY", "ARRIVED", "DELIVERED"].includes(nextStatus)) {
      throw new HttpError(403, "Riders can update pickup, arrival, and delivery status.");
    }
    if (order.rider_id !== account.id) throw new HttpError(403, "Accept this order before updating it.");
  } else {
    throw new HttpError(403, "You cannot update this order status.");
  }

  if (!ORDER_TRANSITIONS[currentStatus]?.includes(nextStatus)) {
    throw new HttpError(409, `Cannot change order status from ${currentStatus} to ${nextStatus}.`);
  }
  const now = new Date();
  const fields = { status: nextStatus, updated_at: now };
  if (nextStatus === "OUT_FOR_DELIVERY") {
    fields.picked_up_at = now;
    fields.delivery_started_at = now;
    fields.delivery_distance_m = 0;
    fields.rider_payout_paise = 0;
    fields.rider_location = null;
    fields.location_updated_at = null;
    realtime?.resetDeliveryTrack(orderId);
  }
  if (nextStatus === "ARRIVED") fields.arrived_at = now;
  if (nextStatus === "DELIVERED") {
    fields.delivered_at = now;
    if (account.role === "rider") {
      const trackedDistance = await realtime?.flushDeliveryTrack(orderId);
      const distance = trackedDistance ?? validDeliveryDistance(order.delivery_distance_m);
      fields.delivery_distance_m = distance;
      fields.rider_payout_paise = calculateRiderPayoutPaise(distance);
    }
  }
  const statusFilter = { id: orderId, status: order.status };
  if (nextStatus === "DELIVERED" && account.role === "rider") {
    const distance = fields.delivery_distance_m;
    statusFilter.$or = distance === 0
      ? [
          { delivery_distance_m: 0 },
          { delivery_distance_m: { $exists: false } },
          { delivery_distance_m: null }
        ]
      : [{ delivery_distance_m: distance }];
  }
  const result = await customerOrders.updateOne(
    statusFilter,
    { $set: fields }
  );
  if (result.matchedCount !== 1) {
    throw new HttpError(409, "The order changed. Refresh and try again.");
  }
  const updated = await customerOrders.findOne({ id: orderId });
  const eventName = nextStatus === "READY_FOR_PICKUP"
    ? "order_ready"
    : nextStatus === "ARRIVED"
      ? "rider_arrived"
      : nextStatus === "DELIVERED"
        ? "order_delivered"
        : "order_updated";
  realtime?.emitOrderUpdate(updated, eventName);
  void fcm.notifyOrderEvent(updated, eventName);
  sendJson(response, 200, {
    order: account.role === "rider" ? riderOrderJson(updated, account.id) : orderJson(updated)
  });
}

async function handleCreateOrder(request, response) {
  const body = await readJson(request);
  const name = readString(body.name, "customer name", 100);
  const phone = readString(body.phone, "customer phone number", 16);
  const address = readString(body.address, "delivery address", 500);
  if (!isE164Phone(phone)) throw new HttpError(400, "Enter a phone number in E.164 format.");
  if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > orderableDishes.size) {
    throw new HttpError(400, "Add valid menu items before placing your order.");
  }
  if (body.deliveryDetails === null || typeof body.deliveryDetails !== "object" || Array.isArray(body.deliveryDetails)) {
    throw new HttpError(400, "Enter valid delivery details.");
  }

  const quantities = new Map();
  for (const item of body.items) {
    if (!item || typeof item !== "object" || !Number.isInteger(item.id) || !Number.isInteger(item.quantity)) {
      throw new HttpError(400, "The order items are invalid.");
    }
    if (!orderableDishes.has(item.id) || item.quantity < 1 || item.quantity > 99) {
      throw new HttpError(400, "The order contains an unavailable item or quantity.");
    }
    quantities.set(item.id, (quantities.get(item.id) || 0) + item.quantity);
    if (quantities.get(item.id) > 99) throw new HttpError(400, "An item quantity cannot exceed 99.");
  }

  const lines = [...quantities.entries()].map(([id, quantity]) => {
    const dish = orderableDishes.get(id);
    return {
      id,
      name: dish.name,
      restaurantName: dish.restaurantName,
      quantity,
      unitPricePaise: dish.pricePaise,
      lineTotalPaise: dish.pricePaise * quantity
    };
  });
  const restaurantNames = [...new Set(lines.map(line => line.restaurantName))];
  if (restaurantNames.length !== 1) {
    throw new HttpError(400, "Place items from only one restaurant in each order.");
  }
  const subtotalPaise = lines.reduce((total, line) => total + line.lineTotalPaise, 0);
  const deliveryFeePaise = subtotalPaise ? 3900 : 0;
  const totalPaise = subtotalPaise + deliveryFeePaise;
  const rawDetails = body.deliveryDetails;
  const readCoordinate = (value, label, minimum, maximum) => {
    if (value === null || value === undefined) return null;
    if (typeof value !== "number" || !Number.isFinite(value) || value < minimum || value > maximum) {
      throw new HttpError(400, `Enter a valid delivery ${label}.`);
    }
    return value;
  };
  const deliveryDetails = {
    houseFlat: readOptionalString(rawDetails.houseFlat, "house or flat number", 100),
    floorNumber: readOptionalString(rawDetails.floorNumber, "floor number", 50),
    buildingStreet: readOptionalString(rawDetails.buildingStreet, "building or street", 200),
    areaLocality: readOptionalString(rawDetails.areaLocality, "area or locality", 200),
    landmark: readOptionalString(rawDetails.landmark, "nearby landmark", 200),
    instructions: readOptionalString(rawDetails.instructions, "delivery instructions", 1000),
    latitude: readCoordinate(rawDetails.latitude, "latitude", -90, 90),
    longitude: readCoordinate(rawDetails.longitude, "longitude", -180, 180)
  };
  const account = await getSessionAccount(request);
  if (!account) throw new HttpError(401, "Sign in to place an order.");
  if (account.role !== "customer") throw new HttpError(403, "Only customer accounts can place orders.");

  const orderId = randomUUID();
  const paymentId = randomUUID();
  const reference = randomUUID().replaceAll("-", "");
  const paymentParameters = new URLSearchParams({
    pa: merchantUpiVpa,
    pn: "ACHAPOT",
    tr: reference,
    tn: `ACHAPOT order ${orderId.slice(0, 8)}`,
    am: (totalPaise / 100).toFixed(2),
    cu: "INR"
  });
  const upiUri = `upi://pay?${paymentParameters.toString()}`;
  const createdAt = new Date();
  const orderDocument = {
    id: orderId,
    account_id: account.id,
    customer_name: name,
    customer_email: account.email,
    customer_phone: phone,
    delivery_address: address,
    delivery_details: deliveryDetails,
    items: lines,
    subtotal_paise: subtotalPaise,
    delivery_fee_paise: deliveryFeePaise,
    total_paise: totalPaise,
    status: "PLACED",
    rider_id: null,
    restaurant_name: restaurantNames[0],
    restaurant_names: restaurantNames,
    payment_status: "pending",
    // Keep the payment intent with the order so order creation is one write.
    payment: {
      id: paymentId,
      reference,
      merchant_vpa: merchantUpiVpa,
      amount_paise: totalPaise,
      currency: "INR",
      status: "pending",
      created_at: createdAt
    },
    created_at: createdAt,
    updated_at: createdAt
  };
  await customerOrders.insertOne(orderDocument);
  realtime?.emitOrderUpdate(orderDocument, "new_order");
  void fcm.notifyOrderEvent(orderDocument, "new_order");

  sendJson(response, 201, {
    orderId,
    paymentId,
    reference,
    merchantVpa: merchantUpiVpa,
    amountPaise: totalPaise,
    upiUri,
    paymentStatus: "pending",
    status: "PLACED"
  });
}

async function handleOtpRequest(request, response) {
  const body = await readJson(request);
  const role = validateRole(body.role);
  const purpose = validateOtpPurpose(body.purpose);
  const phone = readString(body.phone, "phone number", 16);
  if (!isE164Phone(phone)) throw new HttpError(400, "Enter a phone number in E.164 format.");
  const email = purpose === "signup"
    ? readString(body.email, "email address", 254).toLowerCase()
    : null;
  if (email && !isEmail(email)) throw new HttpError(400, "Enter a valid email address.");
  const smtpConfiguration = email ? getSmtpConfiguration() : null;

  const challengeId = randomUUID();
  const code = String(randomInt(0, 10_000)).padStart(4, "0");
  const codeHash = hashOtp(challengeId, code);
  const recentChallenges = await otpChallenges.find({
    role,
    phone,
    created_at: { $gt: new Date(Date.now() - 60 * 60 * 1000) }
  }).toArray();
  const requestsInHour = recentChallenges.length;
  const latestCreated = recentChallenges.reduce((latest, challenge) => {
    const created = new Date(challenge.created_at).getTime();
    return Number.isFinite(created) ? Math.max(latest, created) : latest;
  }, 0);
  const secondsSinceLast = latestCreated ? (Date.now() - latestCreated) / 1000 : null;
  if (requestsInHour >= otpHourlyLimit || (secondsSinceLast !== null && secondsSinceLast < otpMinimumIntervalSeconds)) {
    throw new HttpError(429, "Wait before requesting another code.");
  }

  await otpChallenges.updateMany(
    { role, phone, consumed_at: null },
    { $set: { consumed_at: new Date() } }
  );
  await otpChallenges.deleteMany({ created_at: { $lt: new Date(Date.now() - 24 * 60 * 60 * 1000) } });
  const expiresAt = new Date(Date.now() + otpLifetimeSeconds * 1000);
  await otpChallenges.insertOne({
    id: challengeId,
    role,
    purpose,
    phone,
    email,
    code_hash: codeHash.toString("base64url"),
    attempt_count: 0,
    created_at: new Date(),
    expires_at: expiresAt,
    consumed_at: null,
    verified_at: null,
    registered_at: null
  });

  if (email) {
    try {
      await sendSignupOtpEmail(smtpConfiguration, email, code);
    } catch (error) {
      await otpChallenges.updateOne(
        { id: challengeId, consumed_at: null },
        { $set: { consumed_at: new Date() } }
      );
      throw error;
    }
    console.info(`[OTP email sent] challenge=${challengeId}`);
  } else {
    console.info(`[development OTP] challenge=${challengeId} role=${role} purpose=${purpose} code=${code}`);
  }
  sendJson(response, 201, {
    challengeId,
    expiresAt,
    expiresInSeconds: otpLifetimeSeconds,
    delivery: email ? "email" : "development-console"
  });
}

async function handleOtpVerify(request, response) {
  const body = await readJson(request);
  const challengeId = readString(body.challengeId, "challenge ID", 36);
  const code = readString(body.code, "four-digit code", 4);
  if (!/^[0-9a-f-]{36}$/i.test(challengeId) || !/^\d{4}$/.test(code)) {
    throw new HttpError(400, "The verification code is invalid or expired.");
  }

  const challenge = await otpChallenges.findOne({ id: challengeId });
  const attemptCount = Number.isInteger(challenge?.attempt_count) ? challenge.attempt_count : 0;
  if (
    !challenge
    || new Date(challenge.expires_at) <= new Date()
    || challenge.consumed_at
    || attemptCount >= otpAttemptLimit
  ) {
    sendError(response, 400, "The verification code is invalid or expired.");
    return;
  }

  const expectedHash = Buffer.from(challenge.code_hash, "base64url");
  const actualHash = hashOtp(challengeId, code);
  if (expectedHash.length !== actualHash.length || !timingSafeEqual(actualHash, expectedHash)) {
    await otpChallenges.updateOne(
      { id: challengeId, attempt_count: attemptCount },
      { $inc: { attempt_count: 1 } }
    );
    sendError(response, 400, "The verification code is invalid or expired.");
    return;
  }

  const now = new Date();
  const result = await otpChallenges.updateOne(
    { id: challengeId, consumed_at: null, attempt_count: attemptCount },
    { $set: { attempt_count: attemptCount + 1, consumed_at: now, verified_at: now } }
  );
  if (result.modifiedCount !== 1) {
    sendError(response, 400, "The verification code is invalid or expired.");
    return;
  }
  sendJson(response, 200, {
    verified: true,
    role: challenge.role,
    purpose: challenge.purpose,
    phone: challenge.phone
  });
}

async function getDailyReportCatchUpRanges(latestRange) {
  const dueKey = latestRange.key;
  const [latestSent, oldestUnsent] = await Promise.all([
    dailyReports.findOne(
      { status: "sent", report_key: { $lte: dueKey } },
      { sort: { report_key: -1 } }
    ),
    dailyReports.findOne(
      { status: { $ne: "sent" }, report_key: { $lte: dueKey } },
      { sort: { report_key: 1 } }
    )
  ]);
  const anchorKey = oldestUnsent?.report_key || latestSent?.report_key;
  return getReportCatchUpRanges(latestRange, anchorKey);
}

async function sendDailyReport(range) {
  const reportKey = range.key;
  const now = new Date();
  try {
    const claim = await dailyReports.updateOne(
      {
        report_key: reportKey,
        $or: [
          { status: { $in: ["pending", "failed"] } },
          { status: "sending", claim_expires_at: { $lte: now } },
          { status: "sending", claim_expires_at: { $exists: false } }
        ]
      },
      {
        $set: {
          status: "sending",
          claim_expires_at: new Date(now.getTime() + 15 * 60 * 1000),
          updated_at: now
        },
        $setOnInsert: { report_key: reportKey, created_at: now }
      },
      { upsert: true }
    );
    if (claim.matchedCount === 0 && claim.upsertedCount === 0) return;
  } catch (error) {
    if (error?.code === 11000) return;
    throw error;
  }

  try {
    const smtpConfiguration = getSmtpConfiguration();
    const [riderOrders, restaurantOrders, riderAccounts] = await Promise.all([
      customerOrders.find({
        status: "DELIVERED",
        updated_at: { $gte: range.start, $lt: range.end }
      }).toArray(),
      customerOrders.find({
        created_at: { $gte: range.start, $lt: range.end }
      }).sort({ created_at: 1 }).toArray(),
      accounts.find(
        { role: "rider" },
        { projection: { id: 1, name: 1, upi_id: 1 } }
      ).toArray()
    ]);
    const report = buildDailyReport({
      range,
      riderOrders,
      restaurantOrders,
      riderAccounts,
      merchantUpiVpa
    });
    const transporter = nodemailer.createTransport(smtpConfiguration);
    try {
      await transporter.sendMail({
        from: smtpConfiguration.from,
        to: dailyReportConfig.recipient,
        subject: report.subject,
        text: report.text,
        html: report.html
      });
    } finally {
      transporter.close();
    }
    await dailyReports.updateOne(
      { report_key: reportKey },
      { $set: { status: "sent", sent_at: new Date(), updated_at: new Date() } }
    );
    console.info(`[Daily report sent] date=${reportKey} recipient=${dailyReportConfig.recipient}`);
    const totalOrderPaise = restaurantOrders.reduce((sum, order) => sum + (Number(order.total_paise) || 0), 0);
    const totalPayoutPaise = riderOrders.reduce(
      (sum, order) => sum + (Number.isFinite(order.rider_payout_paise)
        ? order.rider_payout_paise
        : calculateRiderPayoutPaise(validDeliveryDistance(order.delivery_distance_m))),
      0
    );
    void fcm.notifyDailyReport({
      rangeKey: reportKey,
      recipientEmail: dailyReportConfig.recipient,
      orderCount: restaurantOrders.length,
      deliveredCount: riderOrders.length,
      totalOrderPaise,
      totalPayoutPaise
    });
  } catch (error) {
    await dailyReports.updateOne(
      { report_key: reportKey },
      {
        $set: {
          status: "failed",
          error: error.message,
          claim_expires_at: new Date(Date.now() + 5 * 60 * 1000),
          updated_at: new Date()
        }
      }
    ).catch(() => {});
    throw error;
  }
}

async function handleRequest(request, response) {
  setSecurityHeaders(response);
  if (!allowedHosts.has((request.headers.host || "").toLowerCase())) {
    sendError(response, 403, "Use the configured ACHAPOT address.");
    return;
  }
  const origin = request.headers.origin;
  if (origin && !allowedOrigins.has(origin)) {
    sendError(response, 403, "Cross-origin requests are not allowed.");
    return;
  }
  try {
    const url = new URL(request.url, appPublicUrl?.origin || localIpOrigin);
    if (request.method === "GET" && url.pathname === "/") {
      const html = await readFile(join(appDirectory, "index.html"));
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end(html);
      return;
    }
    if (request.method === "GET" && url.pathname === "/manifest.webmanifest") {
      const manifest = await readFile(join(appDirectory, "manifest.webmanifest"));
      response.writeHead(200, { "Content-Type": "application/manifest+json; charset=utf-8" });
      response.end(manifest);
      return;
    }
    if (request.method === "GET" && url.pathname === "/service-worker.js") {
      const serviceWorker = await readFile(join(appDirectory, "service-worker.js"));
      response.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8" });
      response.end(serviceWorker);
      return;
    }
    if (request.method === "GET" && url.pathname === "/achapot-icon.svg") {
      const icon = await readFile(join(appDirectory, "achapot-icon.svg"));
      response.writeHead(200, { "Content-Type": "image/svg+xml" });
      response.end(icon);
      return;
    }
    const pwaIconFile = pwaIconFiles.get(url.pathname);
    if (request.method === "GET" && pwaIconFile) {
      const icon = await readFile(join(appDirectory, pwaIconFile));
      response.writeHead(200, { "Content-Type": "image/png" });
      response.end(icon);
      return;
    }
    if (request.method === "GET" && url.pathname === "/achapot-noodle.svg") {
      const wordmark = await readFile(join(appDirectory, "achapot-noodle.svg"));
      response.writeHead(200, { "Content-Type": "image/svg+xml" });
      response.end(wordmark);
      return;
    }
    if (request.method === "GET" && url.pathname === "/download/achapot.apk") {
      if (process.env.RENDER_EXTERNAL_URL) {
        response.writeHead(302, {
          Location: "https://github.com/raninarubam621-ui/my-project/releases/download/v2.0.0/ACHAPOT.apk"
        });
        response.end();
        return;
      }
      const apkPaths = [
        join(appDirectory, "react-native-app", "android", "app", "build", "outputs", "apk", "debug", "app-debug.apk"),
        join(appDirectory, "android-app", "app", "build", "outputs", "apk", "debug", "app-debug.apk")
      ];
      let apk = null;
      for (const apkPath of apkPaths) {
        try {
          apk = await readFile(apkPath);
          break;
        } catch (error) {
          if (error.code !== "ENOENT") throw error;
        }
      }
      if (!apk) {
        sendError(response, 404, "The ACHAPOT APK has not been built yet.");
        return;
      }
      response.writeHead(200, {
        "Content-Type": "application/vnd.android.package-archive",
        "Content-Disposition": 'attachment; filename="ACHAPOT.apk"'
      });
      response.end(apk);
      return;
    }
    if (request.method === "GET" && url.pathname === "/api/orders/mine") {
      await handleCustomerOrders(request, response);
      return;
    }
    if (request.method === "GET" && url.pathname === "/api/rider/orders") {
      await handleRiderOrders(request, response);
      return;
    }
    if (request.method === "GET" && url.pathname === "/api/restaurant/orders") {
      await handleRestaurantOrders(request, response);
      return;
    }
    if (request.method === "POST" && url.pathname === "/api/restaurant/bind") {
      await handleBindRestaurant(request, response);
      return;
    }
    if (request.method === "POST" && url.pathname === "/api/devices/token") {
      await handleRegisterDeviceToken(request, response);
      return;
    }
    if (request.method === "DELETE" && url.pathname === "/api/devices/token") {
      await handleUnregisterDeviceToken(request, response);
      return;
    }
    if (request.method === "PATCH" && url.pathname === "/api/rider/upi") {
      await handleRiderUpi(request, response);
      return;
    }
    const acceptOrderMatch = url.pathname.match(/^\/api\/rider\/orders\/([0-9a-f-]{36})\/accept$/i);
    if (request.method === "POST" && acceptOrderMatch) {
      await handleAcceptOrder(request, response, acceptOrderMatch[1]);
      return;
    }
    const orderStatusMatch = url.pathname.match(/^\/api\/orders\/([0-9a-f-]{36})\/status$/i);
    if (request.method === "PATCH" && orderStatusMatch) {
      await handleOrderStatus(request, response, orderStatusMatch[1]);
      return;
    }
    if (request.method === "GET" && url.pathname === "/api/me") {
      await handleMe(request, response);
      return;
    }
    if (request.method === "POST" && url.pathname === "/api/orders") {
      await handleCreateOrder(request, response);
      return;
    }
    if (request.method === "POST" && url.pathname === "/api/register") {
      await handleRegister(request, response);
      return;
    }
    if (request.method === "POST" && url.pathname === "/api/login") {
      await handleLogin(request, response);
      return;
    }
    if (request.method === "POST" && url.pathname === "/api/logout") {
      await handleLogout(request, response);
      return;
    }
    if (request.method === "POST" && url.pathname === "/api/otp/request") {
      await handleOtpRequest(request, response);
      return;
    }
    if (request.method === "POST" && url.pathname === "/api/otp/verify") {
      await handleOtpVerify(request, response);
      return;
    }
    sendError(response, 404, "Not found.");
  } catch (error) {
    if (error instanceof HttpError) {
      sendError(response, error.status, error.message);
      return;
    }
    console.error("API request failed.", error);
    sendError(response, 500, "The service could not complete the request.");
  }
}

const server = createServer(handleRequest);
realtime = createRealtime({ server, customerOrders, getSessionAccount, getSessionToken, allowedOrigins, allowedHosts });
const reportScheduler = dailyReportEnabled
  ? createDailyReportScheduler({
      config: dailyReportConfig,
      onReport: sendDailyReport,
      onError: error => console.error("Daily report failed.", error),
      getCatchUpRanges: getDailyReportCatchUpRanges
    })
  : null;
const listenHost = process.env.RENDER_EXTERNAL_URL ? "0.0.0.0" : "127.0.0.1";
server.listen(port, listenHost, () => {
  console.log(`ACHAPOT service ready at ${appPublicUrl?.origin || localIpOrigin}`);
  console.log("Customer signup OTPs use SMTP; other development OTPs are printed to this console.");
  console.log(fcm.enabled
    ? "FCM push notifications enabled."
    : "FCM push notifications disabled (FIREBASE_SERVICE_ACCOUNT_JSON not set).");
  reportScheduler?.start().catch(error => console.error("Daily report scheduler failed.", error));
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    const fallback = setTimeout(() => process.exit(1), 5000);
    fallback.unref();
    server.close(() => {
      mongoClient.close().finally(() => process.exit(0));
    });
    realtime?.io.close();
    reportScheduler?.stop();
  });
}
