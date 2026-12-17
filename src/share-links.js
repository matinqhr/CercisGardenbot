const tg = async (e, method, body = {}) => (
  await fetch("https://api.telegram.org/bot" + e.BOT_TOKEN + "/" + method, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  })
).json();

const out = value => new Response(JSON.stringify(value ?? { ok: true }), {
  status: 200,
  headers: { "content-type": "application/json" }
});

const isAdmin = (e, id) => String(e.ADMIN_ID || "")
  .split(",")
  .map(value => value.trim())
  .filter(Boolean)
  .includes(String(id));

const sendText = (e, chatId, text, extra = {}) =>
  tg(e, "sendMessage", { chat_id: chatId, text, ...extra });

const editOrSend = async (e, q, text, replyMarkup) => {
  const chatId = q?.message?.chat?.id;
  const messageId = q?.message?.message_id;
  if (chatId != null && messageId != null) {
    const edited = await tg(e, "editMessageText", {
      chat_id: chatId,
      message_id: messageId,
      text,
      parse_mode: "HTML",
      reply_markup: replyMarkup
    });
    if (edited?.ok) return edited;
  }
  return sendText(e, chatId || q?.from?.id, text, {
    parse_mode: "HTML",
    reply_markup: replyMarkup
  });
};

const cancelKeyboard = {
  inline_keyboard: [[{ text: "❌ لغو دریافت محتوا", callback_data: "sharelink_cancel" }]]
};

async function hasConflictingAdminSession(e, userId) {
  const checks = [
    { sql: "SELECT step FROM sessions WHERE user_id=?", field: "step", required: true },
    { sql: "SELECT field FROM bot_library_ui_sessions WHERE user_id=?", field: "field" },
    { sql: "SELECT field FROM bot_start_menu_sessions WHERE user_id=?", field: "field" },
    { sql: "SELECT step FROM quiz_admin_sessions WHERE user_id=?", field: "step" },
    { sql: "SELECT step FROM music_tagger_sessions WHERE user_id=?", field: "step" }
  ];

  for (const check of checks) {
    try {
      const row = await e.DB.prepare(check.sql).bind(userId).first();
      if (String(row?.[check.field] || "").trim()) return true;
    } catch (error) {
      if (check.required) {
        console.error("[SHARE_LINK_SESSION_CHECK]", error?.message || error);
        return true;
      }
    }
  }

  try {
    const bridge = await e.DB.prepare(
      "SELECT id FROM music_bridge_requests WHERE user_id=? " +
      "AND status IN ('awaiting_video','sending_video','waiting_audio','delivering') LIMIT 1"
    ).bind(userId).first();
    if (bridge?.id) return true;
  } catch {
    // The bridge table may not exist on installations that predate that feature.
  }

  return false;
}

function randomShareCode() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("");
}

function startPayload(message) {
  const text = String(message?.text || "").trim();
  const match = text.match(/^\/start(?:@\w+)?\s+(\S+)/i);
  return match?.[1] || "";
}

function hasCopyableContent(message) {
  if (typeof message?.text === "string") return true;
  const fields = [
    "animation", "audio", "document", "photo", "sticker", "video",
    "video_note", "voice", "contact", "dice", "game", "poll",
    "venue", "location", "caption", "paid_media", "invoice",
    "successful_payment"
  ];
  return fields.some(field => message?.[field] != null);
}

async function deliverShare(e, message, payload) {
  if (message.chat?.type !== "private") return out({ ok: true });

  const code = String(payload).slice("share_".length);
  if (!/^[a-f0-9]{32}$/i.test(code)) {
    await sendText(e, message.chat.id, "❌ لینک اشتراک محتوا معتبر نیست.");
    return out({ ok: true });
  }

  let item;
  try {
    item = await e.DB.prepare(
      "SELECT source_chat_id,source_message_id FROM share_links WHERE share_code=?"
    ).bind(code.toLowerCase()).first();
  } catch (error) {
    console.error("[SHARE_LINK_LOOKUP]", error?.message || error);
    await sendText(e, message.chat.id, "❌ دریافت محتوا فعلاً در دسترس نیست.");
    return out({ ok: true });
  }

  if (!item) {
    await sendText(e, message.chat.id, "❌ این لینک پیدا نشد یا دیگر معتبر نیست.");
    return out({ ok: true });
  }

  // Omitting caption/text fields makes Telegram copy the original message as-is.
  const sourceChat = String(item.source_chat_id || "");
  const fromChatId = /^-?[0-9]+$/.test(sourceChat) ? Number(sourceChat) : sourceChat;
  const copied = await tg(e, "copyMessage", {
    chat_id: message.chat.id,
    from_chat_id: fromChatId,
    message_id: Number(item.source_message_id)
  });

  if (!copied?.ok) {
    console.error("[SHARE_LINK_COPY]", copied?.description || "copyMessage failed");
    await sendText(
      e,
      message.chat.id,
      "❌ این پیام در حال حاضر قابل ارسال نیست. ممکن است پیام اصلی حذف شده باشد یا نوع محتوای آن از سوی تلگرام قابل کپی نباشد."
    );
  }

  return out({ ok: true });
}

async function beginShareCreation(e, q) {
  const userId = q.from?.id;
  const chatId = q.message?.chat?.id;
  if (q.message?.chat?.type !== "private") {
    await tg(e, "answerCallbackQuery", {
      callback_query_id: q.id,
      text: "این امکان را از گفت‌وگوی خصوصی ربات باز کن.",
      show_alert: true
    });
    return out({ ok: true });
  }

  if (await hasConflictingAdminSession(e, userId)) {
    await tg(e, "answerCallbackQuery", {
      callback_query_id: q.id,
      text: "ابتدا نشست فعال دیگر را تمام یا لغو کن.",
      show_alert: true
    });
    return out({ ok: true });
  }

  try {
    await e.DB.prepare(
      "INSERT INTO share_link_sessions(user_id,chat_id,started_at,rejected_media_group_id) " +
      "VALUES(?,?,CURRENT_TIMESTAMP,NULL) " +
      "ON CONFLICT(user_id) DO UPDATE SET chat_id=excluded.chat_id," +
      "started_at=CURRENT_TIMESTAMP,rejected_media_group_id=NULL"
    ).bind(String(userId), String(chatId)).run();
  } catch (error) {
    console.error("[SHARE_LINK_SESSION_CREATE]", error?.message || error);
    await tg(e, "answerCallbackQuery", {
      callback_query_id: q.id,
      text: "جدول نشست اشتراک آماده نیست؛ مهاجرت دیتابیس باید اجرا شود.",
      show_alert: true
    });
    return out({ ok: true });
  }

  await tg(e, "answerCallbackQuery", { callback_query_id: q.id });
  await editOrSend(
    e,
    q,
    "🔗 <b>ساخت لینک اشتراک محتوا</b>\n\n" +
      "حالا فقط <b>یک پیام</b> را برای ربات بفرست یا به آن فوروارد کن؛ " +
      "می‌تواند متن، عکس، ویدئو، فایل صوتی، سند یا رسانهٔ معمول دیگری باشد.\n\n" +
      "محتوا و کپشن اصلی بازنویسی نمی‌شوند. برای ساخت لینک، سرسیس فقط شناسهٔ گفت‌وگو و پیام را ثبت می‌کند؛ فایل یا متن در دیتابیس سرسیس ذخیره نمی‌شود.\n\n" +
      "آلبوم چندرسانه‌ای در این نسخه پشتیبانی نمی‌شود.",
    cancelKeyboard
  );
  return out({ ok: true });
}

async function createShareLink(e, message) {
  const userId = String(message.from.id);
  const chatId = String(message.chat.id);
  const messageId = Number(message.message_id);

  let code = "";
  try {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const candidate = randomShareCode();
      try {
        await e.DB.prepare(
          "INSERT INTO share_links(share_code,source_chat_id,source_message_id) VALUES(?,?,?)"
        ).bind(candidate, chatId, messageId).run();
        code = candidate;
        break;
      } catch (error) {
        const collision = /UNIQUE constraint failed/i.test(String(error?.message || ""));
        if (!collision || attempt === 2) throw error;
      }
    }
    if (!code) throw new Error("SHARE_LINK_CODE_UNAVAILABLE");
    await e.DB.prepare("DELETE FROM share_link_sessions WHERE user_id=?").bind(userId).run();
  } catch (error) {
    console.error("[SHARE_LINK_CREATE]", error?.message || error);
    await sendText(
      e,
      message.chat.id,
      "❌ لینک ساخته نشد. بررسی کن مهاجرت جدول‌های اشتراک محتوا روی دیتابیس اجرا شده باشد."
    );
    return out({ ok: true });
  }

  const username = String(e.BOT_USERNAME || e.MUSIC_BOT_USERNAME || "CercisGardenbot").replace(/^@/, "");
  const url = "https://t.me/" + username + "?start=share_" + code;
  const sent = await sendText(
    e,
    message.chat.id,
    "✅ <b>لینک اشتراک محتوا ساخته شد.</b>\n\n" +
      url + "\n\n" +
      "هرکس لینک را در تلگرام باز کند و ربات را Start کند، یک نسخه از همان پیام را دریافت می‌کند. " +
      "متن، قالب‌بندی و کپشن اصلی از خود پیام تلگرام کپی می‌شوند.",
    {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [[{ text: "🔗 بازکردن لینک اشتراک", url }]]
      }
    }
  );
  if (!sent?.ok) console.error("[SHARE_LINK_RESULT_SEND]", sent?.description || "sendMessage failed");
  return out({ ok: true });
}

async function handleAdminMessage(e, message) {
  if (message.chat?.type !== "private" || !isAdmin(e, message.from?.id)) return null;

  let session;
  try {
    session = await e.DB.prepare(
      "SELECT rejected_media_group_id FROM share_link_sessions WHERE user_id=?"
    ).bind(String(message.from.id)).first();
  } catch {
    // Until the new migration is applied, normal admin messages must keep using their old routes.
    return null;
  }
  if (!session) return null;

  // If another admin workflow was started after the share button, let that workflow win.
  if (await hasConflictingAdminSession(e, message.from.id)) {
    await e.DB.prepare("DELETE FROM share_link_sessions WHERE user_id=?").bind(String(message.from.id)).run();
    return null;
  }

  if (String(message.text || "").trim().toLowerCase() === "/cancel") {
    await e.DB.prepare("DELETE FROM share_link_sessions WHERE user_id=?").bind(String(message.from.id)).run();
    await sendText(e, message.chat.id, "✅ دریافت محتوا لغو شد.");
    return out({ ok: true });
  }

  const groupId = String(message.media_group_id || "");
  const rejectedGroupId = String(session.rejected_media_group_id || "");
  if (rejectedGroupId) {
    if (groupId && groupId === rejectedGroupId) return out({ ok: true });
    await e.DB.prepare(
      "UPDATE share_link_sessions SET rejected_media_group_id=NULL WHERE user_id=?"
    ).bind(String(message.from.id)).run();
  }

  if (groupId) {
    await e.DB.prepare(
      "UPDATE share_link_sessions SET rejected_media_group_id=? WHERE user_id=?"
    ).bind(groupId, String(message.from.id)).run();
    await sendText(
      e,
      message.chat.id,
      "آلبوم چندرسانه‌ای دریافت شد، اما این نسخه فقط یک پیام مستقل را به یک لینک تبدیل می‌کند. آلبوم را جداگانه نفرست؛ یک پیام یا فایل تکی بفرست.\n\nبرای لغو هم /cancel را بفرست."
    );
    return out({ ok: true });
  }

  if (!hasCopyableContent(message)) {
    await sendText(
      e,
      message.chat.id,
      "این نوع پیام برای اشتراک پشتیبانی نمی‌شود. یک پیام متنی یا رسانهٔ معمولی ارسال کن."
    );
    return out({ ok: true });
  }

  return createShareLink(e, message);
}

export async function handle(e, update) {
  const query = update?.callback_query;
  if (query) {
    const data = String(query.data || "");
    if (!isAdmin(e, query.from?.id)) return out({ ok: true });
    if (data === "sharelink_open") return beginShareCreation(e, query);
    if (data === "sharelink_cancel") {
      await e.DB.prepare("DELETE FROM share_link_sessions WHERE user_id=?")
        .bind(String(query.from.id)).run();
      await tg(e, "answerCallbackQuery", { callback_query_id: query.id });
      await editOrSend(
        e,
        query,
        "✅ <b>ساخت لینک اشتراک لغو شد.</b>",
        { inline_keyboard: [[{ text: "🔙 پنل مدیریت", callback_data: "panel" }]] }
      );
      return out({ ok: true });
    }
    return null;
  }

  const message = update?.message;
  if (!message) return null;

  const payload = startPayload(message);
  if (payload.startsWith("share_")) return deliverShare(e, message, payload);

  return handleAdminMessage(e, message);
}
