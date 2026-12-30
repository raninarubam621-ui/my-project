import { Server } from "socket.io";

const LOCATION_WRITE_INTERVAL_MS = 30_000;
const LOCATION_BROADCAST_INTERVAL_MS = 1_000;
const LOCATION_TIMESTAMP_TOLERANCE_MS = 5 * 60 * 1_000;

function publicOrder(order) {
  return Object.fromEntries(
    Object.entries(order).filter(([key]) => key !== "_id" && key !== "payment")
  );
}

function availableRiderOrder(order) {
  return {
    id: order.id,
    items: order.items,
    subtotal_paise: order.subtotal_paise,
    delivery_fee_paise: order.delivery_fee_paise,
    total_paise: order.total_paise,
    status: order.status,
    rider_id: order.rider_id || null,
    restaurant_name: order.restaurant_name,
    restaurant_names: order.restaurant_names,
    created_at: order.created_at,
    updated_at: order.updated_at
  };
}

function orderRooms(order) {
  const rooms = new Set();
  if (order.account_id) rooms.add(`customer_${order.account_id}`);
  if (order.rider_id) rooms.add(`rider_${order.rider_id}`);
  if (order.restaurant_id) rooms.add(`restaurant_${order.restaurant_id}`);
  if (order.restaurant_name) rooms.add(`restaurant_${order.restaurant_name}`);
  for (const name of order.restaurant_names || []) {
    if (name) rooms.add(`restaurant_${name}`);
  }
  return [...rooms];
}

export function createRealtime({ server, customerOrders, getSessionAccount, allowedOrigins, allowedHosts }) {
  const io = new Server(server, {
    allowRequest(request, callback) {
      const host = (request.headers.host || "").toLowerCase();
      callback(null, allowedHosts.has(host));
    },
    cors: {
      origin: [...allowedOrigins],
      credentials: true
    }
  });
  const locationWriteTimes = new Map();

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token) return next(new Error("Authentication required"));
      const account = await getSessionAccount({
        headers: { authorization: `Bearer ${token}` }
      });
      if (!account) return next(new Error("Authentication required"));
      socket.data.account = account;
      next();
    } catch {
      next(new Error("Authentication required"));
    }
  });

  io.on("connection", socket => {
    const account = socket.data.account;
    const broadcastTimes = new Map();
    socket.join(`account_${account.id}`);
    socket.join(`${account.role}_${account.id}`);
    if (account.role === "rider") socket.join("riders_available");
    if (account.restaurant_name) socket.join(`restaurant_${account.restaurant_name}`);

    socket.on("rider_location_update", async payload => {
      try {
        if (
          account.role !== "rider"
          || !payload
          || typeof payload !== "object"
          || typeof payload.orderId !== "string"
        ) return;
        const order = await customerOrders.findOne({ id: payload.orderId, rider_id: account.id });
        if (!order || !["OUT_FOR_DELIVERY", "ARRIVED"].includes(order.status)) return;

        const { latitude, longitude, accuracy, timestamp } = payload;
        if (
          typeof latitude !== "number" || !Number.isFinite(latitude) || latitude < -90 || latitude > 90
          || typeof longitude !== "number" || !Number.isFinite(longitude) || longitude < -180 || longitude > 180
          || typeof accuracy !== "number" || !Number.isFinite(accuracy) || accuracy < 0 || accuracy > 10_000
          || typeof timestamp !== "number" || !Number.isFinite(timestamp)
        ) return;
        const now = Date.now();
        if (Math.abs(now - timestamp) > LOCATION_TIMESTAMP_TOLERANCE_MS) return;

        const location = { latitude, longitude, accuracy, timestamp };
        const lastBroadcast = broadcastTimes.get(order.id) || 0;
        if (now - lastBroadcast >= LOCATION_BROADCAST_INTERVAL_MS) {
          broadcastTimes.set(order.id, now);
          const rooms = orderRooms(order).filter(room => room.startsWith("customer_"));
          if (rooms.length) io.to(rooms).emit("rider_location_update", { orderId: order.id, ...location });
        }

        const lastWrite = locationWriteTimes.get(order.id) || 0;
        if (now - lastWrite >= LOCATION_WRITE_INTERVAL_MS) {
          locationWriteTimes.set(order.id, now);
          try {
            await customerOrders.updateOne(
              { id: order.id },
              { $set: { rider_location: location, location_updated_at: new Date() } }
            );
          } catch (error) {
            locationWriteTimes.delete(order.id);
            throw error;
          }
        }
        if (locationWriteTimes.size > 100) {
          for (const [orderId, writtenAt] of locationWriteTimes) {
            if (now - writtenAt > 60 * 60 * 1_000) locationWriteTimes.delete(orderId);
          }
        }
      } catch (error) {
        console.error("Rider location update failed.", error.message);
      }
    });

    socket.on("disconnect", () => broadcastTimes.clear());
  });

  return {
    io,
    emitOrderUpdate(order, eventName = "order_updated") {
      if (order.status === "DELIVERED") locationWriteTimes.delete(order.id);
      const rooms = orderRooms(order);
      const value = publicOrder(order);
      if (rooms.length) {
        io.to(rooms).emit("order_updated", value);
        if (eventName !== "order_updated") io.to(rooms).emit(eventName, value);
      }
      if (order.status === "READY_FOR_PICKUP" && !order.rider_id) {
        io.to("riders_available").emit("order_available", availableRiderOrder(order));
      } else if (order.rider_id || !["PLACED", "PREPARING"].includes(order.status)) {
        io.to("riders_available").emit("order_unavailable", { orderId: order.id });
      }
    }
  };
}
