const tg=async(e,m,b={})=>(await fetch(`https://api.telegram.org/bot${e.BOT_TOKEN}/${m}`,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(b)})).json();
const resp=x=>new Response(JSON.stringify(x),{status:200,headers:{"content-type":"application/json"}});
const admin=(e,id)=>String(e.ADMIN_ID||"").split(",").map(x=>x.trim()).filter(Boolean).includes(String(id));
const esc=v=>String(v??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const panel={inline_keyboard:[
  [{text:"📚 تنظیمات کتابخانه",callback_data:"admin_section_library"}],
  [{text:"🎨 تنظیمات رابط کاربری",callback_data:"admin_section_ui"}],
  [{text:"🌱 پیش به سوی کمال",callback_data:"admin_section_growth"}],
  [{text:"🧰 قابلیت‌های کاربردی",callback_data:"admin_section_tools"}],
  [{text:"📁 تنظیمات پرونده‌ها",callback_data:"admin_section_dossiers"}],
  [{text:"📣 ارتباط با مخاطبین",callback_data:"admin_section_audience"}]
]};
const sections={
  library:{
    title:"📚 <b>تنظیمات کتابخانه</b>",
    description:"مدیریت موتور طبقه‌بندی و ساختار اطلاعات کتابخانه.",
    rows:[[{text:"⚙️ موتور پیشرفته طبقه‌بندی",callback_data:"classification_engine"}]]
  },
  ui:{
    title:"🎨 <b>تنظیمات رابط کاربری</b>",
    description:"شخصی‌سازی بخش‌های نمایشی ربات.",
    rows:[
      [{text:"🎛 شخصی‌سازی منوی شروع",callback_data:"startmenu_open",style:"primary"}],
      [{text:"🎨 شخصی‌سازی کتابخانه",callback_data:"libraryui_open",style:"success"}],
      [{text:"🧾 شخصی‌سازی محتوای دکمهٔ راهنما",callback_data:"startmenu_guide_content_open"}]
    ]
  },
  growth:{
    title:"🌱 <b>پیش به سوی کمال</b>",
    description:"ابزارهای توسعه، بازبینی و بهبود تجربهٔ Cercis.",
    rows:[
      [{text:"🎵 آزمایش تشخیص موسیقی",callback_data:"music_bridge_start"}],
      [{text:"🎧 ویرایش مشخصات موسیقی",callback_data:"music_tagger_open"}],
      [{text:"🧠 مدیریت سوال‌ها",callback_data:"quiz_panel"}],
      [{text:"🌱 از کاستی تا کمال",callback_data:"ideas"}]
    ]
  },
  tools:{
    title:"🧰 <b>قابلیت‌های کاربردی</b>",
    description:"دسترسی به ابزارهای مستقل و کاربردی ربات.",
    rows:[[{text:"🔗 ساخت لینک اشتراک محتوا",callback_data:"sharelink_open"}]]
  },
  dossiers:{
    title:"📁 <b>تنظیمات پرونده‌ها</b>",
    description:"ثبت، ویرایش و مدیریت پرونده‌های کتابخانه.",
    rows:[
      [{text:"➕ افزودن پرونده",callback_data:"add"}],
      [{text:"✏️ ویرایش پرونده",callback_data:"edit"}],
      [{text:"🗑 حذف پرونده",callback_data:"delete"}]
    ]
  },
  audience:{
    title:"📣 <b>ارتباط با مخاطبین</b>",
    description:"نمایش آمار و ارسال پیام به کاربران ربات.",
    rows:[
      [{text:"📊 آمار",callback_data:"stats"}],
      [{text:"📢 پیام همگانی",callback_data:"broadcast"}]
    ]
  }
};async function q1(e,sql,...b){try{return await e.DB.prepare(sql).bind(...b).first()}catch{return null}}
async function qall(e,sql,...b){try{return(await e.DB.prepare(sql).bind(...b).all()).results||[]}catch{return[]}}
async function n(e,sql,...b){const r=await q1(e,sql,...b);return Number(r?.n||0)}
async function stats(e,q){
  const users=await n(e,"SELECT COUNT(*) n FROM users");
  const tracks=await n(e,"SELECT COUNT(*) n FROM tracks");
  const flashTracks=await n(e,"SELECT COUNT(*) n FROM tracks WHERE display_mode='flashcard'");
  const sessions=await n(e,"SELECT COUNT(*) n FROM sessions WHERE step IS NOT NULL AND TRIM(step)!='' AND (updated_at IS NULL OR updated_at >= datetime('now','-30 minutes'))");
  const pendingShortcomings=await n(e,"SELECT COUNT(*) n FROM improvement_ideas WHERE COALESCE(status,'backlog')='backlog'");
  const requests=await n(e,"SELECT COUNT(*) n FROM information_requests WHERE status='pending'");
  const posts=await qall(e,"SELECT t.id,t.title,t.url,COALESCE(SUM(s.count),0) activity FROM tracks t LEFT JOIN usage_stats s ON s.key='post:'||t.id GROUP BY t.id,t.title,t.url ORDER BY activity DESC,t.id DESC LIMIT 3");
  const medals=["🥇","🥈","🥉"];
  const top=posts.length?posts.map((r,i)=>`${medals[i]} <b>${esc(r.title||`پرونده #${r.id}`)}</b> — <b>${Number(r.activity||0)}</b> فعالیت\n🔗 <a href="${esc(r.url||"")}">مشاهده پست اصلی</a>`).join("\n\n"):"هنوز فعالیتی برای رتبه‌بندی ثبت نشده است.";
  const text=`📊 <b>آمار کامل 𝐂𝐞𝐫𝐜𝐢𝐬</b>\n\n`+
    `👥 <b>کاربران</b>: ${users}\n`+
    `📚 <b>پرونده‌های ثبت‌شده</b>: ${tracks}\n`+
    `🃏 <b>پرونده‌های فلش‌کارتی</b>: ${flashTracks}\n`+
    `📩 <b>درخواست‌های ثبت اطلاعات فعال</b>: ${requests}\n`+
    `🟡 <b>نشست‌های فعال</b>: ${sessions}\n`+
    `⏳ <b>کاستی‌های در انتظار بررسی</b>: ${pendingShortcomings}\n\n`+
    `🏆 <b>سه پرونده با بیشترین فعالیت</b>\n\n${top}`;
  return edit(e,q,text,{inline_keyboard:[[{text:"🔄 به‌روزرسانی آمار",callback_data:"stats"}],[{text:"🔙 پنل مدیریت",callback_data:"panel"}]]})
}
async function edit(e,q,text,markup){const r=await tg(e,"editMessageText",{chat_id:q.message.chat.id,message_id:q.message.message_id,text,parse_mode:"HTML",reply_markup:markup});return resp(r)}
export default{async fetch(req,e){let u;try{u=await req.clone().json()}catch{return new Response("ok")};const q=u?.callback_query,m=u?.message,id=q?.from?.id||m?.from?.id;if(!admin(e,id))return new Response("ok");const c=q?.message?.chat?.id||m?.chat?.id,mid=q?.message?.message_id;if(q?.id)await tg(e,"answerCallbackQuery",{callback_query_id:q.id});if(q?.data==="stats"||q?.data==="stats_inline")return stats(e,q);if(q?.data?.startsWith("admin_section_")){const key=q.data.slice("admin_section_".length),section=sections[key];if(!section)return resp(await tg(e,"editMessageText",{chat_id:c,message_id:mid,text:"❌ این بخش پیدا نشد.",parse_mode:"HTML",reply_markup:panel}));return edit(e,q,section.title+"\\n\\n"+section.description,{inline_keyboard:[...section.rows,[{text:"🔙 پنل مدیریت",callback_data:"panel"}]]})}if(q?.data==="panel")return resp(await tg(e,"editMessageText",{chat_id:c,message_id:mid,text:"👑 <b>پنل مدیریت 𝐂𝐞𝐫𝐜𝐢𝐬🤖</b>",parse_mode:"HTML",reply_markup:panel}));const body={chat_id:c,text:"👑 <b>پنل مدیریت 𝐂𝐞𝐫𝐜𝐢𝐬🤖</b>",parse_mode:"HTML",reply_markup:panel};if(q?.id)return resp(await tg(e,"editMessageText",{...body,message_id:mid}));return resp(await tg(e,"sendMessage",body))}};