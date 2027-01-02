import assert from "node:assert/strict";
import test from "node:test";
import {
  buildOrderNotifications,
  createFcmService,
  parseServiceAccountConfig
} from "../fcm.mjs";

const order = {
  id: "12345678-1234-1234-1234-123456789abc",
  account_id: "customer-1",
  rider_id: "rider-1",
  restaurant_name: "Mellow",
  status: "READY_FOR_PICKUP",
  total_paise: 28900,
  items: [{ name: "Chicken Biryani", quantity: 1 }]
};

function serviceAccountEnv() {
  return {
    FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
      project_id: "achapot-test",
      client_email: "firebase@example.com",
      private_key: "test-key"
    })
  };
}

function createService(messaging, deviceTokens = null) {
  const errors = [];
  const service = createFcmService({
    deviceTokens,
    env: serviceAccountEnv(),
    logger: { error: message => errors.push(message) },
    messagingFactory: () => messaging
  });
  return { service, errors };
}

test("order acceptance does not broadcast the ready-for-pickup message", () => {
  const targets = buildOrderNotifications(order, "order_accepted");
  assert.deepEqual(targets.map(target => target.filter), [
    { account_id: "customer-1" },
    { role: "restaurant", restaurant_name: "Mellow" }
  ]);
  assert.equal(targets[0].title, "Rider assigned to #12345678");
  assert.equal(targets[1].title, "Rider accepted #12345678");
  assert.equal(targets.some(target => target.filter.role === "rider"), false);
});

test("ready status still notifies the customer and available riders", () => {
  const targets = buildOrderNotifications({ ...order, rider_id: null }, "order_ready");
  assert.deepEqual(targets.map(target => target.filter), [
    { account_id: "customer-1" },
    { role: "rider" }
  ]);
});

test("ready status notifies only the assigned rider when one is assigned", () => {
  const targets = buildOrderNotifications(order, "order_ready");
  assert.deepEqual(targets.map(target => target.filter), [
    { account_id: "customer-1" },
    { account_id: "rider-1" }
  ]);
});

test("generic status updates use the status-specific notification", () => {
  const targets = buildOrderNotifications({ ...order, status: "PREPARING" }, "order_updated");
  assert.equal(targets.length, 1);
  assert.equal(targets[0].title, "Order #12345678 is being prepared");
});

test("invalid base64 service-account input has a useful error", () => {
  assert.throws(
    () => parseServiceAccountConfig({ FIREBASE_SERVICE_ACCOUNT_JSON: "!!!not-base64!!!" }),
    /not valid JSON or base64 JSON/
  );
});

test("base64 service-account JSON is decoded", () => {
  const raw = Buffer.from(JSON.stringify({
    project_id: "achapot-test",
    client_email: "firebase@example.com",
    private_key: "test-key"
  })).toString("base64");
  assert.deepEqual(parseServiceAccountConfig({ FIREBASE_SERVICE_ACCOUNT_JSON: raw }), {
    projectId: "achapot-test",
    clientEmail: "firebase@example.com",
    privateKey: "test-key"
  });
});

test("a failed multicast batch does not stop later batches", async () => {
  const tokens = Array.from({ length: 501 }, (_, index) => `token-${index}`);
  const calls = [];
  const messaging = {
    async sendEachForMulticast(message) {
      calls.push(message.tokens);
      if (calls.length === 1) throw new Error("mock network failure");
      return { successCount: 1, failureCount: 0, responses: [{ success: true }] };
    }
  };
  const { service, errors } = createService(messaging);
  const result = await service.sendToTokens(tokens, { title: "Title", body: "Body", data: {} });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].length, 500);
  assert.equal(calls[1].length, 1);
  assert.deepEqual(result, { sent: 1, failed: 500, pruned: 0 });
  assert.equal(errors.length, 1);
});

test("invalid registration tokens are removed from MongoDB", async () => {
  const deleted = [];
  const deviceTokens = {
    deleteMany: async filter => deleted.push(filter)
  };
  const messaging = {
    async sendEachForMulticast() {
      return {
        successCount: 0,
        failureCount: 1,
        responses: [{ success: false, error: { code: "messaging/registration-token-not-registered" } }]
      };
    }
  };
  const { service } = createService(messaging, deviceTokens);
  const result = await service.sendToTokens(["stale-token"], { title: "Title", body: "Body" });
  assert.deepEqual(result, { sent: 0, failed: 1, pruned: 1 });
  assert.deepEqual(deleted, [{ token: { $in: ["stale-token"] } }]);
});

test("notification construction failures are contained", async () => {
  const messaging = { sendEachForMulticast: async () => ({ successCount: 0, failureCount: 0 }) };
  const { service, errors } = createService(messaging);
  const result = await service.notifyOrderEvent({ items: [null] }, "new_order");
  assert.deepEqual(result, []);
  assert.equal(errors.length, 1);
});
