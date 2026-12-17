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

function audioFromMessage(message) {
  const audio = message?.audio;
  if (audio?.file_id) {
    return {
      mediaType: "audio",
      fileId: String(audio.file_id),
      title: String(audio.title || ""),
      performer: String(audio.performer || ""),
    };
  }

  const document = message?.document;
  if (!document?.file_id) return null;

  const mimeType = String(document.mime_type || "").toLowerCase();
  const fileName = String(document.file_name || "");
  const looksLikeAudio = mimeType.startsWith("audio/") ||
    /\.(aac|flac|m4a|mp3|ogg|opus|wav|wma)$/i.test(fileName);

  if (!looksLikeAudio) return null;

  return {
    mediaType: "document",
    fileId: String(document.file_id),
    title: "",
    performer: "",
  };
}

function randomShareCode() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("");
}

function parseStartCommand(message) {
  const parts = String(message?.text || "").trim().split(/\s+/);
  const command = String(parts[0] || "").split("@")[0].toLowerCase();
  if (command !== "/start") return null;
  return parts[1] || "";
}

async function deliverSharedMusic(e, message, payload) {
  if (message.chat?.type !== "private") return out({ ok: true });

  const code = String(payload).slice("music_".length);
  if (!/^[a-f0-9]{32}$/i.test(code)) {
    await sendText(e, message.chat.id, "❌ لینک موسیقی معتبر نیست.");
    return out({ ok: true });
  }

  let item;
  try {
    item = await e.DB.prepare(
      "SELECT media_type,file_id,caption,caption_entities,audio_title,audio_performer " +
      "FROM music_share_links WHERE share_code=?"
    ).bind(code.toLowerCase()).first();
  } catch (error) {
    console.error("[MUSIC_SHARE_LOOKUP]", error);
    await sendText(e, message.chat.id, "❌ دریافت موسیقی فعلاً در دسترس نیست. لطفاً کمی بعد دوباره امتحان کن.");
    return out({ ok: true });
  }

  if (!item) {
    await sendText(e, message.chat.id, "❌ این لینک پیدا نشد یا دیگر معتبر نیست.");
    return out({ ok: true });
  }

  const method = item.media_type === "document" ? "sendDocument" : "sendAudio";
  const mediaField = item.media_type === "document" ? "document" : "audio";
  const body = {
    chat_id: message.chat.id,
    [mediaField]: item.file_id,
    caption: String(item.caption || "")
  };

  try {
    const entities = JSON.parse(item.caption_entities || "[]");
    if (Array.isArray(entities) && entities.length) body.caption_entities = entities;
  } catch (error) {
    console.error("[MUSIC_SHARE_CAPTION_ENTITIES]", error);
  }

  if (item.media_type === "audio") {
    if (item.audio_title) body.title = item.audio_title;
    if (item.audio_performer) body.performer = item.audio_performer;
  }

  const sent = await tg(e, method, body);
  if (!sent?.ok) {
    console.error("[MUSIC_SHARE_DELIVERY]", JSON.stringify(sent));
    await sendText(e, message.chat.id, "❌ ارسال این موسیقی ناموفق بود. ممکن است فایل دیگر از طریق تلگرام در دسترس نباشد.");
  }

  return out({ ok: true });
}

async function createMusicShare(e, message, media) {
  const caption = String(message.caption || "");
  if (!caption.trim()) {
    await sendText(
      e,
      message.chat.id,
      "برای ساخت لینک، فایل موسیقی را همراه با کپشن اختصاصی در همان پیام بفرست."
    );
    return out({ ok: true });
  }

  if (caption.length > 1024) {
    await sendText(e, message.chat.id, "❌ کپشن بیش از حد طولانی است؛ حداکثر ۱۰۲۴ نویسه پذیرفته می‌شود.");
    return out({ ok: true });
  }

  const entities = Array.isArray(message.caption_entities) ? message.caption_entities : [];
  let code = "";

  try {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      code = randomShareCode();
      try {
        await e.DB.prepare(
          "INSERT INTO music_share_links " +
          "(share_code,media_type,file_id,caption,caption_entities,audio_title,audio_performer) " +
          "VALUES(?,?,?,?,?,?,?)"
        ).bind(
          code,
          media.mediaType,
          media.fileId,
          caption,
          JSON.stringify(entities),
          media.title || null,
          media.performer || null
        ).run();
        break;
      } catch (error) {
        const messageText = String(error?.message || "");
        const isCollision = /UNIQUE constraint failed/i.test(messageText);
        if (!isCollision || attempt === 2) throw error;
        code = "";
      }
    }

    if (!code) throw new Error("MUSIC_SHARE_CODE_UNAVAILABLE");
  } catch (error) {
    console.error("[MUSIC_SHARE_CREATE]", error);
    await sendText(
      e,
      message.chat.id,
      "❌ ثبت موسیقی انجام نشد. بررسی کن که مهاجرت دیتابیسِ لینک‌های موسیقی اجرا شده باشد."
    );
    return out({ ok: true });
  }

  const username = String(e.BOT_USERNAME || "CercisGardenbot").replace(/^@/, "");
  const url = "https://t.me/" + username + "?start=music_" + code;
  const sent = await sendText(
    e,
    message.chat.id,
    "✅ <b>لینک اختصاصی موسیقی ساخته شد.</b>\n\n" +
      url +
      "\n\nهرکس این لینک را در تلگرام باز کند و ربات را Start کند، موسیقی با همین کپشن برایش ارسال می‌شود.\n\n" +
      "📦 فایل صوتی در فضای ذخیره‌سازی سرسیس کپی نشده؛ فقط شناسهٔ فایل تلگرام و اطلاعات کپشن ثبت شده است.",
    {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [[{ text: "🔗 بازکردن لینک موسیقی", url }]]
      }
    }
  );

  if (!sent?.ok) console.error("[MUSIC_SHARE_LINK_SEND]", JSON.stringify(sent));
  return out({ ok: true });
}

export async function handle(e, update) {
  const message = update?.message;
  if (!message) return null;

  const payload = parseStartCommand(message);
  if (payload?.startsWith("music_")) {
    return deliverSharedMusic(e, message, payload);
  }

  if (
    message.chat?.type !== "private" ||
    !isAdmin(e, message.from?.id)
  ) {
    return null;
  }

  const media = audioFromMessage(message);
  if (!media) return null;

  // Preserve existing admin workflows that may be waiting for incoming media.
  const sessionChecks = [
    ["SELECT step FROM sessions WHERE user_id=?", "step"],
    ["SELECT field FROM bot_library_ui_sessions WHERE user_id=?", "field"],
    ["SELECT field FROM bot_start_menu_sessions WHERE user_id=?", "field"],
    ["SELECT step FROM quiz_admin_sessions WHERE user_id=?", "step"]
  ];
  for (const [sql, field] of sessionChecks) {
    try {
      const activeSession = await e.DB.prepare(sql).bind(message.from.id).first();
      if (activeSession?.[field]) return null;
    } catch {
      // Some optional admin session tables may not exist in older deployments.
    }
  }

  return createMusicShare(e, message, media);
}
