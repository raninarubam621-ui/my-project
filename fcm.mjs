import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getMessaging } from "firebase-admin/messaging";

export const ANDROID_ORDER_CHANNEL_ID = "achapot_orders";
const MULTICAST_BATCH_SIZE = 500;
const INVALID_TOKEN_CODES = new Set([
  "messaging/registration-token-not-registered",
  "messaging/invalid-registration-token"
]);

function formatInr(paise) {
  const value = Number.isFinite(paise) ? paise / 100 : 0;
  return `₹${value.toFixed(2)}`;
}

function shortOrderId(order) {
  return String(order?.id || "").slice(0, 8) || "order";
}

function summarizeItems(order) {
  const items = Array.isArray(order?.items) ? order.items : [];
  if (!items.length) return "Order details inside the app.";
  const summary = items
    .slice(0, 3)
    .map(item => `${item.quantity}x ${item.name}`)
    .join(", ");
  const extra = items.length > 3 ? ` +${items.length - 3} more` : "";
  return `${summary}${extra}`;
}

function stringifyData(data = {}) {
  const result = {};
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined || value === null) continue;
    result[key] = String(value);
  }
  return result;
}

export function parseServiceAccountConfig(env = process.env) {
  const raw = env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim() || "";
  if (!raw) return null;

  let jsonText = raw;
  if (!raw.startsWith("{")) {
    const compact = raw.replace(/\s/g, "");
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(compact) || compact.length % 4 === 1) {
      throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON or base64 JSON.");
    }
    jsonText = Buffer.from(compact, "base64").toString("utf8").trim();
  }

  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON must contain valid service-account JSON.");
  }

  const projectId = typeof parsed?.project_id === "string" ? parsed.project_id.trim() : "";
  const clientEmail = typeof parsed?.client_email === "string" ? parsed.client_email.trim() : "";
  const privateKey = typeof parsed?.private_key === "string"
    ? parsed.private_key.replace(/\\n/g, "\n").trim()
    : "";

  if (!projectId || !clientEmail || !privateKey) {
    throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is missing project_id, client_email, or private_key.");
  }

  return {
    projectId,
    clientEmail,
    privateKey
  };
}

export function buildOrderNotifications(order, eventName) {
  if (!order || typeof order !== "object") return [];
  const orderId = String(order.id || "");
  const shortId = shortOrderId(order);
  const status = String(order.status || "");
  const event = !eventName || eventName === "order_updated" ? status : eventName;
  const restaurantName = order.restaurant_name || "ACHAPOT";
  const baseData = {
    type: "order_event",
    event: eventName,
    orderId,
    status,
    restaurantName
  };
  const targets = [];

  if (event === "new_order") {
    targets.push({
      filter: { role: "restaurant", restaurant_name: restaurantName },
      title: `New order #${shortId}`,
      body: `${summarizeItems(order)} • ${formatInr(order.total_paise)}`,
      data: { ...baseData, role: "restaurant" }
    });
  } else if (event === "PREPARING") {
    if (order.account_id) {
      targets.push({
        filter: { account_id: order.account_id },
        title: `Order #${shortId} is being prepared`,
        body: `${restaurantName} has started preparing your order.`,
        data: { ...baseData, role: "customer" }
      });
    }
  } else if (event === "order_ready" || event === "READY_FOR_PICKUP") {
    if (order.account_id) {
      targets.push({
        filter: { account_id: order.account_id },
        title: `Order #${shortId} is ready`,
        body: `Your order from ${restaurantName} is ready for rider pickup.`,
        data: { ...baseData, role: "customer" }
      });
    }
    targets.push({
      filter: order.rider_id ? { account_id: order.rider_id } : { role: "rider" },
      title: `Delivery ready at ${restaurantName}`,
      body: `Order #${shortId} is ready for pickup (${formatInr(order.total_paise)}).`,
      data: { ...baseData, role: "rider" }
    });
  } else if (event === "order_accepted") {
    if (order.account_id) {
      targets.push({
        filter: { account_id: order.account_id },
        title: `Rider assigned to #${shortId}`,
        body: `A delivery rider accepted your order from ${restaurantName}.`,
        data: { ...baseData, role: "customer" }
      });
    }
    targets.push({
      filter: { role: "restaurant", restaurant_name: restaurantName },
      title: `Rider accepted #${shortId}`,
      body: "A rider is on the way to pick up this order.",
      data: { ...baseData, role: "restaurant" }
    });
  } else if (event === "OUT_FOR_DELIVERY") {
    if (order.account_id) {
      targets.push({
        filter: { account_id: order.account_id },
        title: `Order #${shortId} is out for delivery`,
        body: `Track your rider live in ACHAPOT.`,
        data: { ...baseData, role: "customer" }
      });
    }
  } else if (event === "rider_arrived" || event === "ARRIVED") {
    if (order.account_id) {
      targets.push({
        filter: { account_id: order.account_id },
        title: `Your rider has arrived`,
        body: `Order #${shortId} is at your delivery location.`,
        data: { ...baseData, role: "customer" }
      });
    }
  } else if (event === "order_delivered" || event === "DELIVERED") {
    if (order.account_id) {
      targets.push({
        filter: { account_id: order.account_id },
        title: `Order #${shortId} delivered`,
        body: `Enjoy your meal from ${restaurantName}!`,
        data: { ...baseData, role: "customer" }
      });
    }
    if (order.rider_id) {
      const payoutText = Number.isFinite(order.rider_payout_paise)
        ? ` Payout: ${formatInr(order.rider_payout_paise)}.`
        : "";
      targets.push({
        filter: { account_id: order.rider_id },
        title: `Delivery #${shortId} completed`,
        body: `Great job!${payoutText}`,
        data: { ...baseData, role: "rider" }
      });
    }
  }

  return targets;
}

function defaultMessagingFactory(serviceAccount) {
  const existing = getApps().find(app => app.name === "achapot-fcm");
  const app = existing || initializeApp(
    { credential: cert(serviceAccount), projectId: serviceAccount.projectId },
    "achapot-fcm"
  );
  return getMessaging(app);
}

export function createFcmService({
  deviceTokens,
  accounts = null,
  env = process.env,
  logger = console,
  messagingFactory = defaultMessagingFactory
} = {}) {
  const serviceAccount = parseServiceAccountConfig(env);
  const messaging = serviceAccount ? messagingFactory(serviceAccount) : null;
  const enabled = Boolean(messaging);

  async function sendToTokens(tokens, { title, body, data }) {
    if (!enabled || !tokens.length) return { sent: 0, failed: 0, pruned: 0 };
    const uniqueTokens = [...new Set(tokens.filter(Boolean))];
    let sent = 0;
    let failed = 0;
    const staleTokens = [];

    for (let i = 0; i < uniqueTokens.length; i += MULTICAST_BATCH_SIZE) {
      const batch = uniqueTokens.slice(i, i + MULTICAST_BATCH_SIZE);
      try {
        const response = await messaging.sendEachForMulticast({
          tokens: batch,
          notification: { title, body },
          data: stringifyData(data),
          android: {
            priority: "high",
            notification: {
              channelId: ANDROID_ORDER_CHANNEL_ID,
              sound: "default"
            }
          }
        });
        sent += response.successCount || 0;
        failed += response.failureCount || 0;
        if (Array.isArray(response.responses)) {
          response.responses.forEach((result, index) => {
            if (!result?.success && INVALID_TOKEN_CODES.has(result?.error?.code)) {
              staleTokens.push(batch[index]);
            }
          });
        }
      } catch (error) {
        failed += batch.length;
        logger.error?.(`FCM notification batch failed: ${error.message}`);
      }
    }

    if (staleTokens.length && deviceTokens) {
      await deviceTokens.deleteMany({ token: { $in: staleTokens } }).catch(() => {});
    }

    return { sent, failed, pruned: staleTokens.length };
  }

  async function sendToFilter(filter, message) {
    if (!enabled || !deviceTokens) return { sent: 0, failed: 0, pruned: 0 };
    const docs = await deviceTokens
      .find(filter, { projection: { token: 1 } })
      .toArray();
    const tokens = docs.map(doc => doc.token).filter(Boolean);
    if (!tokens.length) return { sent: 0, failed: 0, pruned: 0 };
    return sendToTokens(tokens, message);
  }

  async function notifyOrderEvent(order, eventName) {
    if (!enabled) return [];
    const results = [];
    try {
      const notifications = buildOrderNotifications(order, eventName);
      for (const item of notifications) {
        try {
          const result = await sendToFilter(item.filter, item);
          results.push(result);
        } catch (error) {
          logger.error?.(`FCM order notification failed (${eventName}): ${error.message}`);
        }
      }
    } catch (error) {
      logger.error?.(`FCM order notification failed (${eventName}): ${error.message}`);
    }
    return results;
  }

  async function notifyDailyReport({
    rangeKey,
    recipientEmail,
    orderCount = 0,
    deliveredCount = 0,
    totalOrderPaise = 0,
    totalPayoutPaise = 0
  }) {
    if (!enabled || !accounts || !recipientEmail) return { sent: 0, failed: 0, pruned: 0 };
    try {
      const matchingAccounts = await accounts
        .find({ email: recipientEmail.trim().toLowerCase() }, { projection: { id: 1 } })
        .toArray();
      const accountIds = matchingAccounts.map(doc => doc.id).filter(Boolean);
      if (!accountIds.length) return { sent: 0, failed: 0, pruned: 0 };
      return await sendToFilter(
        { account_id: { $in: accountIds } },
        {
          title: `ACHAPOT Daily Summary (${rangeKey})`,
          body: `${orderCount} orders (${formatInr(totalOrderPaise)}) • ${deliveredCount} deliveries (${formatInr(totalPayoutPaise)} rider payouts)`,
          data: {
            type: "daily_report",
            date: rangeKey,
            orderCount,
            deliveredCount,
            totalOrderPaise,
            totalPayoutPaise
          }
        }
      );
    } catch (error) {
      logger.error?.(`FCM daily summary notification failed: ${error.message}`);
      return { sent: 0, failed: 0, pruned: 0 };
    }
  }

  return {
    enabled,
    sendToTokens,
    sendToFilter,
    notifyOrderEvent,
    notifyDailyReport
  };
}
