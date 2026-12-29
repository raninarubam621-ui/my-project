import { createHash, createHmac, pbkdf2, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { MongoClient } from "mongodb";
import nodemailer from "nodemailer";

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
  customerOrders.createIndex({ account_id: 1, created_at: -1 })
]);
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
  if (role !== "customer" && role !== "rider") {
    throw new HttpError(400, "Choose customer or delivery rider.");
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

function getSmtpConfiguration() {
  const host = process.env.SMTP_HOST?.trim();
  const from = process.env.SMTP_FROM?.trim();
  const port = Number(process.env.SMTP_PORT || 587);
  const smtpUser = process.env.SMTP_USER?.trim() || "";
  const smtpPassword = process.env.SMTP_PASSWORD || "";
  const secureSetting = process.env.SMTP_SECURE;
  if (!host || !from || !Number.isInteger(port) || port < 1 || port > 65535 || Boolean(smtpUser) !== Boolean(smtpPassword)) {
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
  const transporter = nodemailer.createTransport(configuration);
  try {
    await transporter.sendMail({
      from: configuration.from,
      to: recipient,
      subject: "Your ACHAPOT verification code",
      text: `Your ACHAPOT verification code is ${code}. It expires in 5 minutes. If you did not request this code, you can ignore this email.`,
      html: `<p>Your ACHAPOT verification code is <strong>${code}</strong>. It expires in 5 minutes. If you did not request this code, you can ignore this email.</p>`
    });
  } catch {
    console.error("OTP email delivery failed.");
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
    role: document.role
  };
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
  if (!isEmail(email)) throw new HttpError(400, "Enter a valid email address.");
  if (!isE164Phone(phone)) throw new HttpError(400, "Enter a phone number in E.164 format.");
  if (password.length < 8 || Buffer.byteLength(password, "utf8") > 1024) {
    throw new HttpError(400, "Password must be at least 8 characters and no more than 1024 bytes.");
  }

  const otpChallengeId = role === "customer" ? readString(body.otpChallengeId, "verification challenge", 36) : null;
  if (otpChallengeId && !/^[0-9a-f-]{36}$/i.test(otpChallengeId)) {
    throw new HttpError(400, "Verify your email before creating your account.");
  }
  if (otpChallengeId) {
    const verification = await otpChallenges.findOne({
      id: otpChallengeId,
      role: "customer",
      purpose: "signup",
      phone,
      email,
      consumed_at: null,
      registered_at: null,
      verified_at: { $gt: new Date(Date.now() - 10 * 60 * 1000) },
      expires_at: { $gt: new Date() }
    });
    if (!verification) {
      throw new HttpError(403, "Verify your email before creating your account.");
    }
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
      password_salt: salt.toString("base64url"),
      password_hash: hash.toString("base64url"),
      password_iterations: passwordIterations,
      created_at: new Date()
    });
    accountCreated = true;
    const user = userFromDocument({ id, role, name, email, phone });
    await recordAuthEvent({ accountId: id, role, eventType: "signup", identifier: email, succeeded: true });
    const token = await createSession(id);
    if (otpChallengeId) {
      await otpChallenges.updateOne(
        { id: otpChallengeId, registered_at: null },
        { $set: { registered_at: new Date() } }
      );
    }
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
  if (account?.role === "rider") throw new HttpError(403, "Delivery riders cannot place customer orders.");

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
  await customerOrders.insertOne({
    id: orderId,
    account_id: account?.id || null,
    customer_name: name,
    customer_email: account?.email || null,
    customer_phone: phone,
    delivery_address: address,
    delivery_details: deliveryDetails,
    items: lines,
    subtotal_paise: subtotalPaise,
    delivery_fee_paise: deliveryFeePaise,
    total_paise: totalPaise,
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
    created_at: createdAt
  });

  sendJson(response, 201, {
    orderId,
    paymentId,
    reference,
    merchantVpa: merchantUpiVpa,
    amountPaise: totalPaise,
    upiUri,
    paymentStatus: "pending"
  });
}

async function handleOtpRequest(request, response) {
  const body = await readJson(request);
  const role = validateRole(body.role);
  const purpose = validateOtpPurpose(body.purpose);
  const phone = readString(body.phone, "phone number", 16);
  if (!isE164Phone(phone)) throw new HttpError(400, "Enter a phone number in E.164 format.");
  const email = role === "customer" && purpose === "signup"
    ? readString(body.email, "email address", 254).toLowerCase()
    : null;
  if (email && !isEmail(email)) throw new HttpError(400, "Enter a valid email address.");
  const smtpConfiguration = email ? getSmtpConfiguration() : null;

  const challengeId = randomUUID();
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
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
  const code = readString(body.code, "six-digit code", 6);
  if (!/^[0-9a-f-]{36}$/i.test(challengeId) || !/^\d{6}$/.test(code)) {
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
          Location: "https://github.com/raninarubam621-ui/my-project/releases/download/v1.0.0/ACHAPOT.apk"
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
const listenHost = process.env.RENDER_EXTERNAL_URL ? "0.0.0.0" : "127.0.0.1";
server.listen(port, listenHost, () => {
  console.log(`ACHAPOT service ready at ${appPublicUrl?.origin || localIpOrigin}`);
  console.log("Customer signup OTPs use SMTP; other development OTPs are printed to this console.");
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    server.close(async () => {
      await mongoClient.close();
      process.exit(0);
    });
  });
}
