// Privacy notice and terms (Arabic + English). v1.24 (owner decision 2026-12-05): the country-specific parts follow the visitor's
// chosen country: Saudi Arabia (PDPL, SDAIA), the UAE (Federal Decree-Law No. 45 of 2021; v1.31: the supervising authority is named neutrally until a lawyer confirms it) or Pakistan (no general
// data protection law in force yet; PECA 2016). Information, not legal advice: the UAE and Pakistan wording waits for lawyer review.
// Change NOTICE_VERSION whenever the meaning changes: signed-in users are then asked to accept again.
// Rule (v1.31, B20261207112016): NOTICE_DATE is the real release date of the wording, never a future date, and NOTICE_VERSION
// starts with it (add a letter when the wording changes twice on one day). The pages show "Updated <date> (version id ...)".
import { getCountry } from "./i18n.js";
export const NOTICE_DATE = "2026-12-28";
export const NOTICE_VERSION = "2026-12-28b"; // v1.46 public map of posts (opt-out; posts before v1.46 off); v1.47 verified partners, v1.48 match alerts and neighbour helpers (same release); v1.44 sightings may be shown on the post as "seen here again"; v1.25 reunion stories; v1.30 map pins ~100 m; v1.31 neutral UAE authority wording; v1.36 consent records + unsent drafts
export function noticeUpdated(lang) {
  let d = NOTICE_DATE;
  try { d = new Intl.DateTimeFormat(lang === "ar" ? "ar-u-ca-gregory-nu-latn" : "en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(NOTICE_DATE + "T12:00:00Z")); } catch (e) { /* keep ISO date */ }
  return lang === "ar" ? `آخر تحديث ${d} (رقم الإصدار <bdi class="nowrap">${NOTICE_VERSION}</bdi>)` : `Updated ${d} (version id <bdi class="nowrap">${NOTICE_VERSION}</bdi>)`;
}

// The parts of the notice and terms that differ by country.
const LAW = {
  sa: {
    en: { intro: "Written in plain language under Saudi Arabia's Personal Data Protection Law (PDPL).",
      transferH: "Transfers outside Saudi Arabia",
      transfer: r => `Data is stored on Supabase servers in ${r}, which is outside the Kingdom. We transfer only the minimum needed to provide the service to you, with the safeguards required by the Saudi regulation on transferring personal data outside the Kingdom.`,
      complain: "You may also complain to the Saudi Data and AI Authority (SDAIA).",
      breach: "If a breach could harm you, we will notify SDAIA within 72 hours of becoming aware of it, and tell you without undue delay.",
      law: "These terms are governed by the laws of Saudi Arabia." },
    ar: { intro: "نكتب هذه السياسة بلغة بسيطة وفق نظام حماية البيانات الشخصية في المملكة العربية السعودية.",
      transferH: "النقل خارج المملكة",
      transfer: r => `تُحفظ البيانات على خوادم Supabase في ${r}، أي خارج المملكة. ننقل فقط الحد الأدنى اللازم لتقديم الخدمة لك، ونعتمد الضمانات التي تتطلبها لائحة نقل البيانات الشخصية خارج المملكة.`,
      complain: "ويحق لك تقديم شكوى إلى الهيئة السعودية للبيانات والذكاء الاصطناعي (سدايا).",
      breach: "إذا حدث تسريب قد يضر بك فسنبلغ سدايا خلال 72 ساعة من علمنا به ونبلغك دون تأخير.",
      law: "تخضع هذه الشروط لأنظمة المملكة العربية السعودية." } },
  ae: {
    en: { intro: "Written in plain language under the UAE Federal Decree-Law No. 45 of 2021 on the Protection of Personal Data (PDPL).",
      transferH: "Transfers outside the UAE",
      transfer: r => `Data is stored on Supabase servers in ${r}, which is outside the UAE. We transfer only the minimum needed to provide the service to you, on the basis of your consent and with the safeguards the UAE law requires for transfers abroad.`,
      complain: "You may also complain to the competent UAE data protection authority.",
      breach: "If a breach could harm you, we will notify the competent UAE data protection authority as the law requires, and tell you without undue delay.",
      law: "These terms are governed by the laws of the United Arab Emirates." },
    ar: { intro: "نكتب هذه السياسة بلغة بسيطة وفق المرسوم بقانون اتحادي رقم 45 لسنة 2021 بشأن حماية البيانات الشخصية في دولة الإمارات.",
      transferH: "النقل خارج الإمارات",
      transfer: r => `تُحفظ البيانات على خوادم Supabase في ${r}، أي خارج دولة الإمارات. ننقل فقط الحد الأدنى اللازم لتقديم الخدمة لك، بناءً على موافقتك ومع الضمانات التي يتطلبها القانون الإماراتي للنقل إلى الخارج.`,
      complain: "ويحق لك تقديم شكوى إلى الجهة المختصة بحماية البيانات في دولة الإمارات.",
      breach: "إذا حدث تسريب قد يضر بك فسنبلغ الجهة المختصة بحماية البيانات في دولة الإمارات وفق ما يتطلبه القانون، ونبلغك دون تأخير.",
      law: "تخضع هذه الشروط لقوانين دولة الإمارات العربية المتحدة." } },
  pk: {
    en: { intro: "Written in plain language. Pakistan does not yet have a general personal data protection law in force; we give you the same protections and rights as everyone else who uses the service, and the Prevention of Electronic Crimes Act 2016 applies.",
      transferH: "Transfers outside Pakistan",
      transfer: r => `Data is stored on Supabase servers in ${r}, which is outside Pakistan. We transfer only the minimum needed to provide the service to you, on the basis of your consent.`,
      complain: "If you are not happy with our answer, you may also contact the relevant authorities in Pakistan.",
      breach: "If a breach could harm you, we will tell you without undue delay.",
      law: "These terms are governed by the laws of Pakistan." },
    ar: { intro: "نكتب هذه السياسة بلغة بسيطة. لا يوجد في باكستان حتى الآن قانون عام نافذ لحماية البيانات الشخصية؛ ونمنحك الحماية والحقوق نفسها التي نمنحها لكل مستخدمي الخدمة، ويسري قانون منع الجرائم الإلكترونية لعام 2016.",
      transferH: "النقل خارج باكستان",
      transfer: r => `تُحفظ البيانات على خوادم Supabase في ${r}، أي خارج باكستان. ننقل فقط الحد الأدنى اللازم لتقديم الخدمة لك، بناءً على موافقتك.`,
      complain: "وإذا لم يرضك ردنا فيمكنك أيضاً التواصل مع الجهات المختصة في باكستان.",
      breach: "إذا حدث تسريب قد يضر بك فسنبلغك دون تأخير.",
      law: "تخضع هذه الشروط لقوانين باكستان." } }
};
const COUNTRY_NAME = { sa: { en: "Saudi Arabia", ar: "السعودية" }, ae: { en: "the United Arab Emirates", ar: "الإمارات" }, pk: { en: "Pakistan", ar: "باكستان" } };
const lawFor = (lang, country) => { const c = LAW[country] ? country : "sa"; return { c, ...LAW[c][lang === "ar" ? "ar" : "en"] }; };
const whichVersion = (lang, c) => lang === "ar"
  ? `<p class="muted" id="legalCountry">هذه نسخة ${COUNTRY_NAME[c].ar}. لعرض نسخة دولة أخرى غيّر الدولة أعلى الصفحة.</p>`
  : `<p class="muted" id="legalCountry">This is the version for ${COUNTRY_NAME[c].en}. To see another country's version, change the country at the top of the page.</p>`;

const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// v1.39 (B007): shown only while the price test is switched on (config.js boostTest). Switching it on changes the notice, so
// move NOTICE_DATE and NOTICE_VERSION in the same release.
const boostRow = (lang, cfg) => cfg.boostTest !== true ? "" : lang === "ar"
  ? `
  <tr><td>اختبار «تمييز المنشور (قريباً)»</td><td>إذا ضغطت الزر نحفظ أنك ضغطته لهذا المنشور (ويُحذف ذلك مع المنشور) ونزيد عدّاداً حسب الشهر والمدينة ونوع المنشور. وإجاباتك الاختيارية عن الأسعار تُحفظ مع الشهر والدولة ونوع المنشور فقط، بدون حسابك أو منشورك، لذلك لا يمكن البحث عنها أو حذفها لاحقاً. الغرض: معرفة هل يرغب الناس بهذه الخدمة</td><td>اختياري</td></tr>`
  : `
  <tr><td>"Boost (coming soon)" test</td><td>If you tap the button, we record that it was tapped for this post (deleted with the post) and add one to a count by month, city and type of post. Your optional price answers are saved only with the month, country and type of post, without your account or post, so they cannot be looked up or deleted later. Purpose: to learn whether people want this service</td><td>Optional</td></tr>`;

export function privacyHtml(lang, cfg, country = getCountry()) {
  const X = lawFor(lang, country);
  const op = esc(cfg.operatorName || (lang === "ar" ? "[اسم المشغّل]" : "[operator name]"));
  const mail = esc(cfg.contactEmail || (lang === "ar" ? "[البريد الإلكتروني للتواصل]" : "[contact email]"));
  const region = esc(cfg.dataRegion || (lang === "ar" ? "[منطقة الخوادم]" : "[server region]"));
  if (lang === "ar") return `
  <p class="muted" id="noticeVer">${noticeUpdated("ar")}. ${X.intro}</p>${whichVersion(lang, X.c)}
  <h2>من نحن</h2><p>يشغّل ${op} خدمة «مفقودات الحيوانات الأليفة»، وهي خدمة مجانية لمساعدة الناس على إيجاد حيواناتهم المفقودة. للتواصل بخصوص بياناتك: <bdi>${mail}</bdi>.</p>
  <h2>ما البيانات التي نجمعها ولماذا</h2>
  <table class="legal"><tr><th>البيانات</th><th>الغرض</th><th>إلزامية؟</th></tr>
  <tr><td>بريدك ومعرّف حسابك في Google</td><td>تسجيل الدخول وحماية المنشورات من إساءة الاستخدام</td><td>نعم، للنشر والمراسلة فقط</td></tr>
  <tr><td>منشوراتك: صور الحيوان والوصف والحي والتاريخ ودبوس الخريطة الاختياري (مقرّباً إلى نحو 100 متر)</td><td>عرضها للعامة ومطابقة الحيوانات المفقودة والمعثور عليها. إذا أضفت دبوساً على الخريطة، يظهر منشورك أيضاً على الخريطة العامة للحيوانات المفقودة والموجودة بدقة 100 متر تقريباً وليس في المكان الدقيق، إلا إذا اخترت «لا تُظهر منشوري على الخريطة». وفي هذه الحالة يُظهر المنشور منطقة تقريبية بنحو 1 كم فقط، ويبقى دبوسك خاصاً. وتُحسب المنشورات التي ليس لها دبوس على مستوى الحي فقط</td><td>الصورة واللون والتاريخ نعم، والباقي اختياري</td></tr>
  <tr><td>رقم واتساب</td><td>يظهر على منشورك فقط إذا أضفته</td><td>اختياري</td></tr>
  <tr><td>قصة العودة</td><td>نص قصير تكتبه بعد عودة حيوانك، والصورة الأولى للمنشور إن اخترتها، ووقت موافقتك وإصدار نصها. تظهر للجميع في الصفحة الرئيسية وفي المنشور ما دام بحالة «عاد لأهله»، بدون بريدك أو رقمك</td><td>اختيارية، بموافقة منفصلة</td></tr>
  <tr><td>الرسائل الخاصة</td><td>تمكين التواصل بين الطرفين</td><td>اختيارية</td></tr>
  <tr><td>المشاهدات التي ترسلها («رأيت هذا الحيوان»)</td><td>المنطقة والوقت والملاحظة القصيرة ونقطة الخريطة الاختيارية التي تضيفها إلى منشور فقدان، ليتابعها صاحب المنشور. لا يراها إلا أنت وصاحب المنشور والمشرفون. وإذا اختار صاحب المنشور «استخدمه كآخر مكان شوهد فيه»، تُعرض المنطقة والتاريخ ونقطة الخريطة المقرّبة (دون ملاحظتك أو حسابك) في المنشور، مع توضيح أنها بلاغ من زائر</td><td>اختيارية</td></tr>
  <tr><td>البلاغات التي ترسلها</td><td>السبب الذي تكتبه ووقته والمنشور أو الرسالة التي أبلغت عنها، ليتحقق منها المشرفون</td><td>اختيارية</td></tr>
  <tr><td>«بصمات» الصور</td><td>أرقام يصنعها الذكاء الاصطناعي على جهازك من صور الحيوان لمطابقة الصور</td><td>تُصنع تلقائياً من صور الحيوان</td></tr>
  <tr><td>سجل الموافقات (رقم إصدار الإشعار والدولة والوقت، والمنشور الذي أُعطيت له موافقة النشر) وطلبات الخصوصية</td><td>إثبات موافقتك وتنفيذ طلباتك</td><td>نعم</td></tr>
  <tr><td>عدّادات الحد اليومي</td><td>عدد المنشورات والمشاهدات التي أنشأتها اليوم وتاريخ اليوم فقط (بدون أي محتوى)، لمنع الرسائل المزعجة حتى عند حذف المنشورات، وعدد إعلانات التبني هذا الشهر</td><td>تُنشأ تلقائياً</td></tr>
  <tr><td>طلبات الرعاية وعروض المساعدة</td><td>نوع الحيوان والتواريخ والمدينة والحي (بدون أي عنوان) وما يحتاجه الحيوان، وملاحظة عرض المساعدة ورسالة الشكر الاختيارية، لربط الجيران لرعاية مجانية. يرى العامة الطلبات المفتوحة، ولا يرى العروض إلا صاحب الطلب</td><td>اختيارية</td></tr>
  <tr><td>إعلانات التبني وطلبات التبني</td><td>صور الحيوان وعمره وجنسه وتطعيمه وتعقيمه وطباعه والمدينة والحي، وبصمة صغيرة للصورة لكشف الصور المكررة؛ وفي طلب التبني نوع السكن والحيوانات الأخرى والخبرة. يرى العامة الإعلانات المفتوحة، ولا يرى الطلبات إلا صاحب الإعلان</td><td>اختيارية</td></tr>
  <tr><td>المحادثات الخاصة للرعاية والتبني</td><td>الرسائل ونقطة الخريطة أو وصف المكان إن اخترت مشاركته، بينك وبين الطرف الآخر فقط (بعد قبول العرض أو اختيار المتبني)</td><td>اختيارية</td></tr>
  <tr><td>تقييمات العيادات والأماكن المقترحة</td><td>النجوم والتعليق (تظهر للعامة بدون بريدك)، وبيانات المكان الذي تقترحه (الاسم والنوع والحي وهاتف العيادة والساعات ونقطة الخريطة) ليراجعه المشرف</td><td>اختيارية</td></tr>
  <tr><td>صفة الشريك الموثّق (للشركاء المدعوّين فقط)</td><td>العيادات البيطرية ومتاجر الحيوانات ومجموعات الإنقاذ وفرق البلديات التي دعاها مشغّل الموقع: أن حسابك شريك موثّق، واسم الجهة الذي وافقت على إظهاره، ومتى أُرسلت الدعوة ومتى قُبلت ومتى انتهت. تظهر على منشوراتك عن الحيوانات الموجودة شارة «شريك موثّق». لا يرى الشركاء الموثّقون أي بيانات شخصية لا يراها باقي الزوار. تبقى صفة الشريك حتى يزيلها المشغّل أو تتنازل عنها أو تحذف حسابك، وتُحذف الدعوات غير المستخدمة عند انتهاء صلاحيتها بعد 7 أيام، ويُحذف سجل منح الصفة وإزالتها بعد 365 يوماً من انتهائها</td><td>فقط إذا قبلت دعوة</td></tr>
  <tr><td>تنبيهات التطابق (اختيارية)</td><td>إذا فعّلت «نبّهني عند تطابق 90٪ أو أكثر» في منشورك وسمحت بالإشعارات: عنوان إشعارات لهذا الجهاز والمتصفح (عنوان ويب ومفاتيح ينشئها متصفحك)، ومعرّف حسابك، والمنشور المعني، وقائمة بالتنبيهات المرسلة (أي منشور والنسبة والوقت) حتى لا يتكرر التنبيه ولا يزيد على 3 في اليوم</td><td>اختيارية، تُختار على كل جهاز</td></tr>
  <tr><td>تنبيهات مساعدي الحي (اختيارية)</td><td>إذا أصبحت مساعداً في حيّك: الأحياء وأنواع الحيوانات التي اخترتها وعنوان إشعارات لهذا الجهاز، لإبلاغك فقط بالمنشورات الجديدة عن حيوانات مفقودة هناك. لا يرى أحياءك أي مستخدم آخر أو شريك أو مشرف</td><td>اختيارية</td></tr>
  <tr><td>البلاغات عن الرعاية والتبني والمحادثات والتقييمات</td><td>السبب والوقت والعنصر المُبلَّغ عنه، ليتحقق منه المشرفون</td><td>اختيارية</td></tr>${boostRow(lang, cfg)}</table>
  <p>مساعد «المساعدة» يجيب من قائمة ثابتة داخل الموقع: أسئلتك تبقى على جهازك ولا تُحفظ ولا تُرسل إلى أي مكان، ولا تُستخدم أي خدمة ذكاء اصطناعي. وفي صفحة الأطباء يبقى موقعك («استخدم موقعي») في متصفحك ولا يُحفظ. وأزرار خرائط Google وOpenStreetMap روابط عادية تفتح تلك المواقع، وقائمة الأماكن من ملف ثابت في الموقع (بيانات OpenStreetMap) دون الاتصال بهم.</p>
  <p>لا نستخدم ملفات تعريف للإعلانات أو التتبع، ولا نبيع بياناتك. نحفظ جلسة الدخول في متصفحك فقط. ونخمّن دولتك من المنطقة الزمنية لجهازك داخل متصفحك، ونحفظ اختيارك في متصفحك فقط: لا نستخدم موقعك أو عنوان IP لذلك. وإذا بدأت بلاغاً أو ملصقاً ولم تُكمله، يُحفظ ما كتبته (ومنه رقم واتساب أو دبوس الخريطة) في متصفحك فقط لمدة أقصاها 7 أيام ثم يُحذف، ولا يُرسل إلينا. ويتذكر متصفحك أيضاً وقت آخر زيارة لك وعلامات قوائم التحقق في الرعاية والتبني، دون أي بيانات تواصل. ملفات الحيوانات: إذا حفظت ملفاً لحيوانك (صوراً وتفاصيل) قبل أن يضيع، يبقى في هذا المتصفح على جهازك فقط، ولا يُرسل إلينا شيء حتى تختار نشره. يمكنك حذفه في أي وقت من «حيواناتي»، ومسح بيانات المتصفح يحذفه أيضاً. رعاية الحيوان وبطاقة رعايته (منذ الإصدار 1.52): مواعيد الرعاية والتذكيرات والتكاليف ومخزون الطعام واسم المالك ورقم الشريحة الذي تكتبه لبطاقة الرعاية تُحفظ بالطريقة نفسها، في هذا المتصفح فقط، ولا يُرسل إلينا شيء. وملف التقويم الذي تنزّله يبقى على جهازك. بطاقات الطوق: إذا أضاف من وجد الحيوان رمز البطاقة إلى منشوره، نحفظ صيغة مشفّرة من الرمز فقط، ويبقى الرمز نفسه على البطاقة المطبوعة وفي متصفحك.</p>
  <h2>الأساس النظامي</h2><p>نعالج بياناتك بناءً على موافقتك: عند إنشاء الحساب، وعند نشر كل منشور، وبموافقة منفصلة لإظهار رقم واتساب، وبموافقة منفصلة لنشر قصة العودة. يمكنك سحب موافقتك في أي وقت من «حسابي».</p>
  <h2>من يرى البيانات أو يعالجها</h2>
  <ul><li><b>العامة:</b> محتوى منشوراتك فقط (بدون بريدك)، وقصة العودة إن نشرتها.</li>
  <li><b>مقدمو الخدمة نيابة عنا:</b> Supabase (قاعدة البيانات وتخزين الصور)، Google (تسجيل الدخول)، Cloudflare (استضافة الموقع وإحصاءات الزيارات بدون ملفات تعريف الارتباط: تُحسب الزيارات بشكل إجمالي دون التعرف عليك). وعند استخدام الخريطة أو الذكاء الاصطناعي يحمّل متصفحك صور الخرائط من OpenStreetMap ونموذج الذكاء الاصطناعي من Hugging Face وjsDelivr دون إرسال بياناتك الشخصية. وإذا بحثت عن عنوان، يرسل متصفحك الكلمات التي كتبتها أو نقطة الخريطة إلى خدمة Nominatim التابعة لـ OpenStreetMap لإيجاد المكان، دون اسمك أو بريدك. ولا يُستخدم موقع جهازك إلا إذا ضغطت «استخدم موقعي» ووافقت في المتصفح، ويُستخدم فقط لوضع الدبوس الذي يمكنك تحريكه أو إزالته قبل النشر. ويُحفظ الدبوس المنشور ويُعرض مقرّباً إلى نحو 100 متر، لا في النقطة الدقيقة.</li>
  <li><b>مسؤول الموقع</b> (الجهة المشغّلة المذكورة أعلاه) يمكنه أن يرى، لحماية الموقع ومساعدتك: البريد الإلكتروني لكل حساب، وتاريخ إنشائه وآخر تسجيل دخول له، وهل وافق على هذه السياسة، وقائمة بما فعله في الموقع (المنشورات والمشاهدات والبلاغات وطلبات الرعاية وعروضها وإعلانات التبني وطلباته والتقييمات، ومتى أُرسلت الرسائل وإلى أي حساب). ولا يرى المسؤول نص أي رسالة أبداً، إلا إذا أبلغ عنها من استلمها.</li>
  <li><b>المشرفون:</b> يطّلعون على المنشورات والرسائل المبلّغ عنها فقط للتحقق من البلاغ، وعلى المنشورات التي أوقفها الموقع للمراجعة، وعلى المشاهدات عند الحاجة للتحقق من إساءة الاستخدام.</li>
  <li><b>صاحب منشور الفقدان:</b> يرى المشاهدات التي تُرسل عن منشوره (المنطقة والوقت والملاحظة ونقطة الخريطة)، ولا يرى بريد المرسل.</li>
  <li><b>الرعاية والتبني:</b> يرى صاحب الطلب أو الإعلان العروض والطلبات المرسلة إليه؛ والمحادثة الخاصة لا يراها إلا الطرفان، ويرى المشرفون رسالة المحادثة فقط إذا أبلغ عنها من استلمها. والعناصر التي تذكر المال أو حيواناً برياً تنتظر المشرف.</li>
  <li><b>التنبيهات:</b> تُرسَل التنبيهات عبر خدمة الإشعارات الخاصة بمتصفحك (مثل Google لـ Chrome وAndroid، وApple لـ Safari وiPhone، وMozilla لـ Firefox، وMicrosoft لـ Edge)، وقد تكون خارج دولتك. التنبيه مشفّر فلا تستطيع هذه الخدمات قراءته، ولا ترى إلا عنوان الإشعارات ووقت إرسال التنبيه. يمكنك إيقاف التنبيهات في أي وقت من المنشور أو من «حسابي»، أو منع الإشعارات من إعدادات متصفحك.</li></ul>
  <h2>${X.transferH}</h2><p>${X.transfer(region)}</p>
  <h2>مدة الاحتفاظ</h2><ul><li>تُغلق المنشورات المفتوحة تلقائياً بعد 120 يوماً.</li><li>تُحذف المنشورات المغلقة أو التي عاد أصحابها أو التي أخفاها المشرفون بعد 365 يوماً من تاريخ نشرها، وتُحذف الرسائل والبلاغات بعد 365 يوماً من إرسالها، ويُحذف سجل المنشورات التي أخفاها المشرفون بعد 365 يوماً.</li><li>تُحذف المشاهدات مع منشورها، أو بعد 365 يوماً من إرسالها، أو عند حذف حساب مرسلها. ويمكن لمرسلها حذفها في أي وقت، ولصاحب المنشور إخفاؤها.</li><li>تُغلق طلبات الرعاية تلقائياً بعد تاريخ انتهائها، وإعلانات التبني بعد 120 يوماً. وتُحذف طلبات الرعاية وإعلانات التبني المغلقة أو المكتملة أو المخفية مع عروضها وطلباتها ومحادثاتها بعد 365 يوماً من إغلاقها، وتُحذف رسائل المحادثات والبلاغات بعد 365 يوماً من إرسالها، والأماكن المقترحة المرفوضة بعد 365 يوماً من مراجعتها. ويبقى تقييمك حتى تغيّره أو تحذفه أو تحذف حسابك.</li><li>تُستبدل عدّادات الحد اليومي كل يوم وتُحذف مع حسابك.</li><li>تختفي قصة العودة إذا أُعيد فتح المنشور، وتُحذف عندما تحذفها أنت، أو عند حذف المنشور (منك أو بعد 365 يوماً من نشره)، أو مع حسابك.</li><li>يمكنك حذف أي منشور أو حسابك كاملاً في أي وقت.</li><li>يبقى حسابك حتى تحذفه أنت، ولا يُحذف تلقائياً إذا لم تستخدمه.</li><li>يُحتفظ بسجل إجراءات الخصوصية 5 سنوات دون بيانات أخرى، لإثبات الالتزام.</li><li>تُحذف عناوين الإشعارات واختيارات مساعد الحي بعد 90 يوماً ما لم تجدّدها، أو عند إيقاف التنبيهات، أو إغلاق المنشور أو حذفه، أو عندما تُبلغنا خدمة إشعارات متصفحك بأن العنوان لم يعد يعمل، أو عند حذف حسابك. وتُحذف قائمة التنبيهات المرسلة مع المنشور أو بعد 90 يوماً.</li></ul>
  <h2>حقوقك</h2><ul><li>أن تُبلَّغ بكيفية استخدام بياناتك (هذه الصفحة).</li><li>الاطلاع والحصول على نسخة: «تنزيل بياناتي» في صفحة «حسابي» (منشوراتك ورسائلك وموافقاتك وبلاغاتك ومشاهداتك وبصمات صورك، وطلبات الرعاية وعروضك وإعلانات التبني وطلباتك والمحادثات والتقييمات والأماكن التي اقترحتها وقصص العودة).</li><li>التصحيح: عدّل منشوراتك في أي وقت.</li><li>الإتلاف: احذف منشوراتك أو حسابك.</li><li>سحب الموافقة في أي وقت.</li></ul>
  <p>يمكنك أيضاً مراسلتنا على <bdi>${mail}</bdi>، ونرد خلال 30 يوماً. ${X.complain}</p>
  <h2>الأمان والتسريبات</h2><p>نستخدم اتصالات مشفّرة وقواعد صلاحيات في قاعدة البيانات وصلاحيات إشراف محدودة. ${X.breach}</p>
  <h2>العمر</h2><p>الخدمة لمن هم في عمر 18 سنة فأكثر. إذا كان عمرك أقل من 18 فاطلب من أحد والديك النشر عنك.</p>
  <h2>نصيحة للصور</h2><p>صوّر الحيوان فقط. تجنب ظهور وجوه الناس وأرقام المنازل ولوحات السيارات.</p>
  <h2>التغييرات</h2><p>إذا غيّرنا هذه السياسة تغييراً مهماً فسنعرض الإصدار الجديد ونطلب موافقتك مرة أخرى.</p>`;
  return `
  <p class="muted" id="noticeVer">${noticeUpdated("en")}. ${X.intro}</p>${whichVersion(lang, X.c)}
  <h2>Who we are</h2><p>Lost Pet Finder is a free service run by ${op} to help people find lost pets. For anything about your data: <bdi>${mail}</bdi>.</p>
  <h2>What we collect and why</h2>
  <table class="legal"><tr><th>Data</th><th>Why</th><th>Required?</th></tr>
  <tr><td>Your Google email and account ID</td><td>To sign you in and protect posts from misuse</td><td>Only to post or send messages</td></tr>
  <tr><td>Your posts: pet photos, description, area, date, optional map pin (rounded to about 100 m)</td><td>To show them publicly and match lost and found pets. If you add a map pin, your post also appears on the public map of lost and found pets, at about 100 m and never at the exact spot, unless you choose "Don't show my post on the map". If you choose that, the post itself shows only a rough area of about 1 km; your pin stays private. Posts without a pin are counted by district only</td><td>Photo, colour and date yes; the rest optional</td></tr>
  <tr><td>WhatsApp number</td><td>Shown on your post only if you add it</td><td>Optional</td></tr>
  <tr><td>Reunion story</td><td>A short text you write after your pet is back, the post's first photo if you choose, and when you agreed and to which wording. Shown to everyone on the home page and on the post while it is marked reunited, never with your email or number</td><td>Optional, with a separate consent</td></tr>
  <tr><td>Private messages</td><td>So people can contact each other</td><td>Optional</td></tr>
  <tr><td>Sightings you send ("I saw this pet")</td><td>The area, time, short note and optional map point you add to a lost post, so its owner can follow the lead. Only you, the post's owner and moderators can see them. If the owner chooses "Use as last seen", the area, date and rounded map point (never your note or account) are shown on the post, marked as reported by a visitor</td><td>Optional</td></tr>
  <tr><td>Reports you send</td><td>The reason you write, the time, and the post or message you report, so moderators can check it</td><td>Optional</td></tr>
  <tr><td>Photo "fingerprints"</td><td>Numbers that AI makes on your device from the pet photos, used to match photos</td><td>Made automatically from pet photos</td></tr>
  <tr><td>Consent records (notice version and country, when, and which post a publishing consent was for) and privacy requests</td><td>To prove your consent and carry out your requests</td><td>Yes</td></tr>
  <tr><td>Daily limit counters</td><td>Only how many posts and sightings you created today, and today's date (no content), so spam limits still work when posts are deleted; and how many adoption listings you made this month</td><td>Made automatically</td></tr>
  <tr><td>Pet care requests and offers</td><td>The animal, dates, city and district (never an address) and what the pet needs; the note of an offer to help and the optional thank-you note; to connect neighbours for free pet care. The public sees open requests; only the request's owner sees the offers</td><td>Optional</td></tr>
  <tr><td>Adoption listings and applications</td><td>Pet photos, age, sex, vaccinated / neutered, temperament, city and district, and a small photo fingerprint to spot reused photos; for an application your home type, other pets and experience. The public sees open listings; only the lister sees the applications</td><td>Optional</td></tr>
  <tr><td>Private care and adoption chats</td><td>Messages, and a map point or place in words if you choose to share it, between you and the other person only (after an offer is accepted or an adopter chosen)</td><td>Optional</td></tr>
  <tr><td>Vet ratings and suggested places</td><td>Your stars and comment (public, never with your email) and the details of a place you suggest (name, type, district, clinic phone, hours, map point) for a moderator to check</td><td>Optional</td></tr>
  <tr><td>Verified partner status (invited partners only)</td><td>Vets, pet shops, rescue groups and municipal teams that the site's operator invited: that your account is a verified partner, the organisation name you agreed to show, and when the invite was made, accepted and ended. Your found posts show a "Verified partner" badge. Partners see only what every visitor sees. Partner status stays until the operator removes it, you give it up, or you delete your account; unused invites are deleted when they expire after 7 days; the record of when the status was given and removed is deleted 365 days after it ends</td><td>Only if you accept an invite</td></tr>
  <tr><td>Match alerts (optional)</td><td>If you turn on "Alert me about 90%+ matches" on your post and allow notifications: a push address for this device and browser (a web address and keys made by your browser), your account ID, the post it is for, and a list of alerts already sent (which post, score, time) so you never get the same alert twice and no more than 3 a day</td><td>Optional, chosen on each device</td></tr>
  <tr><td>Neighbour helper alerts (optional)</td><td>If you become a neighbour helper: the districts and animal types you chose and a push address for this device, used only to tell you about new lost posts there. No other user, partner or moderator sees your districts</td><td>Optional</td></tr>
  <tr><td>Reports about care, adoption, chats and ratings</td><td>The reason, the time and the item you report, so moderators can check it</td><td>Optional</td></tr>${boostRow(lang, cfg)}</table>
  <p>The Help chat answers from a fixed list inside the site: your questions stay on your device and are not saved or sent anywhere, and no AI service is used. On the vets page your location ("Use my location") stays in your browser and is not saved. The Google Maps and OpenStreetMap buttons are plain links that open those sites; the list of places comes from a fixed file on this site (OpenStreetMap data) without contacting them.</p>
  <p>We use no advertising or tracking cookies and never sell your data. Your sign-in session is kept only in your browser. Your country is guessed from your device's time zone, inside your browser, and your choice is kept only in your browser: we do not use your location or IP address for it. If you start a report or a poster and do not finish it, what you typed (including a WhatsApp number or map pin) is kept only in your browser for up to 7 days, then deleted; it is never sent to us. Your browser also remembers when you last visited and the care and adoption checklist ticks you made, with no contact details. Pet profiles: if you save a profile of your pet (photos and details) before it is lost, it stays only in this browser on your device. Nothing is sent to us until you choose to post it. You can delete it at any time in My pets, and clearing your browser deletes it too. Pet care and pet care card (since v1.52): care dates, reminders, costs, food stock, the owner name and microchip number you type for the care card are kept the same way, only in this browser; nothing is sent to us. A calendar file you download stays on your device. Collar tags: if a finder adds a tag code to a found post, we store only a scrambled form of the code (a hash); the code itself stays on the printed tag and in your browser.</p>
  <h2>Legal basis</h2><p>We process your data with your consent: when you create your account, each time you publish a post, separately if you choose to show a WhatsApp number, and separately if you share a reunion story. You can withdraw consent at any time in My account.</p>
  <h2>Who sees or handles it</h2>
  <ul><li><b>The public:</b> only the content of your posts (never your email), and your reunion story if you share one.</li>
  <li><b>Service providers working for us:</b> Supabase (database and photo storage), Google (sign-in), Cloudflare (website hosting, and visit statistics without cookies: visits are counted in total, without identifying you). When you use the map or AI photo search, your browser downloads map images from OpenStreetMap and the AI model from Hugging Face and jsDelivr; no personal data is sent to them. If you search for an address, your browser sends the words you typed, or the map point, to OpenStreetMap's Nominatim service to find the place, without your name or email. Your device location is used only if you press "Use my location" and allow it in your browser, and only to place the pin, which you can move or remove before publishing. A published pin is saved and shown rounded to about 100 m, never to the exact spot.</li>
  <li><b>The site's administrator</b> (the operator named above) can see, to keep the site safe and to help you: each account's email, when it was created and last signed in, whether it accepted this notice, and a list of what it did on the site (posts, sightings, reports, care requests and offers, adoption listings and applications, ratings, and when messages were sent and to which account). The administrator never sees what a message says, unless the person who received it reports it.</li>
  <li><b>Moderators:</b> see reported posts and messages only to check a report, posts the site held for review, and sightings when they need to check for misuse.</li>
  <li><b>The owner of a lost post:</b> sees the sightings sent about that post (area, time, note and map point), never the sender's email.</li>
  <li><b>Pet care and adoption:</b> the owner of a request or listing sees the offers or applications sent to it; a private chat is seen only by its two people, and moderators see a chat message only if the person who received it reports it. Items that mention money or a wild animal wait for a moderator.</li>
  <li><b>Alerts:</b> Alerts are delivered by your browser's own push service (for example Google for Chrome and Android, Apple for Safari and iPhone, Mozilla for Firefox, Microsoft for Edge), which may be outside your country. The alert is encrypted so these services cannot read it; they see only the push address and when an alert is sent. You can turn alerts off at any time on the post or in My account, or block notifications in your browser.</li></ul>
  <h2>${X.transferH}</h2><p>${X.transfer(region)}</p>
  <h2>How long we keep it</h2><ul><li>Open posts close automatically after 120 days.</li><li>Closed, reunited and moderator-hidden posts are deleted 365 days after they were posted; messages and reports 365 days after they were sent; the log of posts hidden by moderators after 365 days.</li><li>Sightings are deleted with their post, 365 days after they were sent, or when the sender's account is deleted. The sender can delete them at any time; the post's owner can hide them.</li><li>Care requests close automatically after their end date, adoption listings after 120 days. Closed, done, adopted and hidden care requests and adoption listings are deleted 365 days after closing, with their offers, applications and chats; chat messages and reports 365 days after they were sent; rejected place suggestions 365 days after review. Your rating stays until you change or delete it, or delete your account.</li><li>Daily limit counters are replaced every day and deleted with your account.</li><li>A reunion story is removed from view if the post is reopened, and deleted when you remove it, when the post is deleted (by you, or 365 days after it was posted), or with your account.</li><li>You can delete any post, or your whole account, at any time.</li><li>Your account is kept until you delete it; it is not deleted automatically if you stop using it.</li><li>A log of privacy actions is kept for 5 years, with no other data, to prove compliance.</li><li>Push addresses and helper choices are deleted after 90 days unless you renew them, when you turn alerts off, when the post closes or is deleted, when your browser's push service tells us the address no longer works, or when you delete your account. The list of alerts sent is deleted with the post or after 90 days.</li></ul>
  <h2>Your rights</h2><ul><li>To be told how your data is used (this page).</li><li>To see your data and get a copy: "Download my data" in My account (your posts, messages, consents, reports, sightings and photo fingerprints, plus your care requests and offers, adoption listings and applications, chats, ratings, suggested places and reunion stories).</li><li>To correct it: edit your posts at any time.</li><li>To have it destroyed: delete your posts or your account.</li><li>To withdraw consent at any time.</li></ul>
  <p>You can also email <bdi>${mail}</bdi>; we reply within 30 days. ${X.complain}</p>
  <h2>Security and breaches</h2><p>We use encrypted connections, access rules in the database and limited moderator access. ${X.breach}</p>
  <h2>Age</h2><p>The service is for people aged 18 and over. If you are under 18, please ask a parent to post for you.</p>
  <h2>Photo tip</h2><p>Photograph only the pet. Avoid people's faces, house numbers and car plates.</p>
  <h2>Changes</h2><p>If we change this notice in an important way, we will show the new version and ask for your consent again.</p>`;
}

export function termsHtml(lang, country = getCountry()) {
  const X = lawFor(lang, country);
  if (lang === "ar") return `
  <p class="muted" id="termsVer">${noticeUpdated("ar")}</p>
  <ul><li>الخدمة مجانية ومقدمة كما هي، ولا نضمن العثور على أي حيوان.</li>
  <li>انشر فقط عن حيوانات مفقودة أو معثور عليها فعلاً، وبمعلومات صحيحة.</li>
  <li>يُمنع: بيع الحيوانات، الإعلانات، طلب المال مقابل إعادة حيوان، الاحتيال، المحتوى المسيء، ونشر بيانات أشخاص آخرين.</li>
  <li>يجوز لنا إخفاء أي منشور أو إيقاف أي حساب يخالف هذه الشروط.</li>
  <li>المنشورات التي يبدو أنها تبيع حيواناً أو تطلب مالاً أو تسيء أو تدّعي أنها من فريق الموقع أو تحمل حسابات تواصل أو بريداً إلكترونياً تُحفظ «بانتظار المراجعة»: لا يراها غيرك حتى يوافق عليها المشرف.</li>
  <li>أرسل مشاهدة («رأيت هذا الحيوان») فقط إذا رأيت الحيوان فعلاً، وبدون أرقام هواتف. يمكن لصاحب المنشور إخفاؤها، ويمكنك حذفها في أي وقت. الحد 10 مشاهدات يومياً.</li>
  <li>حدود يومية لمنع الإزعاج: 5 منشورات (والمحذوفة تُحسب)، و40 رسالة منها 10 كحد أقصى للشخص نفسه، ولا تُرسل الرسالة نفسها مرتين خلال 10 دقائق.</li>
  <li>يمكن لأي شخص الإبلاغ عن منشور أو رسالة. نراجع البلاغات خلال 48 ساعة، ونحتفظ بسجل للمنشورات التي نخفيها (التاريخ والمنشور والسبب) لمدة 365 يوماً.</li>
  <li>قابل الطرف الآخر في مكان عام، ولا تدفع أي مبلغ قبل أن ترى الحيوان في مكالمة فيديو مباشرة. نحن لسنا طرفاً في أي اتفاق بين المستخدمين.</li>
  <li>الرعاية والتبني مجانيان فقط: لا بيع ولا رسوم ولا عربون ولا أجرة شحن أو توصيل أو تأمين. ما يذكر المال أو حيواناً برياً أو غريباً يُحفظ «بانتظار المراجعة». الحيوانات المسموحة: القطط والكلاب وطيور الزينة والأرانب والقوارض الصغيرة.</li>
  <li>الموقع يربط الناس فقط: لا يتحقق من أحد ولا يؤمّن ولا يشرف على الرعاية أو التبني، وليس مسؤولاً عما يحدث بين المستخدمين. التقيا مع الحيوان في مكان آمن قبل أي تسليم، ولا تدفع شيئاً قبل مقابلة الحيوان شخصياً.</li>
  <li>حدود إضافية: 3 طلبات رعاية مفتوحة، و5 عروض مساعدة يومياً، و3 إعلانات تبنٍّ شهرياً (والمحذوفة تُحسب)، و5 طلبات تبنٍّ يومياً، و20 تقييماً و5 اقتراحات أماكن يومياً.</li>
  <li>التقييمات آراء المستخدمين ويجب أن تكون صادقة؛ لا نوصي بأي عيادة. النصائح الصحية معلومات عامة وليست تشخيصاً أو علاجاً: تواصل مع طبيب بيطري مرخّص.</li>
  <li>${X.law}</li></ul>${whichVersion(lang, X.c)}`;
  return `
  <p class="muted" id="termsVer">${noticeUpdated("en")}</p>
  <ul><li>The service is free and provided as it is; we cannot promise any pet will be found.</li>
  <li>Post only about pets that are really lost or found, with true information.</li>
  <li>Not allowed: selling animals, adverts, asking for money to return a pet, scams, offensive content, and posting other people's personal details.</li>
  <li>We may hide any post or block any account that breaks these terms.</li>
  <li>Posts that seem to sell an animal, ask for money, insult someone, claim to be from the site team, or carry social-media accounts or an email address are saved "waiting for review": nobody else sees them until a moderator approves them.</li>
  <li>Send a sighting ("I saw this pet") only if you really saw the pet, and without phone numbers. The post's owner can hide it and you can delete it at any time. Up to 10 sightings a day.</li>
  <li>Daily limits against spam: 5 posts (deleted posts still count), 40 messages with at most 10 to the same person, and the same message not twice within 10 minutes.</li>
  <li>Anyone can report a post or a message. We review reports within 48 hours, and keep a log of the posts we hide (date, post and reason) for 365 days.</li>
  <li>Meet in a public place and never pay anyone before you have seen the pet on a live video. We are not a party to any arrangement between users.</li>
  <li>Pet care and adoption are free only: no selling, fees, deposits, or shipping, delivery or insurance charges. Anything that mentions money or a wild or exotic animal is saved "waiting for review". Allowed animals: cats, dogs, pet birds, rabbits and small rodents.</li>
  <li>The site only connects people: it does not check, insure or supervise pet care or adoption and is not responsible for what happens between users. Meet, with the pet, in a safe place before any handover, and never pay anything before meeting the pet in person.</li>
  <li>More limits: 3 open care requests, 5 offers to help a day, 3 adoption listings a month (deleted ones count), 5 adoption applications a day, 20 ratings and 5 place suggestions a day.</li>
  <li>Ratings are users' opinions and must be honest; we don't endorse any clinic. Health tips are general information, not a diagnosis or treatment: contact a licensed vet.</li>
  <li>${X.law}</li></ul>${whichVersion(lang, X.c)}`;
}
