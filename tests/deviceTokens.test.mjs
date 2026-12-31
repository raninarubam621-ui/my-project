import assert from "node:assert/strict";
import test from "node:test";
import { registerDeviceToken, unregisterDeviceToken } from "../deviceTokens.mjs";

function collection(initial = []) {
  const documents = initial.map(document => ({ ...document }));
  return {
    documents,
    async findOne(filter) {
      return documents.find(document => document.token === filter.token) || null;
    },
    async updateOne(filter, update) {
      const existing = documents.find(document => document.token === filter.token);
      const ownerMatches = !existing
        || filter.$or.some(clause => {
          if (clause.account_id?.$exists === false) return existing.account_id === undefined;
          return existing.account_id === clause.account_id;
        });
      if (existing && !ownerMatches) {
        const error = new Error("duplicate token");
        error.code = 11000;
        throw error;
      }
      if (existing) Object.assign(existing, update.$set);
      else documents.push({ ...update.$setOnInsert, ...update.$set });
      return { matchedCount: existing ? 1 : 0, upsertedCount: existing ? 0 : 1 };
    },
    async deleteOne(filter) {
      const index = documents.findIndex(document =>
        document.token === filter.token && document.account_id === filter.account_id
      );
      if (index >= 0) documents.splice(index, 1);
      return { deletedCount: index >= 0 ? 1 : 0 };
    }
  };
}

const customer = { id: "customer-1", role: "customer" };
const otherCustomer = { id: "customer-2", role: "customer" };

test("a new device token is registered for the signed-in account", async () => {
  const tokens = collection();
  const result = await registerDeviceToken({ deviceTokens: tokens, account: customer, token: "token-1", platform: "android" });
  assert.deepEqual(result, { ok: true });
  assert.equal(tokens.documents.length, 1);
  assert.equal(tokens.documents[0].account_id, customer.id);
  assert.equal(tokens.documents[0].platform, "android");
});

test("the same account can refresh its own token metadata", async () => {
  const tokens = collection([{ token: "token-1", account_id: customer.id, role: "customer" }]);
  const restaurantAccount = { id: customer.id, role: "restaurant", restaurant_name: "Mellow" };
  const result = await registerDeviceToken({ deviceTokens: tokens, account: restaurantAccount, token: "token-1", platform: "ios" });
  assert.deepEqual(result, { ok: true });
  assert.equal(tokens.documents[0].role, "restaurant");
  assert.equal(tokens.documents[0].restaurant_name, "Mellow");
  assert.equal(tokens.documents[0].platform, "ios");
});

test("another account cannot take ownership of a registered token", async () => {
  const tokens = collection([{ token: "token-1", account_id: customer.id, role: "customer" }]);
  const result = await registerDeviceToken({ deviceTokens: tokens, account: otherCustomer, token: "token-1", platform: "android" });
  assert.deepEqual(result, { ok: false, reason: "ownership" });
  assert.equal(tokens.documents[0].account_id, customer.id);
});

test("a duplicate-key race cannot reassign token ownership", async () => {
  const tokens = collection();
  tokens.findOne = async () => null;
  tokens.updateOne = async () => {
    const error = new Error("duplicate token");
    error.code = 11000;
    throw error;
  };
  const result = await registerDeviceToken({ deviceTokens: tokens, account: customer, token: "token-1", platform: "android" });
  assert.deepEqual(result, { ok: false, reason: "ownership" });
});

test("unregister only removes the token owned by the current account", async () => {
  const tokens = collection([
    { token: "token-1", account_id: customer.id },
    { token: "token-2", account_id: otherCustomer.id }
  ]);
  await unregisterDeviceToken({ deviceTokens: tokens, account: customer, token: "token-2" });
  assert.equal(tokens.documents.length, 2);
  await unregisterDeviceToken({ deviceTokens: tokens, account: customer, token: "token-1" });
  assert.deepEqual(tokens.documents.map(document => document.token), ["token-2"]);
});
