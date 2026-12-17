// v1.39 (backlog B007, approved by the owner): willingness-to-pay test. OFF unless config.js has `boostTest: true`
// AND the database setting 'boost_test' is 'test' or 'live' (schema.sql section 29). Nothing is sold and no payment is taken.
// The owner of an open post sees "Boost (coming soon)". A tap is counted once per post; after it, four optional price
// questions (too cheap, a bargain, getting expensive, too expensive). Answers are stored without the person or the post.
import { countryOf } from "./i18n.js";

export const CURRENCY = { sa: { en: "SAR", ar: "ريال" }, ae: { en: "AED", ar: "درهم" }, pk: { en: "PKR", ar: "روبية" } };
export const PRICE_MAX = 100000;
export const TEXT = {
  en: {
    title: "Boost (coming soon)",
    intro: "Not available yet. We are asking whether people would want it: your post at the top of the list in your city for 7 days. Posting, matching and messages stay free.",
    btn: "I would use this", count: "If you tap, we count one tap for this post. Nothing is bought and nothing changes on your post.",
    thanks: "Thank you. Boost is not available yet, so nothing was bought and your post has not changed.",
    qTitle: "What would be a fair price?", qHelp: "Optional. For 7 days at the top of the list, in {c}. Whole numbers only. Your answers are saved without your name, account or post, so we cannot look them up or delete them later.",
    q: ["So cheap that you would doubt it", "A bargain", "Getting expensive, but you might still pay", "Too expensive to consider"],
    send: "Send my answers", done: "Thank you, your answers were sent.",
    errNum: "Please answer all four with whole numbers from 0 to 100000.", errOrder: "Each price should be the same as or higher than the one before it.", errSave: "That did not work. Please try again later."
  },
  ar: {
    title: "تمييز المنشور (قريباً)",
    intro: "هذه الخدمة غير متاحة بعد. نسأل فقط إن كان الناس يرغبون بها: منشورك في أعلى القائمة في مدينتك لمدة 7 أيام. النشر والمطابقة والرسائل تبقى مجانية.",
    btn: "سأستخدم هذه الخدمة", count: "إذا ضغطت فسنحسب ضغطة واحدة لهذا المنشور. لا يتم شراء أي شيء ولا يتغير منشورك.",
    thanks: "شكراً لك. الخدمة غير متاحة بعد، فلم يتم شراء أي شيء ولم يتغير منشورك.",
    qTitle: "ما السعر المناسب برأيك؟", qHelp: "اختياري. السعر مقابل 7 أيام في أعلى القائمة، بعملة: {c}. أرقام صحيحة فقط. تُحفظ إجاباتك بدون اسمك أو حسابك أو منشورك، لذلك لا يمكننا البحث عنها أو حذفها لاحقاً.",
    q: ["رخيص لدرجة تجعلك تشك في الخدمة", "سعر ممتاز", "بدأ يصبح غالياً لكن قد تدفعه", "غالٍ جداً ولن تفكر فيه"],
    send: "أرسل إجاباتي", done: "شكراً، وصلت إجاباتك.",
    errNum: "يرجى الإجابة عن الأسئلة الأربعة بأرقام صحيحة من 0 إلى 100000.", errOrder: "يجب أن يكون كل سعر مساوياً للسعر الذي قبله أو أعلى منه.", errSave: "لم يتم الحفظ. حاول مرة أخرى لاحقاً."
  }
};

// "١٩" and "19" are both read as 19; anything that is not a whole number gives NaN.
export function readPrice(s) {
  const x = String(s == null ? "" : s).trim().replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d));
  return /^\d{1,6}$/.test(x) && +x <= PRICE_MAX ? +x : NaN;
}
export function checkPrices(list) {
  if (list.length !== 4 || list.some(n => !Number.isInteger(n) || n < 0 || n > PRICE_MAX)) return "errNum";
  return list.every((n, i) => !i || n >= list[i - 1]) ? "" : "errOrder";
}

export async function mountBoost(box, c, { store, lang, esc, icon, needLogin }) {
  const X = TEXT[lang === "ar" ? "ar" : "en"], cc = countryOf(c.city), cur = CURRENCY[cc][lang === "ar" ? "ar" : "en"];
  const state = await store.boostState(c.id).catch(() => null);
  if (!state || !box.isConnected) return; // switched off in the database, or not reachable: show nothing
  const fail = (e, el) => { if (needLogin(e, "#case-" + c.id)) return; console.error(e); el.textContent = X.errSave; el.hidden = false; };
  const form = () => `<form class="stack" id="boostForm" novalidate><h4 style="margin:0">${esc(X.qTitle)}</h4>
      <p class="muted small" style="margin:0" id="boostHelp">${esc(X.qHelp.replace("{c}", cur))}</p>
      ${X.q.map((q, i) => `<label><span class="lbl">${esc(q)} <small class="opt">${esc(cur)}</small></span><input id="boostQ${i}" type="text" inputmode="numeric" maxlength="6" autocomplete="off" dir="ltr" aria-describedby="boostHelp boostErr"></label>`).join("")}
      <p class="err" id="boostErr" role="alert" hidden></p>
      <div><button class="btn sm" type="submit" id="boostSend">${esc(X.send)}</button></div></form>`;
  const draw = (focus) => {
    box.innerHTML = `<div class="panel stack" id="boostPanel"><h3>${icon("sparkle")} ${esc(X.title)}</h3>
      ${!state.tapped ? `<p class="muted" style="margin:0">${esc(X.intro)}</p><div><button class="btn" type="button" id="boostBtn">${esc(X.btn)}</button></div>
        <p class="muted small" style="margin:0">${esc(X.count)}</p><p class="err" id="boostErr" role="alert" hidden></p>`
      : `<p style="margin:0" id="boostSay" role="status" tabindex="-1">${esc(state.answered ? X.done : X.thanks)}</p>${state.answered ? "" : form()}`}</div>`;
    if (focus) document.getElementById("boostSay").focus();
    const btn = document.getElementById("boostBtn"), f = document.getElementById("boostForm");
    if (btn) btn.onclick = async () => {
      btn.disabled = true;
      try { await store.boostTap(c.id); state.tapped = true; draw(true); } catch (e) { btn.disabled = false; fail(e, document.getElementById("boostErr")); }
    };
    if (f) f.onsubmit = async ev => {
      ev.preventDefault();
      const err = document.getElementById("boostErr"), send = document.getElementById("boostSend");
      const prices = X.q.map((_, i) => readPrice(document.getElementById("boostQ" + i).value)), bad = checkPrices(prices);
      err.textContent = bad ? X[bad] : ""; err.hidden = !bad; if (bad) return;
      send.disabled = true;
      try { await store.boostAnswer(c.id, cc, prices); state.answered = true; draw(true); } catch (e) { send.disabled = false; fail(e, err); }
    };
  };
  draw(false);
}
