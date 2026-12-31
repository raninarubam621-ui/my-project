export async function registerDeviceToken({ deviceTokens, account, token, platform, now = new Date() }) {
  const existing = await deviceTokens.findOne({ token });
  if (existing && existing.account_id !== account.id) {
    return { ok: false, reason: "ownership" };
  }

  try {
    await deviceTokens.updateOne(
      {
        token,
        $or: [
          { account_id: account.id },
          { account_id: { $exists: false } }
        ]
      },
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
  } catch (error) {
    if (error?.code === 11000) {
      return { ok: false, reason: "ownership" };
    }
    throw error;
  }

  return { ok: true };
}

export async function unregisterDeviceToken({ deviceTokens, account, token }) {
  await deviceTokens.deleteOne({ token, account_id: account.id });
  return { ok: true };
}
