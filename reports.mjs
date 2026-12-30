import { calculateRiderPayoutPaise } from "./payout.mjs";

function pad(value) {
  return String(value).padStart(2, "0");
}

function zonedParts(date, timeZone) {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23"
  });
  const values = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== "literal") values[part.type] = Number(part.value);
  }
  return values;
}

function offsetAt(date, timeZone) {
  const parts = zonedParts(date, timeZone);
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second
  );
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

function zonedDateTime(year, month, day, hour, minute, timeZone) {
  const guess = Date.UTC(year, month - 1, day, hour, minute, 0);
  const initialOffset = offsetAt(new Date(guess), timeZone);
  let result = new Date(guess - initialOffset);
  const adjustedOffset = offsetAt(result, timeZone);
  if (adjustedOffset !== initialOffset) result = new Date(guess - adjustedOffset);
  return result;
}

export function escapeHtml(value) {
  const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return String(value ?? "").replace(/[&<>"']/g, character => entities[character]);
}

export function getZonedDayRange(date, timeZone) {
  const parts = zonedParts(date, timeZone);
  return {
    key: `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`,
    start: zonedDateTime(parts.year, parts.month, parts.day, 0, 0, timeZone),
    end: zonedDateTime(parts.year, parts.month, parts.day + 1, 0, 0, timeZone),
    timeZone
  };
}

export function getNextReportTime(after, config) {
  const parts = zonedParts(after, config.timeZone);
  let next = zonedDateTime(
    parts.year,
    parts.month,
    parts.day,
    config.hour,
    config.minute,
    config.timeZone
  );
  if (next.getTime() <= after.getTime()) {
    next = zonedDateTime(
      parts.year,
      parts.month,
      parts.day + 1,
      config.hour,
      config.minute,
      config.timeZone
    );
  }
  return next;
}

export function getDueReportRange(after, config) {
  // Find the most recent passed report slot, then use its previous complete day.
  const parts = zonedParts(after, config.timeZone);
  let latestReportTime = zonedDateTime(
    parts.year,
    parts.month,
    parts.day,
    config.hour,
    config.minute,
    config.timeZone
  );
  if (latestReportTime.getTime() > after.getTime()) {
    latestReportTime = zonedDateTime(
      parts.year,
      parts.month,
      parts.day - 1,
      config.hour,
      config.minute,
      config.timeZone
    );
  }
  const reportDay = getZonedDayRange(latestReportTime, config.timeZone);
  return getZonedDayRange(new Date(reportDay.start.getTime() - 1), config.timeZone);
}

export function getPreviousReportRange(range) {
  return getZonedDayRange(new Date(range.start.getTime() - 1), range.timeZone);
}

export function getReportCatchUpRanges(latestRange, anchorKey, limit = 31) {
  const rangesByKey = new Map([[latestRange.key, latestRange]]);
  let cursor = latestRange;
  while (anchorKey && cursor.key > anchorKey && rangesByKey.size < limit) {
    cursor = getPreviousReportRange(cursor);
    rangesByKey.set(cursor.key, cursor);
  }
  return [...rangesByKey.values()].sort((first, second) => first.key.localeCompare(second.key));
}

export function createDailyReportScheduler({ config, onReport, onError, getCatchUpRanges }) {
  let timer = null;
  let started = false;
  let stopped = false;
  let running = false;
  const runDueReports = async () => {
    if (running || stopped) return;
    running = true;
    try {
      const latestRange = getDueReportRange(new Date(), config);
      const ranges = getCatchUpRanges
        ? await getCatchUpRanges(latestRange)
        : [latestRange];
      for (const range of ranges) {
        if (stopped) break;
        try {
          await onReport(range);
        } catch (error) {
          onError?.(error);
        }
      }
    } catch (error) {
      onError?.(error);
    } finally {
      running = false;
    }
  };
  const schedule = () => {
    if (stopped) return;
    const now = new Date();
    const next = getNextReportTime(now, config);
    const delay = Math.max(1000, next.getTime() - now.getTime());
    timer = setTimeout(() => {
      runDueReports().finally(schedule);
    }, delay);
    timer.unref?.();
  };
  return {
    async start() {
      if (started || stopped) return;
      started = true;
      await runDueReports();
      schedule();
    },
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      timer = null;
    }
  };
}

function finiteNumber(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;
}

function money(paise) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(finiteNumber(paise) / 100);
}

function orderPayout(order) {
  return typeof order.rider_payout_paise === "number"
    && Number.isFinite(order.rider_payout_paise)
    && order.rider_payout_paise >= 0
    ? order.rider_payout_paise
    : calculateRiderPayoutPaise(order.delivery_distance_m);
}

function shortOrderId(order) {
  return String(order.id || "unknown").slice(0, 8).toUpperCase();
}

function makeTable(headers, rows) {
  const cellStyle = "border:1px solid #ddd; padding:6px; vertical-align:top;";
  const header = headers.map(label => `<th style="${cellStyle} background:#fff5ef;">${escapeHtml(label)}</th>`).join("");
  const body = rows.length
    ? rows.map(row => `<tr>${row.map(value => `<td style="${cellStyle}">${escapeHtml(value).replaceAll("\n", "<br>")}</td>`).join("")}</tr>`).join("")
    : `<tr><td colspan="${headers.length}" style="${cellStyle}">No records for this date.</td></tr>`;
  return `<table style="border-collapse:collapse; width:100%; font-size:12px;"><thead><tr>${header}</tr></thead><tbody>${body}</tbody></table>`;
}

export function buildDailyReport({ range, riderOrders = [], restaurantOrders = [], riderAccounts = [], merchantUpiVpa }) {
  const accountMap = new Map(riderAccounts.map(account => [account.id, account]));
  const riderMap = new Map();
  for (const account of riderAccounts) {
    riderMap.set(account.id, {
      name: account.name || "Rider",
      upiId: account.upi_id || "",
      deliveries: 0,
      distanceMeters: 0,
      payoutPaise: 0
    });
  }
  for (const order of riderOrders) {
    if (!order.rider_id) continue;
    if (!riderMap.has(order.rider_id)) {
      const account = accountMap.get(order.rider_id);
      riderMap.set(order.rider_id, {
        name: account?.name || "Unknown rider",
        upiId: account?.upi_id || "",
        deliveries: 0,
        distanceMeters: 0,
        payoutPaise: 0
      });
    }
    const rider = riderMap.get(order.rider_id);
    rider.deliveries += 1;
    rider.distanceMeters += finiteNumber(order.delivery_distance_m);
    rider.payoutPaise += orderPayout(order);
  }
  const riderRows = [...riderMap.values()]
    .sort((first, second) => first.name.localeCompare(second.name))
    .map(rider => [
      rider.name,
      rider.upiId || "Not registered",
      String(rider.deliveries),
      `${(rider.distanceMeters / 1000).toFixed(2)} km`,
      money(rider.payoutPaise)
    ]);

  const restaurantMap = new Map();
  for (const order of restaurantOrders) {
    const name = order.restaurant_name || "Restaurant";
    if (!restaurantMap.has(name)) {
      restaurantMap.set(name, {
        name,
        items: new Map(),
        orders: [],
        totalPaise: 0
      });
    }
    const restaurant = restaurantMap.get(name);
    restaurant.orders.push(order);
    restaurant.totalPaise += finiteNumber(order.total_paise);
    for (const item of Array.isArray(order.items) ? order.items : []) {
      const itemName = item.name || "Item";
      const quantity = finiteNumber(item.quantity) || 1;
      const lineTotal = finiteNumber(item.lineTotalPaise ?? finiteNumber(item.unitPricePaise) * quantity);
      if (!restaurant.items.has(itemName)) {
        restaurant.items.set(itemName, { name: itemName, quantity: 0, lineTotalPaise: 0 });
      }
      const aggregate = restaurant.items.get(itemName);
      aggregate.quantity += quantity;
      aggregate.lineTotalPaise += lineTotal;
    }
  }
  const restaurantRows = [...restaurantMap.values()]
    .sort((first, second) => first.name.localeCompare(second.name))
    .map(restaurant => {
      const items = [...restaurant.items.values()]
        .map(item => `${item.name} ×${item.quantity} (${money(item.lineTotalPaise)})`)
        .join("\n");
      const prices = restaurant.orders
        .map(order => `#${shortOrderId(order)} ${money(order.total_paise)} (${String(order.status || "UNKNOWN").replaceAll("_", " ")})`)
        .join("\n");
      return [
        restaurant.name,
        items || "No item details",
        String(restaurant.orders.length),
        prices,
        money(restaurant.totalPaise)
      ];
    });

  const subject = `ACHAPOT daily manual payout report — ${range.key}`;
  const riderTable = makeTable(
    ["Rider", "Registered UPI", "Deliveries", "Distance", "Earnings"],
    riderRows
  );
  const restaurantTable = makeTable(
    ["Restaurant", "Food items", "Orders", "Order prices", "Order value"],
    restaurantRows
  );
  const html = `<!doctype html><html><body style="font-family:Arial,sans-serif; color:#24231f; max-width:1100px; margin:auto; padding:16px;">
    <h1 style="font-size:22px;">ACHAPOT daily manual payout report</h1>
    <p><strong>Date:</strong> ${escapeHtml(range.key)} (${escapeHtml(range.timeZone)})<br>
    <strong>Customer payment UPI:</strong> ${escapeHtml(merchantUpiVpa)}<br>
    <strong>Manual payouts only.</strong> Rider earnings use delivered orders; restaurant order value uses orders created on this date.</p>
    <h2 style="font-size:18px;">Rider daily earnings</h2>${riderTable}
    <h2 style="font-size:18px; margin-top:24px;">Restaurant orders</h2>${restaurantTable}
  </body></html>`;
  const text = [
    `ACHAPOT daily manual payout report — ${range.key} (${range.timeZone})`,
    `Customer payment UPI: ${merchantUpiVpa}`,
    "Manual payouts only. Rider earnings use delivered orders; restaurant order value uses orders created on this date.",
    "",
    "RIDER DAILY EARNINGS",
    "Rider | Registered UPI | Deliveries | Distance | Earnings",
    ...(riderRows.length ? riderRows.map(row => row.join(" | ")) : ["No riders registered."]),
    "",
    "RESTAURANT ORDERS",
    "Restaurant | Food items | Orders | Order prices | Order value",
    ...(restaurantRows.length ? restaurantRows.map(row => row.join(" | ")) : ["No orders for this date."])
  ].join("\n");
  return { subject, text, html };
}
