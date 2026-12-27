// Help bot (v1.18): answers come only from this file, by simple word matching (no AI service, nothing downloaded).
// Questions stay in the browser: they are never saved or sent anywhere. Arabic is first-class: letters are normalised
// (أ إ آ ٱ → ا, ة → ه, ى → ي, ؤ → و, ئ → ي, no tashkeel or tatweel) and common spellings are listed as keywords.
// The bot never gives a diagnosis or a medicine dose, legal advice or anyone's details, and never asks for a password or
// code. Any warning sign (trouble breathing, bleeding, poisoning, heatstroke, seizures, can't urinate, hit by a car)
// always answers "see a vet now" with the Emergency page.
// Each entry: id, q (question EN/AR), k (keywords, any language), a (answer EN/AR), go (buttons: [href, EN, AR]), rel (related ids).

const GO = {
  lost: ["#report-lost", "Report a lost pet", "أبلغ عن حيوان مفقود"], found: ["#report-found", "Report a found pet", "أبلغ عن حيوان وجدته"],
  browseLost: ["#browse-lost", "See lost pets", "الحيوانات المفقودة"], browseFound: ["#browse-found", "See found pets", "الحيوانات التي وُجدت"],
  poster: ["#poster", "Make a poster", "اصنع ملصقاً"], mine: ["#mine", "My posts", "منشوراتي"], account: ["#account", "My account", "حسابي"],
  privacy: ["#privacy", "Privacy notice", "إشعار الخصوصية"], terms: ["#terms", "Terms", "الشروط"], signin: ["#signin", "Sign in", "تسجيل الدخول"],
  more: ["#more", "Services", "الخدمات"], care: ["#care", "Pet care", "رعاية الحيوانات"], careNew: ["#care-new", "Ask for pet care", "اطلب رعاية لحيوانك"],
  adopt: ["#adopt", "Adopt", "التبني"], adoptNew: ["#adopt-new", "List a pet for adoption", "اعرض حيواناً للتبني"],
  vets: ["#vets", "Find a vet", "ابحث عن طبيب بيطري"], emergency: ["#emergency", "Pet emergency", "طوارئ الحيوانات"], tips: ["#tips", "Health tips", "نصائح صحية"],
  help: ["#help", "Help page", "صفحة المساعدة"]
};

export const HELP = [
  { id: "about", q: { en: "What is Lost Pet Finder?", ar: "ما هو موقع مفقودات الحيوانات الأليفة؟" },
    k: ["what is this site", "about", "what is lost pet finder", "ما هو الموقع", "عن الموقع", "ايش الموقع", "وش الموقع", "فكره الموقع"],
    a: { en: "A free Arabic and English website where people in Saudi Arabia, the UAE and Pakistan post lost and found pets. We compare every lost post with every found post and show likely matches. AI agents match posts, screen for scams and draft posters; a person is accountable for the service. You can also find vets, health tips, neighbours for pet care, and free adoption.",
      ar: "موقع مجاني بالعربية والإنجليزية ينشر فيه الناس في السعودية والإمارات وباكستان عن الحيوانات الأليفة المفقودة والتي وُجدت. نقارن كل بلاغ فقدان بكل حيوان وُجد ونعرض التطابقات المحتملة. وكلاء ذكاء اصطناعي يطابقون المنشورات ويفحصون الاحتيال ويُعدّون الإعلانات، وهناك شخص مسؤول عن الخدمة. وفيه أيضاً أطباء بيطريون ونصائح صحية ورعاية بين الجيران وتبنٍّ مجاني." },
    go: [GO.lost, GO.found, GO.more], rel: ["free", "how-match", "first24"] },
  { id: "free", q: { en: "Is it free?", ar: "هل الموقع مجاني؟" },
    k: ["free", "cost", "price", "how much", "charge", "مجاني", "مجانا", "بكم", "كم السعر", "تكلفه", "فلوس", "رسوم الموقع"],
    a: { en: "Yes. Everything on Lost Pet Finder is free: posting, messages, posters, pet care, adoption and the vet list. Nobody from the site will ever ask you for money.",
      ar: "نعم. كل شيء في الموقع مجاني: النشر والرسائل والملصقات والرعاية والتبني وقائمة الأطباء. لن يطلب منك أحد من الموقع أي مبلغ أبداً." },
    go: [GO.lost], rel: ["scam-money", "care-free", "adopt-fee"] },
  { id: "report-lost", q: { en: "How do I report a lost pet?", ar: "كيف أبلغ عن حيوان مفقود؟" },
    k: ["report a lost", "report lost", "lost my", "lost pet", "my cat is lost", "my dog is lost", "missing", "post lost", "lost cat", "lost dog", "cat ran away", "dog ran away",
      "ابلغ عن", "بلاغ فقدان", "ضاع", "ضايع", "ضائع", "ضاعت", "فقدت", "مفقود", "مفقوده", "قطتي ضاعت", "كلبي ضاع", "هرب", "هربت", "تايه", "انشر بلاغ"],
    a: { en: "Tap \"I lost a pet\": add 1 to 4 clear photos, the colours, the area and the date it went missing, then publish. You need to sign in with Google first. Share the link and print a poster straight away.",
      ar: "اضغط «فقدت حيواناً»: أضف من صورة إلى 4 صور واضحة والألوان والمنطقة وتاريخ الفقدان ثم انشر. تحتاج إلى تسجيل الدخول بحساب Google أولاً. شارك الرابط واطبع ملصقاً فوراً." },
    go: [GO.lost, GO.poster], rel: ["first24", "share", "how-match"] },
  { id: "report-found", q: { en: "I found a pet. What do I do?", ar: "وجدت حيواناً، ماذا أفعل؟" },
    k: ["found a", "i found", "found cat", "found dog", "stray", "report found", "وجدت", "لقيت", "حصلت قطه", "حصلت كلب", "قطه ضايعه عندي", "شارده", "معثور"],
    a: { en: "Keep the pet safe, with water and shade. Tap \"I found a pet\" and add photos, the area and the date. Ask a vet to scan for a microchip (free in many clinics). Look at the lost posts too: the owner may already be searching.",
      ar: "احفظ الحيوان في مكان آمن مع ماء وظل. اضغط «وجدت حيواناً» وأضف الصور والمنطقة والتاريخ. اطلب من طبيب بيطري فحص الشريحة الإلكترونية. وتصفّح بلاغات الفقدان، فقد يكون صاحبه يبحث عنه الآن." },
    go: [GO.found, GO.browseLost], rel: ["microchip", "how-match", "vets"] },
  { id: "how-match", q: { en: "How does matching work?", ar: "كيف تعمل المطابقة؟" },
    k: ["match", "matching", "matches", "similar", "مطابقه", "تطابق", "تطابقات", "متشابه"],
    a: { en: "Every lost post is compared with every found post: animal, area, dates, colours, eye colour and breed, plus photo similarity made on your own device. Likely matches show on your post; mark them \"Possible\" or \"Not mine\".",
      ar: "يُقارن كل بلاغ فقدان بكل حيوان وُجد: النوع والمنطقة والتواريخ والألوان ولون العيون والسلالة، مع تشابه الصور الذي يُحسب على جهازك. تظهر التطابقات المحتملة في منشورك، وعلّمها «محتمل» أو «ليس حيواني»." },
    go: [GO.mine], rel: ["ai-photos", "report-lost", "badge"] },
  { id: "pet-profile", q: { en: "Can I save my pet's details before it gets lost?", ar: "هل يمكنني حفظ تفاصيل حيواني قبل أن يضيع؟" },
    k: ["pet profile", "my pets", "save my pet", "before it gets lost", "before lost", "ملف الحيوان", "حيواناتي", "احفظ حيواني", "قبل ان يضيع"],
    a: { en: "Yes. Open My pets (in Services or My posts) and add your pet's photos and details. They stay only in this browser on your device. If your pet goes missing, tap \"My pet is lost: post now\" and the lost post is filled in for you; add where and when, then publish.",
      ar: "نعم. افتح «حيواناتي» (من الخدمات أو منشوراتي) وأضف صور حيوانك وتفاصيله. تبقى في هذا المتصفح على جهازك فقط. وإن ضاع حيوانك، انقر «ضاع حيواني: انشر الآن» فيُملأ بلاغ الفقدان عنك؛ أضف المكان والوقت ثم انشر." },
    go: [["#pets", "My pets", "حيواناتي"]], rel: ["report-lost", "first24", "privacy"] },
  { id: "ai-site", q: { en: "How is AI used on this site?", ar: "كيف يُستخدم الذكاء الاصطناعي في هذا الموقع؟" },
    k: ["how is ai used on this site", "كيف يستخدم الذكاء الاصطناعي في هذا الموقع", "ai used on this site", "ai on this site", "how the ai works", "is this ai", "ai agents", "who runs this", "الذكاء الاصطناعي في الموقع", "كيف يعمل الذكاء الاصطناعي", "وكلاء"],
    a: { en: "AI agents match posts, screen for scams and draft posters. A person is accountable for the service. On each post we show how many posts were checked and how many possible matches were found. Matching compares the details you typed and, where possible, the photos; the photo model runs in your browser. Matches are suggestions: always check the pet yourself before handing it over.",
      ar: "وكلاء ذكاء اصطناعي يطابقون المنشورات ويفحصون الاحتيال ويُعدّون الإعلانات، وهناك شخص مسؤول عن الخدمة. نعرض في كل منشور عدد المنشورات التي فُحصت وعدد التطابقات المحتملة. تقارن المطابقة التفاصيل التي كتبتها والصور إن أمكن، ونموذج الصور يعمل في متصفحك. التطابقات اقتراحات فقط: تحقّق من الحيوان بنفسك قبل تسليمه." },
    go: [], rel: ["ai-photos", "how-match", "about"] },
  { id: "ai-photos", q: { en: "How does the AI photo search work?", ar: "كيف يعمل البحث بالصور؟" },
    k: ["ai", "photo search", "artificial intelligence", "image", "photo match", "ذكاء اصطناعي", "البحث بالصور", "صوره", "تشابه الصور"],
    a: { en: "Your browser downloads a small free model once and turns pet photos into numbers (\"fingerprints\") to compare looks. It runs on your device; if it cannot load, matching still works with the details you typed.",
      ar: "يحمّل متصفحك نموذجاً صغيراً مجانياً مرة واحدة ويحوّل صور الحيوانات إلى أرقام («بصمات») لمقارنة الشكل. يعمل على جهازك، وإن لم يتحمّل تبقى المطابقة تعمل بالتفاصيل التي كتبتها." },
    go: [], rel: ["how-match", "privacy", "report-lost"] },
  { id: "poster", q: { en: "How do I make a poster?", ar: "كيف أصنع ملصقاً؟" },
    k: ["poster", "flyer", "print", "printable", "ملصق", "بوستر", "اطبع", "طباعه", "اعلان ورقي"],
    a: { en: "Open \"Make a poster\": add a photo, the details and a WhatsApp number or QR code, then download it as an image or print it. Nothing leaves your device.",
      ar: "افتح «اصنع ملصقاً»: أضف صورة والتفاصيل ورقم واتساب أو رمز QR، ثم نزّله صورة أو اطبعه. لا يخرج شيء من جهازك." },
    go: [GO.poster], rel: ["share", "first24", "report-lost"] },
  { id: "share", q: { en: "How do I share my post?", ar: "كيف أشارك منشوري؟" },
    k: ["share", "send link", "whatsapp group", "copy link", "مشاركه", "شارك", "انشر الرابط", "قروب", "رابط المنشور"],
    a: { en: "On your post, tap \"Share on WhatsApp\" or \"Copy link\", or use Telegram, X or Facebook. Local WhatsApp groups and your building guard often help most.",
      ar: "في منشورك اضغط «مشاركة عبر واتساب» أو «نسخ الرابط»، أو استخدم تيليجرام أو X أو فيسبوك. مجموعات الحي في واتساب وحارس العمارة يساعدون كثيراً." },
    go: [GO.mine], rel: ["poster", "first24", "edit"] },
  { id: "edit", q: { en: "How do I edit my post?", ar: "كيف أعدّل منشوري؟" },
    k: ["edit", "change my post", "update post", "correct", "تعديل", "عدل", "اعدل", "غير المنشور", "تحديث المنشور"],
    a: { en: "Open My posts, open the post and tap \"Edit post\". You can change the text, district and WhatsApp number.",
      ar: "افتح «منشوراتي» ثم المنشور واضغط «تعديل المنشور». يمكنك تغيير النص والحي ورقم واتساب." },
    go: [GO.mine], rel: ["delete-post", "reunited", "whatsapp"] },
  { id: "delete-post", q: { en: "How do I delete my post?", ar: "كيف أحذف منشوري؟" },
    k: ["delete post", "remove post", "delete my post", "حذف المنشور", "احذف المنشور", "ازاله المنشور", "امسح المنشور"],
    a: { en: "Open the post and tap \"Delete post\" twice to confirm. Its photos are removed too. Deleted posts still count towards the daily limit.",
      ar: "افتح المنشور واضغط «حذف المنشور» مرتين للتأكيد، وتُحذف صوره أيضاً. المنشورات المحذوفة تُحسب ضمن الحد اليومي." },
    go: [GO.mine], rel: ["reunited", "delete-account", "limits"] },
  { id: "reunited", q: { en: "We found our pet! How do I close the post?", ar: "وجدنا حيواننا! كيف أغلق المنشور؟" },
    k: ["reunited", "found my pet", "found our", "came back", "close post", "pet is back", "رجع", "رجعت", "لقيناه", "لقيناها", "وجدناه", "عاد", "اغلاق المنشور", "اقفل المنشور"],
    a: { en: "Wonderful! Open your post and tap \"We are reunited!\". The post closes and the WhatsApp number is removed.",
      ar: "خبر رائع! افتح منشورك واضغط «عاد إلينا!». يُغلق المنشور ويُزال رقم واتساب." },
    go: [GO.mine], rel: ["delete-post", "edit", "share"] },
  { id: "held", q: { en: "Why is my post waiting for review?", ar: "لماذا منشوري بانتظار المراجعة؟" },
    k: ["waiting for review", "held", "review", "not showing", "hidden", "pending", "بانتظار المراجعه", "مراجعه", "لا يظهر", "ما يظهر", "مخفي", "معلق"],
    a: { en: "Posts that seem to sell an animal, ask for money, insult someone, claim to be the site team, carry social-media handles, or name a wild animal wait for a moderator. Only you can see them until they are approved, usually within 48 hours.",
      ar: "المنشورات التي يبدو أنها تبيع حيواناً أو تطلب مالاً أو تسيء أو تدّعي أنها من فريق الموقع أو تحمل حسابات تواصل أو تذكر حيواناً برياً تنتظر المشرف. لا يراها غيرك حتى تُعتمد، غالباً خلال 48 ساعة." },
    go: [GO.terms], rel: ["limits", "wild", "report-post"] },
  { id: "limits", q: { en: "Why can't I post more today?", ar: "لماذا لا أستطيع النشر أكثر اليوم؟" },
    k: ["limit", "limits", "too many", "can't post", "cannot post", "daily", "الحد اليومي", "حد", "ما اقدر انشر", "لا استطيع النشر", "كثير"],
    a: { en: "To stop spam, each person can make 5 posts, send 40 messages (10 to the same person), 10 reports and 10 sightings a day; 3 open care requests, 5 care offers a day, 3 adoption listings a month and 5 adoption applications a day. Try again tomorrow.",
      ar: "لمنع الإزعاج، لكل شخص 5 منشورات و40 رسالة (10 للشخص نفسه) و10 بلاغات و10 مشاهدات يومياً، و3 طلبات رعاية مفتوحة، و5 عروض مساعدة يومياً، و3 إعلانات تبنٍّ شهرياً، و5 طلبات تبنٍّ يومياً. حاول غداً." },
    go: [GO.terms], rel: ["held", "phone-text", "delete-post"] },
  { id: "phone-text", q: { en: "Why can't I write my phone number in the post?", ar: "لماذا لا أستطيع كتابة رقمي في المنشور؟" },
    k: ["phone number in", "my number", "write my number", "number refused", "رقمي", "اكتب رقمي", "رقم الجوال في", "رفض الرقم"],
    a: { en: "Numbers in public text attract scammers. Use the WhatsApp field (it needs its own tick and you can remove it any time) or private messages.",
      ar: "الأرقام في النص العام تجذب المحتالين. استخدم خانة واتساب (لها موافقة خاصة ويمكنك إزالتها في أي وقت) أو الرسائل الخاصة." },
    go: [GO.mine], rel: ["whatsapp", "messages", "scam-money"] },
  { id: "whatsapp", q: { en: "How do I add or remove my WhatsApp number?", ar: "كيف أضيف أو أزيل رقم واتساب؟" },
    k: ["whatsapp", "remove my number", "add whatsapp", "واتساب", "واتس", "ازاله رقمي", "احذف رقمي", "اضيف رقمي"],
    a: { en: "Add it in the WhatsApp field when you post or edit, and tick the box. To remove it from all your posts, open My account and tap \"Remove my WhatsApp number\".",
      ar: "أضفه في خانة واتساب عند النشر أو التعديل وضع علامة الموافقة. ولإزالته من كل منشوراتك افتح «حسابي» واضغط «إزالة رقم واتساب»." },
    go: [GO.account], rel: ["phone-text", "privacy", "messages"] },
  { id: "messages", q: { en: "How do private messages work?", ar: "كيف تعمل الرسائل الخاصة؟" },
    k: ["message", "messages", "contact the owner", "inbox", "reply", "رساله", "رسائل", "تواصل", "صندوق الوارد", "رد"],
    a: { en: "On a post, write in \"Contact the poster\". Replies appear in My posts under Messages. Only the two of you can read them.",
      ar: "في المنشور اكتب في «تواصل مع الناشر». تظهر الردود في «منشوراتي» تحت الرسائل، ولا يقرؤها غيركما." },
    go: [GO.mine], rel: ["scam-money", "report-post", "phone-text"] },
  { id: "report-post", q: { en: "How do I report a post, a message or a person?", ar: "كيف أبلغ عن منشور أو رسالة أو شخص؟" },
    k: ["report", "fake", "spam", "abuse", "block", "بلاغ عن", "ابلاغ", "مزيف", "مزعج", "اساءه", "حظر"],
    a: { en: "Use \"Report\" on the post, under a message you received, on a care request, an adoption listing, a chat message or a rating. Moderators review reports within 48 hours and can hide content or block accounts.",
      ar: "استخدم «إبلاغ» في المنشور أو تحت الرسالة التي وصلتك أو في طلب الرعاية أو إعلان التبني أو رسالة المحادثة أو التقييم. يراجع المشرفون البلاغات خلال 48 ساعة ويمكنهم الإخفاء أو حظر الحساب." },
    go: [], rel: ["scam-money", "held", "codes"] },
  { id: "scam-money", q: { en: "Someone asks me for money to return my pet. What do I do?", ar: "شخص يطلب مني مالاً ليعيد حيواني، ماذا أفعل؟" },
    k: ["asks for money", "pay to get", "ransom", "scam", "scammer", "fraud", "transfer money", "send money", "احتيال", "نصاب", "محتال", "يطلب فلوس", "يطلب مبلغ", "تحويل", "حواله"],
    a: { en: "Do not pay. Ask to see the pet on a live video and meet in a public place. Never pay anyone before you have seen the pet yourself. Report the message so moderators can act.",
      ar: "لا تدفع. اطلب رؤية الحيوان في مكالمة فيديو مباشرة وقابله في مكان عام. لا تدفع لأحد قبل أن ترى الحيوان بنفسك. وأبلغ عن الرسالة ليتصرف المشرفون." },
    go: [GO.mine], rel: ["codes", "report-post", "adopt-scam"] },
  { id: "codes", q: { en: "Someone asked for my password or a code. Is it you?", ar: "شخص طلب كلمة المرور أو رمز التحقق، هل هو أنتم؟" },
    k: ["password", "code", "otp", "verification", "verify my account", "support team", "كلمه المرور", "كلمه السر", "رمز", "الرمز", "كود", "رمز التحقق", "فريق الدعم"],
    a: { en: "No. We never ask for passwords, codes or payment, and this bot never asks for them either. Don't share them with anyone. Report the message.",
      ar: "لا. لا نطلب كلمات المرور أو الرموز أو أي دفع أبداً، وهذا المساعد لا يطلبها كذلك. لا تشاركها مع أحد وأبلغ عن الرسالة." },
    go: [], rel: ["scam-money", "report-post", "signin"] },
  { id: "signin", q: { en: "How do I sign in or create an account?", ar: "كيف أسجل الدخول أو أنشئ حساباً؟" },
    k: ["sign in", "login", "log in", "account", "register", "sign up", "تسجيل الدخول", "دخول", "حساب", "انشاء حساب", "تسجيل"],
    a: { en: "Tap \"Sign in\" and continue with Google. The first time, you accept the privacy notice and confirm you are 18 or older. Browsing needs no account.",
      ar: "اضغط «تسجيل الدخول» وتابع بحساب Google. في المرة الأولى توافق على إشعار الخصوصية وتؤكد أن عمرك 18 سنة أو أكثر. التصفح لا يحتاج حساباً." },
    go: [GO.signin], rel: ["age", "privacy", "delete-account"] },
  { id: "age", q: { en: "Why must I be 18?", ar: "لماذا يجب أن يكون عمري 18 سنة؟" },
    k: ["18", "age", "under 18", "child", "kid", "عمر", "اقل من 18", "طفل", "صغير السن"],
    a: { en: "Posting, messages, pet care and adoption involve meeting strangers, so the service is for adults. If you are under 18, ask a parent to post for you.",
      ar: "النشر والرسائل والرعاية والتبني تعني مقابلة غرباء، لذلك الخدمة للبالغين. إذا كان عمرك أقل من 18 فاطلب من أحد والديك النشر عنك." },
    go: [GO.privacy], rel: ["signin", "care-safety", "terms"] },
  { id: "delete-account", q: { en: "How do I delete my account?", ar: "كيف أحذف حسابي؟" },
    k: ["delete account", "delete my account", "close account", "remove account", "حذف الحساب", "احذف حسابي", "الغاء الحساب"],
    a: { en: "Open My account and tap \"Delete my account\" twice. Your posts, photos, messages, care requests, adoption listings, chats, ratings and reports are removed.",
      ar: "افتح «حسابي» واضغط «حذف حسابي» مرتين. تُحذف منشوراتك وصورك ورسائلك وطلبات الرعاية وإعلانات التبني والمحادثات والتقييمات والبلاغات." },
    go: [GO.account], rel: ["download", "privacy", "delete-post"] },
  { id: "download", q: { en: "How do I get a copy of my data?", ar: "كيف أحصل على نسخة من بياناتي؟" },
    k: ["download my data", "copy of my data", "export", "my data", "تنزيل بياناتي", "نسخه من بياناتي", "بياناتي", "تصدير"],
    a: { en: "Open My account and tap \"Download my data\". You get one file with everything we hold about you.",
      ar: "افتح «حسابي» واضغط «تنزيل بياناتي». تحصل على ملف واحد فيه كل ما نحفظه عنك." },
    go: [GO.account], rel: ["privacy", "delete-account", "bot-privacy"] },
  { id: "privacy", q: { en: "Where is my data stored and who sees it?", ar: "أين تُحفظ بياناتي ومن يراها؟" },
    k: ["privacy", "data stored", "who sees", "my information", "pdpl", "personal data", "الخصوصيه", "بياناتي محفوظه", "من يرى", "معلوماتي", "حمايه البيانات"],
    a: { en: "The public sees only what you post (never your email). Data is kept with Supabase; details, retention and your rights are in the Privacy notice.",
      ar: "يرى العامة ما تنشره فقط (وليس بريدك). تُحفظ البيانات لدى Supabase، والتفاصيل ومدة الاحتفاظ وحقوقك في إشعار الخصوصية." },
    go: [GO.privacy], rel: ["download", "location", "bot-privacy"] },
  { id: "location", q: { en: "Is my location saved?", ar: "هل يُحفظ موقعي؟" },
    k: ["my location", "use my location", "gps", "location saved", "track", "موقعي", "استخدم موقعي", "تتبع", "الموقع الجغرافي"],
    a: { en: "\"Use my location\" is read once by your browser after you allow it. On the vets page it stays in your browser and is not saved. On a post only the pin you choose is published.",
      ar: "يقرأ متصفحك «استخدم موقعي» مرة واحدة بعد إذنك. في صفحة الأطباء يبقى في متصفحك ولا يُحفظ، وفي المنشور يُنشر الدبوس الذي تختاره فقط." },
    go: [GO.privacy], rel: ["privacy", "vets", "care-address"] },
  { id: "sighting", q: { en: "I saw a lost pet from a post. How do I tell the owner?", ar: "رأيت حيواناً من بلاغ فقدان، كيف أخبر صاحبه؟" },
    k: ["saw", "seen", "sighting", "i saw this pet", "spotted", "شفت", "رايت", "شاهدت", "مشاهده", "رايت هذا الحيوان"],
    a: { en: "Open the lost post and tap \"I saw this pet\": add where and when, a short note and an optional map point. Only the owner and moderators see it.",
      ar: "افتح بلاغ الفقدان واضغط «رأيت هذا الحيوان»: أضف المكان والوقت وملاحظة قصيرة ونقطة على الخريطة إن شئت. لا يراها إلا صاحب المنشور والمشرفون." },
    go: [GO.browseLost], rel: ["messages", "report-found", "first24"] },
  { id: "first24", q: { en: "My pet just went missing. What should I do in the first 24 hours?", ar: "حيواني ضاع الآن، ماذا أفعل في أول 24 ساعة؟" },
    k: ["first 24 hours", "just went missing", "what to do", "what should i do", "just lost", "first steps", "اول 24 ساعه", "ماذا افعل", "وش اسوي", "ايش اسوي", "ضاع الحين", "توه ضاع"],
    a: { en: "Search close to home first, calmly, at dawn and after dark; check under cars, AC units and stairwells. Tell guards and neighbours. Post on Lost Pet Finder with clear photos, print a poster, check found posts daily, and call nearby vets. Put familiar bedding by your door. Never pay anyone before you see your pet.",
      ar: "ابحث قرب البيت أولاً بهدوء عند الفجر وبعد المغرب، وتحت السيارات ووحدات المكيف وفي الدرج. أخبر الحراس والجيران. انشر في الموقع بصور واضحة واطبع ملصقاً وتابع الحيوانات التي وُجدت يومياً واتصل بالعيادات القريبة. ضع فراشه المعتاد عند الباب. ولا تدفع لأحد قبل أن ترى حيوانك." },
    go: [GO.lost, GO.poster, GO.browseFound], rel: ["lost-cat", "lost-dog", "microchip"] },
  { id: "lost-cat", q: { en: "Tips to find a lost cat", ar: "نصائح للعثور على قطة مفقودة" },
    k: ["find my cat", "lost cat tips", "cat hiding", "cat missing", "indoor cat", "قطتي مفقوده", "قطه مفقوده", "القطه ضاعت", "بسه ضايعه", "ادور قطتي", "دور قطتي"],
    a: { en: "Most lost cats hide silently within a few houses. Search with a torch at night, shake a food bowl, and look in quiet spots: under cars, in gardens, AC units and building basements. Leave the litter box outside your door.",
      ar: "معظم القطط المفقودة تختبئ بصمت قرب البيت. ابحث بمصباح ليلاً وهزّ وعاء الطعام، وانظر في الأماكن الهادئة: تحت السيارات والحدائق ووحدات المكيف وقبو العمارة. ضع صندوق الرمل خارج بابك." },
    go: [GO.lost, GO.browseFound], rel: ["first24", "microchip", "poster"] },
  { id: "lost-dog", q: { en: "Tips to find a lost dog", ar: "نصائح للعثور على كلب مفقود" },
    k: ["find my dog", "lost dog tips", "dog missing", "dog ran", "كلبي مفقود", "كلب مفقود", "الكلب ضاع", "جرو"],
    a: { en: "Dogs can travel far. Search the routes you walk, ask guards and delivery drivers, and don't chase a scared dog: sit down and call calmly. Post right away and share widely.",
      ar: "الكلاب قد تبتعد كثيراً. ابحث في طرق المشي المعتادة واسأل الحراس والسائقين، ولا تطارد كلباً خائفاً: اجلس وناده بهدوء. انشر فوراً وشارك على نطاق واسع." },
    go: [GO.lost, GO.browseFound], rel: ["first24", "share", "microchip"] },
  { id: "microchip", q: { en: "How do I check a microchip?", ar: "كيف أفحص الشريحة الإلكترونية؟" },
    k: ["microchip", "chip", "scan", "شريحه", "مايكروشيب", "الشريحه الالكترونيه", "فحص الشريحه"],
    a: { en: "Any vet clinic can scan a found pet for a microchip, often free. You may write the microchip number in your post (it is allowed).",
      ar: "أي عيادة بيطرية تستطيع فحص الشريحة للحيوان الذي وجدته، وغالباً مجاناً. ويمكنك كتابة رقم الشريحة في منشورك (مسموح)." },
    go: [GO.vets], rel: ["report-found", "vets", "first24"] },
  { id: "badge", q: { en: "What does the number on My posts mean?", ar: "ماذا يعني الرقم على منشوراتي؟" },
    k: ["badge", "number on", "new items", "notification", "الرقم", "اشعار", "تنبيه", "جديد"],
    a: { en: "It counts new messages, new likely matches and new sightings since your last visit to My posts.",
      ar: "يحسب الرسائل الجديدة والتطابقات المحتملة الجديدة والمشاهدات الجديدة منذ آخر زيارة لصفحة «منشوراتي»." },
    go: [GO.mine], rel: ["how-match", "messages", "sighting"] },
  { id: "install", q: { en: "Can I install it like an app?", ar: "هل يمكن تثبيته كتطبيق؟" },
    k: ["install", "app", "home screen", "download app", "تطبيق", "ثبت", "تثبيت", "الشاشه الرئيسيه"],
    a: { en: "Yes. On Android tap \"Install\" on the home page; on iPhone use Share → Add to Home Screen.",
      ar: "نعم. في أندرويد اضغط «تثبيت» في الصفحة الرئيسية، وفي آيفون استخدم مشاركة ← إضافة إلى الشاشة الرئيسية." },
    go: [], rel: ["language", "text-size", "about"] },
  { id: "language", q: { en: "How do I switch between Arabic and English?", ar: "كيف أغيّر اللغة؟" },
    k: ["language", "arabic", "english", "switch language", "اللغه", "عربي", "انجليزي", "غير اللغه"],
    a: { en: "Tap the language button at the top (العربية / English).", ar: "اضغط زر اللغة في الأعلى (العربية / English)." },
    go: [], rel: ["text-size", "install", "about"] },
  { id: "text-size", q: { en: "How do I make the text bigger?", ar: "كيف أكبّر الخط؟" },
    k: ["text size", "bigger text", "font", "small text", "حجم الخط", "كبر الخط", "الخط صغير"],
    a: { en: "Tap \"Text\" at the top: normal, large and extra large.", ar: "اضغط «حجم الخط» في الأعلى: عادي وكبير وكبير جداً." },
    go: [], rel: ["language", "install", "about"] },
  { id: "care", q: { en: "What is Pet care?", ar: "ما هي رعاية الحيوانات بين الجيران؟" },
    k: ["pet care", "pet sitting", "pet sitter", "look after my", "travel", "holiday", "while i travel", "رعايه", "مجالسه", "يعتني", "يهتم بقطتي", "مسافر", "سفر", "اجازه"],
    a: { en: "A free favour between neighbours: you ask for someone to look after your cat, dog, bird, rabbit or small rodent for up to 30 days; neighbours offer to help; you accept one, and only then a private chat opens.",
      ar: "معروف مجاني بين الجيران: تطلب من يعتني بقطتك أو كلبك أو طائرك أو أرنبك أو قارضك الصغير حتى 30 يوماً، ويعرض الجيران المساعدة، فتقبل واحداً وعندها فقط تُفتح محادثة خاصة." },
    go: [GO.care, GO.careNew], rel: ["care-offer", "care-safety", "care-free"] },
  { id: "care-new", q: { en: "How do I ask for someone to look after my pet?", ar: "كيف أطلب من يعتني بحيواني؟" },
    k: ["ask for pet care", "need a sitter", "who can look after", "care request", "اطلب رعايه", "ابي احد", "ابغى احد يهتم", "طلب رعايه"],
    a: { en: "Open Pet care → \"Ask for pet care\": choose the animal, the dates (starting today or later, up to 30 days), your city and district, and what your pet needs. Tick the safety points. Only the district is shown, never your address.",
      ar: "افتح الرعاية ← «اطلب رعاية لحيوانك»: اختر الحيوان والتواريخ (من اليوم فصاعداً وحتى 30 يوماً) والمدينة والحي وما يحتاجه حيوانك. ضع علامة على نقاط السلامة. يظهر الحي فقط وليس عنوانك أبداً." },
    go: [GO.careNew], rel: ["care-address", "care-safety", "limits"] },
  { id: "care-offer", q: { en: "How do I offer to help a neighbour?", ar: "كيف أعرض المساعدة على جاري؟" },
    k: ["offer to help", "i can help", "help a neighbour", "volunteer", "اقدر اساعد", "اعرض المساعده", "متطوع", "اساعد جاري"],
    a: { en: "Open a care request and tap \"I can help\", write a short note and tick the safety points. You can make 5 offers a day. If the owner accepts yours, a private chat opens.",
      ar: "افتح طلب رعاية واضغط «أستطيع المساعدة»، واكتب ملاحظة قصيرة وضع علامة على نقاط السلامة. لك 5 عروض يومياً. إذا قبل صاحب الطلب عرضك تُفتح محادثة خاصة." },
    go: [GO.care], rel: ["care-safety", "care-free", "care"] },
  { id: "care-free", q: { en: "Can I pay or be paid for pet sitting?", ar: "هل أدفع أو آخذ مقابلاً على رعاية الحيوان؟" },
    k: ["pay for pet sitting", "paid sitter", "how much sitting", "charge for care", "ادفع للرعايه", "مقابل الرعايه", "كم ياخذ"],
    a: { en: "No. Pet care here is a free favour; there is no payment through the site. Requests or offers that mention money, payment, delivery or insurance wait for a moderator.",
      ar: "لا. الرعاية هنا معروف مجاني ولا يوجد أي دفع عبر الموقع. الطلبات أو العروض التي تذكر المال أو الدفع أو التوصيل أو التأمين تنتظر المشرف." },
    go: [GO.care], rel: ["care-safety", "free", "held"] },
  { id: "care-safety", q: { en: "How do I stay safe with pet care?", ar: "كيف أبقى آمناً في الرعاية؟" },
    k: ["safe", "safety", "trust", "meet first", "checklist", "امان", "سلامه", "اثق", "اقابل", "قائمه التحقق"],
    a: { en: "Meet the other person and the pet first in a safe place. Check the vaccination record, agree an emergency vet, write the feeding plan and agree the return date. Lost Pet Finder only connects people: it does not check, insure or supervise anyone.",
      ar: "قابل الشخص الآخر والحيوان أولاً في مكان آمن. راجعا سجل التطعيمات واتفقا على عيادة للطوارئ واكتبا خطة الإطعام وموعد الإرجاع. الموقع يربط الناس فقط: لا يتحقق منهم ولا يؤمّن ولا يشرف على أحد." },
    go: [GO.care], rel: ["care-free", "care-address", "age"] },
  { id: "care-address", q: { en: "When do I share my address?", ar: "متى أشارك عنواني؟" },
    k: ["address", "my address", "share address", "exact location", "map pin", "عنواني", "العنوان", "الموقع بالضبط", "دبوس", "لوكيشن"],
    a: { en: "Never in a public request. After you accept an offer (or choose an adopter), a private chat opens where either of you may share a map pin or a place in words. Only the two of you can see it.",
      ar: "لا تكتبه أبداً في طلب عام. بعد قبول عرض (أو اختيار متبنٍّ) تُفتح محادثة خاصة يمكن لأي منكما مشاركة دبوس على الخريطة أو وصف المكان فيها، ولا يراها غيركما." },
    go: [GO.care], rel: ["care-safety", "location", "privacy"] },
  { id: "adopt", q: { en: "How does adoption work?", ar: "كيف يعمل التبني؟" },
    k: ["adopt", "adoption", "rehome", "rehoming", "give away", "new home", "تبني", "اتبنى", "يتبنى", "بيت جديد", "اعطاء"],
    a: { en: "Adoption here is free only. Listers add photos and details; adopters apply; the lister chooses one applicant and a private chat opens. Meet in person and see the pet before anything else.",
      ar: "التبني هنا مجاني فقط. يضيف صاحب الإعلان الصور والتفاصيل، ويتقدّم الراغبون، ثم يختار صاحب الإعلان متقدماً واحداً فتُفتح محادثة خاصة. قابلا شخصياً وشاهد الحيوان قبل أي شيء." },
    go: [GO.adopt], rel: ["adopt-new", "adopt-apply", "adopt-fee"] },
  { id: "adopt-new", q: { en: "How do I list my pet for adoption?", ar: "كيف أعرض حيواني للتبني؟" },
    k: ["list my pet", "list for adoption", "give away my", "give my cat for adoption", "give my dog for adoption", "rehome my", "اعرض للتبني", "ابي اعطي", "ابغى اعطي", "تبني قطتي", "ابحث له عن بيت"],
    a: { en: "Open Adopt → \"List a pet for adoption\": add photos, age, sex, vaccinated and neutered, temperament, city and district, and tick that you are the owner (or have permission), that it is not a wild animal, and that you will not ask for any money. Up to 3 listings a month.",
      ar: "افتح التبني ← «اعرض حيواناً للتبني»: أضف الصور والعمر والجنس والتطعيم والتعقيم والطباع والمدينة والحي، وأكد أنك المالك (أو لديك إذن) وأنه ليس حيواناً برياً وأنك لن تطلب أي مبلغ. حتى 3 إعلانات شهرياً." },
    go: [GO.adoptNew], rel: ["adopt-fee", "species", "adopt"] },
  { id: "adopt-apply", q: { en: "How do I apply to adopt?", ar: "كيف أتقدم للتبني؟" },
    k: ["apply", "application", "i want to adopt", "adopt a cat", "adopt a dog", "اتقدم", "طلب تبني", "ابي اتبنى", "ابغى اتبنى", "اتبنى قطه"],
    a: { en: "Open a listing and tap \"Apply to adopt\": your home type, other pets and experience, and tick that you will never pay before meeting the pet and can care for it for its whole life. Up to 5 applications a day.",
      ar: "افتح الإعلان واضغط «تقدّم للتبني»: نوع السكن والحيوانات الأخرى وخبرتك، وأكد أنك لن تدفع قبل مقابلة الحيوان وأنك تستطيع رعايته طوال حياته. حتى 5 طلبات يومياً." },
    go: [GO.adopt], rel: ["adopt-scam", "adopt-fee", "adopt"] },
  { id: "adopt-fee", q: { en: "Is there an adoption fee?", ar: "هل توجد رسوم للتبني؟" },
    k: ["adoption fee", "rehoming fee", "adoption free", "free adoption", "adoption cost", "price of adoption", "sell my", "selling", "buy a", "رسوم التبني", "سعر", "بيع", "شراء", "ابيع", "اشتري"],
    a: { en: "No. Adoption is free only; selling animals is not allowed. Listings that mention fees, a deposit, shipping, delivery or insurance are held for a moderator.",
      ar: "لا. التبني مجاني فقط وبيع الحيوانات ممنوع. الإعلانات التي تذكر رسوماً أو عربوناً أو شحناً أو توصيلاً أو تأميناً تنتظر المشرف." },
    go: [GO.adopt], rel: ["adopt-scam", "held", "free"] },
  { id: "adopt-scam", q: { en: "The other person wants a courier or won't meet. Is it a scam?", ar: "الطرف الآخر يريد التوصيل بمندوب أو يرفض المقابلة، هل هو احتيال؟" },
    k: ["courier", "shipping", "delivery", "won't meet", "refuses to meet", "cargo", "deposit", "مندوب", "شحن", "توصيل", "يرفض المقابله", "ما يبي يقابل", "عربون"],
    a: { en: "Very likely. Never pay a deposit, shipping or delivery fee, and never pay before meeting the pet in person. Report the chat message.",
      ar: "على الأرجح نعم. لا تدفع عربوناً أو رسوم شحن أو توصيل، ولا تدفع قبل أن تقابل الحيوان شخصياً. أبلغ عن رسالة المحادثة." },
    go: [GO.adopt], rel: ["scam-money", "report-post", "adopt-fee"] },
  { id: "species", q: { en: "Which animals can be listed for care or adoption?", ar: "ما الحيوانات المسموح بها في الرعاية والتبني؟" },
    k: ["which animals", "rabbit", "hamster", "guinea pig", "bird", "parrot", "species", "اي حيوانات", "ارنب", "هامستر", "خنزير غينيا", "طير", "ببغاء", "عصفور"],
    a: { en: "Cats, dogs, pet birds, rabbits and small rodents (hamsters, guinea pigs). Nothing else.",
      ar: "القطط والكلاب وطيور الزينة والأرانب والقوارض الصغيرة (الهامستر وخنزير غينيا) فقط." },
    go: [GO.adopt, GO.care], rel: ["wild", "adopt-new", "care-new"] },
  { id: "wild", q: { en: "Can I list a wild or exotic animal?", ar: "هل يمكنني عرض حيوان بري أو غريب؟" },
    k: ["wild", "exotic", "lion", "tiger", "monkey", "falcon", "snake", "fox", "turtle", "بري", "مفترس", "اسد", "نمر", "قرد", "صقر", "ثعبان", "ثعلب", "سلحفاه"],
    a: { en: "No. Wild, exotic and banned animals are not allowed on this site. Posts that name them wait for a moderator. For a wild animal in danger, contact the Ministry of Environment, Water and Agriculture (939).",
      ar: "لا. الحيوانات البرية والغريبة والممنوعة غير مسموح بها في الموقع، والمنشورات التي تذكرها تنتظر المشرف. وإذا رأيت حيواناً برياً في خطر فتواصل مع وزارة البيئة والمياه والزراعة (939)." },
    go: [GO.emergency], rel: ["species", "mewa", "held"] },
  { id: "vets", q: { en: "How do I find a vet near me?", ar: "كيف أجد طبيباً بيطرياً قريباً؟" },
    k: ["vet", "vets", "veterinary", "veterinarian", "clinic", "animal hospital", "pet shop", "near me", "بيطري", "طبيب بيطري", "دكتور بيطري", "عياده", "مستشفى بيطري", "محل حيوانات", "قريب مني"],
    a: { en: "Open Vets & health and tap \"Use my location\" or choose your city. Places are sorted by distance, with Directions and Google reviews buttons. The Google Maps and OpenStreetMap buttons always work.",
      ar: "افتح الأطباء والصحة واضغط «استخدم موقعي» أو اختر مدينتك. تُرتَّب الأماكن حسب المسافة مع زرّي الاتجاهات ومراجعات Google. وأزرار خرائط Google وOpenStreetMap تعمل دائماً." },
    go: [GO.vets], rel: ["open24", "rate-vet", "suggest-vet"] },
  { id: "open24", q: { en: "Is there a vet open 24 hours?", ar: "هل توجد عيادة بيطرية تعمل 24 ساعة؟" },
    k: ["24 hours", "open now", "night", "open 24", "emergency vet", "24 ساعه", "مفتوح الان", "بالليل", "طوارئ بيطريه"],
    a: { en: "The Emergency page lists the nearest places marked open 24 hours when we know them. Always call before you go to check they can see your pet.",
      ar: "تعرض صفحة الطوارئ أقرب الأماكن المعروفة بأنها تعمل 24 ساعة. اتصل دائماً قبل الذهاب للتأكد أنهم يستطيعون استقبال حيوانك." },
    go: [GO.emergency, GO.vets], rel: ["mewa", "vets", "when-vet"] },
  { id: "mewa", q: { en: "What is the ministry number 939?", ar: "ما هو رقم الوزارة 939؟" },
    k: ["939", "ministry", "mewa", "government", "animal welfare", "الوزاره", "وزاره البيئه", "البيئه والمياه والزراعه", "رفق بالحيوان"],
    a: { en: "939 is the toll-free general line of the Ministry of Environment, Water and Agriculture (MEWA) in Saudi Arabia. It is not a pet ambulance: for an emergency, go to a vet.",
      ar: "939 هو الرقم المجاني العام لوزارة البيئة والمياه والزراعة في السعودية. وليس إسعافاً للحيوانات: في الطوارئ اذهب إلى طبيب بيطري." },
    go: [GO.emergency], rel: ["open24", "wild", "vets"] },
  { id: "rate-vet", q: { en: "How do I rate a vet?", ar: "كيف أقيّم عيادة؟" },
    k: ["rate", "rating", "review", "stars", "تقييم", "قيم", "نجوم", "مراجعه"],
    a: { en: "On Vets & health, open \"Rate this place\": 1 to 5 stars and an optional comment of up to 300 characters. One rating per person per place; you can change it. Ratings are users' opinions.",
      ar: "في الأطباء والصحة افتح «قيّم هذا المكان»: من نجمة إلى 5 نجوم وتعليق اختياري حتى 300 حرف. تقييم واحد لكل شخص لكل مكان ويمكنك تغييره. التقييمات آراء المستخدمين." },
    go: [GO.vets], rel: ["suggest-vet", "vets", "report-post"] },
  { id: "suggest-vet", q: { en: "A clinic is missing. How do I add it?", ar: "عيادة غير موجودة، كيف أضيفها؟" },
    k: ["add a clinic", "suggest", "missing clinic", "add vet", "اضيف عياده", "اقتراح", "عياده ناقصه", "اضف"],
    a: { en: "On Vets & health, open \"Suggest a place\" (signed in). A moderator checks it before it appears.",
      ar: "في الأطباء والصحة افتح «اقترح مكاناً» (بعد تسجيل الدخول). يراجعه المشرف قبل أن يظهر." },
    go: [GO.vets], rel: ["rate-vet", "vets", "open24"] },
  { id: "heat", q: { en: "How do I protect my pet from the heat?", ar: "كيف أحمي حيواني من الحر؟" },
    k: ["heat", "hot", "summer", "sun", "temperature", "car", "الحر", "حر", "حراره", "الصيف", "الشمس", "سياره"],
    a: { en: "Following the ministry's (MEWA) advice: fresh water always, shade and good ventilation, no walks or play in the midday sun, never leave a pet in a car, and keep vaccinations up to date.",
      ar: "حسب نصائح وزارة البيئة والمياه والزراعة: ماء نظيف دائماً، وظل وتهوية جيدة، ولا مشي أو لعب في شمس الظهيرة، ولا تترك الحيوان في السيارة أبداً، وحافظ على التطعيمات." },
    go: [GO.tips], rel: ["emergency", "vaccines", "when-vet"] },
  { id: "vaccines", q: { en: "Which vaccinations does my pet need?", ar: "ما التطعيمات التي يحتاجها حيواني؟" },
    k: ["vaccine", "vaccination", "vaccinations", "rabies", "shots", "booster", "تطعيم", "تطعيمات", "لقاح", "سعار", "داء الكلب"],
    a: { en: "Cats and dogs need core vaccines and rabies on a schedule your vet sets; keep the record card. See Health tips for a short guide.",
      ar: "تحتاج القطط والكلاب التطعيمات الأساسية وتطعيم السعار حسب جدول يحدده الطبيب البيطري، واحتفظ ببطاقة التطعيم. راجع النصائح الصحية لدليل مختصر." },
    go: [GO.tips, GO.vets], rel: ["fleas", "heat", "when-vet"] },
  { id: "fleas", q: { en: "How do I deal with fleas and ticks?", ar: "كيف أتعامل مع البراغيث والقراد؟" },
    k: ["flea", "fleas", "tick", "ticks", "itching", "scratching", "worms", "برغوث", "براغيث", "قراد", "حكه", "يحك", "تحك", "ديدان"],
    a: { en: "Check the fur every week and wash the bedding. Use only products made for that animal and its weight; some dog products are deadly to cats. Ask a vet which product to use.",
      ar: "افحص الفرو كل أسبوع واغسل الفراش. استخدم فقط المنتجات المخصصة لذلك الحيوان ووزنه، فبعض منتجات الكلاب قاتلة للقطط. واسأل الطبيب البيطري عن المنتج المناسب." },
    go: [GO.tips], rel: ["vaccines", "medicine", "when-vet"] },
  { id: "poisons", q: { en: "Which foods are poisonous for pets?", ar: "ما الأطعمة السامة للحيوانات؟" },
    k: ["poisonous", "toxic", "dangerous food", "can my dog eat", "can my cat eat", "grapes", "onion", "lily", "lilies", "سام", "سامه", "اطعمه ممنوعه", "عنب", "بصل", "زنبق"],
    a: { en: "Common poisons: chocolate, grapes and raisins, onions and garlic, sugar-free gum (xylitol), lilies for cats, human medicines, rat poison and cleaning products. If your pet ate one, go to a vet now and take the packet.",
      ar: "من السموم الشائعة: الشوكولاتة والعنب والزبيب والبصل والثوم والعلكة الخالية من السكر (الزيليتول) والزنبق للقطط وأدوية البشر وسم الفئران ومواد التنظيف. إذا أكل حيوانك شيئاً منها فاذهب إلى الطبيب الآن وخذ العبوة معك." },
    go: [GO.emergency, GO.tips], rel: ["feeding", "emergency", "medicine"] },
  { id: "feeding", q: { en: "What should I feed my pet?", ar: "ماذا أطعم حيواني؟" },
    k: ["feed", "feeding", "food", "eat", "diet", "how much food", "اكل", "طعام", "اطعام", "اكله", "غذاء", "ياكل"],
    a: { en: "Food made for that animal and its age, fresh water every day, no cooked bones, and changes made slowly over a week. Rabbits need lots of hay. Ask your vet about amounts.",
      ar: "طعام مخصص لذلك الحيوان وعمره، وماء نظيف يومياً، ولا عظام مطبوخة، وغيّر الطعام تدريجياً خلال أسبوع. الأرانب تحتاج الكثير من التبن. واسأل طبيبك عن الكميات." },
    go: [GO.tips], rel: ["poisons", "when-vet", "vaccines"] },
  { id: "when-vet", q: { en: "When should I take my pet to a vet?", ar: "متى آخذ حيواني إلى الطبيب البيطري؟" },
    k: ["when to see a vet", "sick", "ill", "not eating", "vomiting", "diarrhea", "diarrhoea", "limping", "lethargic", "مريض", "مريضه", "لا ياكل", "ما ياكل", "استفراغ", "يستفرغ", "اسهال", "يعرج", "خامل"],
    a: { en: "Soon if your pet stops eating for a day (a rabbit for 12 hours), vomits or has diarrhoea for more than a day, limps, loses weight or drinks much more. Right now for any warning sign on the Emergency page.",
      ar: "قريباً إذا توقف عن الأكل يوماً (والأرنب 12 ساعة)، أو استفرغ أو أصابه إسهال أكثر من يوم، أو عرج، أو نقص وزنه، أو صار يشرب أكثر بكثير. وفوراً عند أي علامة خطر في صفحة الطوارئ." },
    go: [GO.vets, GO.emergency], rel: ["emergency", "medicine", "vets"] },
  { id: "medicine", q: { en: "What medicine or dose should I give my pet?", ar: "ما الدواء أو الجرعة التي أعطيها لحيواني؟" },
    k: ["medicine", "dose", "dosage", "how many tablets", "painkiller", "paracetamol", "panadol", "ibuprofen", "antibiotic", "treatment", "diagnose", "دواء", "جرعه", "حبوب", "مسكن", "بنادول", "مضاد حيوي", "علاج", "تشخيص"],
    a: { en: "I can't give a diagnosis, treatment or medicine doses. Please contact a licensed vet. Never give human medicines such as paracetamol or ibuprofen: they can kill pets.",
      ar: "لا أستطيع تقديم تشخيص أو علاج أو جرعات أدوية. تواصل مع طبيب بيطري مرخّص. ولا تعطِ أدوية البشر مثل الباراسيتامول أو الإيبوبروفين، فقد تقتل الحيوان." },
    go: [GO.vets], rel: ["when-vet", "poisons", "emergency"] },
  { id: "legal", q: { en: "Is it legal? Can I take someone to court?", ar: "هل هذا نظامي؟ هل أستطيع رفع قضية؟" },
    k: ["legal", "law", "lawyer", "court", "police", "sue", "complaint against", "قانون", "نظام", "محامي", "محكمه", "شرطه", "قضيه", "شكوى ضد"],
    a: { en: "I can't give legal advice. For a legal question, please ask a lawyer or the relevant authority. Our Terms and Privacy notice are general information.",
      ar: "لا أستطيع تقديم استشارة نظامية. للأسئلة النظامية اسأل محامياً أو الجهة المختصة. الشروط وإشعار الخصوصية معلومات عامة." },
    go: [GO.terms, GO.privacy], rel: ["privacy", "report-post", "contact"] },
  { id: "details", q: { en: "Can you give me someone's phone number or address?", ar: "هل تعطيني رقم أو عنوان شخص؟" },
    k: ["phone number of", "address of", "who posted", "owner's number", "owner details", "contact details", "رقم صاحب", "عنوان صاحب", "من نشر", "بيانات صاحب", "رقم جواله"],
    a: { en: "No. I never share anyone's details. Use private messages on the post; the other person decides what to share.",
      ar: "لا. لا أشارك بيانات أي شخص. استخدم الرسائل الخاصة في المنشور، والطرف الآخر يقرر ما يشاركه." },
    go: [GO.mine], rel: ["messages", "privacy", "report-post"] },
  { id: "contact", q: { en: "How do I contact the team?", ar: "كيف أتواصل مع الفريق؟" },
    k: ["contact", "email", "team", "support", "talk to a person", "feedback", "تواصل", "ايميل", "بريد", "الفريق", "اقتراح للموقع", "شكوى"],
    a: { en: "Email us at the address in the footer and the Privacy notice. We reply to privacy requests within 30 days.",
      ar: "راسلنا على البريد الموجود أسفل الصفحة وفي إشعار الخصوصية. نرد على طلبات الخصوصية خلال 30 يوماً." },
    go: [GO.privacy], rel: ["privacy", "report-post", "bot-privacy"] },
  { id: "bot-privacy", q: { en: "Do you save my questions?", ar: "هل تحفظون أسئلتي؟" },
    k: ["save my questions", "is this ai", "chatbot", "bot", "who are you", "are you human", "تحفظون", "اسئلتي", "روبوت", "من انت", "ذكاء"],
    a: { en: "No. I am a simple help guide that answers from a fixed list on this page. Your questions stay on your device: they are not saved or sent anywhere, and no AI service is used.",
      ar: "لا. أنا دليل مساعدة بسيط يجيب من قائمة ثابتة في هذه الصفحة. تبقى أسئلتك على جهازك: لا تُحفظ ولا تُرسل إلى أي مكان، ولا تُستخدم أي خدمة ذكاء اصطناعي." },
    go: [GO.privacy], rel: ["privacy", "contact", "about"] },
  { id: "terms", q: { en: "What are the rules?", ar: "ما هي القواعد؟" },
    k: ["rules", "terms", "allowed", "not allowed", "القواعد", "الشروط", "مسموح", "ممنوع"],
    a: { en: "Post only real lost, found, care or free adoption items; no selling, adverts, money requests, scams or abuse; no wild animals. Moderators may hide content or block accounts.",
      ar: "انشر فقط حالات فقدان أو عثور أو رعاية أو تبنٍّ مجاني حقيقية؛ لا بيع ولا إعلانات ولا طلب مال ولا احتيال ولا إساءة ولا حيوانات برية. يمكن للمشرفين الإخفاء أو حظر الحساب." },
    go: [GO.terms], rel: ["held", "limits", "wild"] },
  { id: "emergency", q: { en: "My pet has a warning sign. What do I do?", ar: "حيواني تظهر عليه علامة خطر، ماذا أفعل؟" },
    k: ["emergency", "urgent", "dying", "طوارئ", "عاجل", "يموت", "حالة طارئه"],
    a: { en: "See a vet now. Call the clinic on your way so they are ready, and open the Emergency page for the nearest places. I can't give a diagnosis or treatment.",
      ar: "اذهب إلى طبيب بيطري الآن. اتصل بالعيادة في الطريق ليستعدوا، وافتح صفحة الطوارئ لأقرب الأماكن. لا أستطيع تقديم تشخيص أو علاج." },
    go: [GO.emergency, GO.vets], rel: ["open24", "poisons", "heat"] }
];

// Warning signs: these always answer "see a vet now" with the Emergency page (EN + AR, common spellings).
const WARNING = ["not breathing", "can't breathe", "cant breathe", "cannot breathe", "trouble breathing", "difficulty breathing", "struggling to breathe", "breathing fast", "gasping",
  "bleeding", "bleeds", "poison", "poisoned", "poisoning", "ate chocolate", "eaten chocolate", "ate grapes", "ate raisins", "ate onion", "ate a lily", "ate lily", "rat poison", "antifreeze",
  "heatstroke", "heat stroke", "collapsed", "collapse", "unconscious", "seizure", "seizures", "convulsion", "convulsions", "fitting", "can't pee", "cant pee", "cannot pee", "can't urinate",
  "cannot urinate", "not peeing", "straining to pee", "hit by a car", "hit by car", "run over", "car accident",
  "لا يتنفس", "ما يتنفس", "ماتتنفس", "ما تتنفس", "لا تتنفس", "صعوبه في التنفس", "صعوبه تنفس", "ضيق تنفس", "يلهث بشده", "نزيف", "ينزف", "تنزف", "تسمم", "مسموم", "مسمومه", "سموم",
  "اكل شوكولاته", "اكلت شوكولاته", "اكل عنب", "اكلت عنب", "سم فئران", "ضربه شمس", "ضربه حر", "اغماء", "مغمى", "فاقد الوعي", "نوبه", "نوبات", "تشنج", "تشنجات", "صرع",
  "لا يبول", "ما يبول", "لا تبول", "ما تبول", "ما يقدر يبول", "ما تقدر تبول", "احتباس البول", "صدمته سياره", "صدمتها سياره", "دهسته", "دهستها", "حادث سياره"];

const STOP = new Set(("the a an i my me is are am to of in on at for how do does did can could what where when why which who it its this that with and or you your we our be will would should please about "
  + "there have has get got any some from was were not no yes if so as by just also want need tell know "
  + "في من على عن الى الي ان كيف ماذا ما هل لماذا متى اين كم انا هو هي هذا هذه هذي لي عندي او يا اريد ابي ابغى ممكن لو مع بعد قبل كل شي شيء وش ايش").split(/\s+/));

// Arabic and English normalisation shared by the questions and the keywords.
export function normalize(text) {
  return String(text || "").normalize("NFKC").toLowerCase()
    .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x6F0))
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "").replace(/\p{Cf}/gu, "")
    .replace(/[أإآٱ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/ؤ/g, "و").replace(/ئ/g, "ي")
    .replace(/[’‘`]/g, "'").replace(/[^\p{L}\p{N}' ]+/gu, " ").replace(/\s+/g, " ").trim();
}
// A light stem so "posts" / "post" and "القطه" / "قطه" / "وقطتي" meet.
function stem(w) {
  if (/^[a-z0-9']+$/.test(w)) {
    w = w.replace(/'s$/, "").replace(/'/g, "");
    if (w.length > 4 && w.endsWith("ies")) return w.slice(0, -3) + "y";
    if (w.length > 5 && w.endsWith("ing")) return w.slice(0, -3);
    if (w.length > 4 && w.endsWith("ed")) return w.slice(0, -2);
    if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
    return w;
  }
  for (const p of ["وال", "بال", "فال", "كال", "لل", "ال", "و"]) if (w.startsWith(p) && w.length - p.length >= 3) { w = w.slice(p.length); break; }
  for (const s of ["هم", "ها", "كم", "ات", "ين", "ون", "تي", "ه", "ي", "ك"]) if (w.endsWith(s) && w.length - s.length >= 3) { w = w.slice(0, -s.length); break; }
  return w;
}
const toks = text => normalize(text).split(" ").filter(Boolean).map(stem);
const seq = text => " " + toks(text).join(" ") + " ";
const PREP = HELP.map(e => ({ e, k: e.k.map(seq), q: new Set([...toks(e.q.en), ...toks(e.q.ar)].filter(w => w.length > 2 && !STOP.has(w))) }));
const WARN = WARNING.map(seq);
const SAFETY = new Set(["medicine", "legal", "details", "codes"]);

export function isWarning(text) { const s = seq(text); return WARN.some(w => s.includes(w)); }

// Best answer for a question: { entry, related: [3 entries], emergency } or { entry: null, related } when unknown.
export function askHelp(text) {
  const s = seq(text), words = s.trim().split(" ").filter(w => w && !STOP.has(w));
  const byId = id => HELP.find(x => x.id === id);
  if (isWarning(text)) { const e = byId("emergency"); return { entry: e, emergency: true, related: e.rel.map(byId) }; }
  let best = null, top = 0;
  for (const p of PREP) {
    let sc = 0;
    for (const k of p.k) if (k.trim() && s.includes(k)) sc += 1 + k.trim().split(" ").length;
    for (const w of words) if (p.q.has(w)) sc += 0.5;
    if (sc && SAFETY.has(p.e.id)) sc *= 2; // never a dose, legal advice, anyone's details or a code: these answers win
    if (sc > top) { top = sc; best = p.e; }
  }
  if (!best || top < 2) return { entry: null, emergency: false, related: ["report-lost", "vets", "contact"].map(byId) };
  return { entry: best, emergency: false, related: best.rel.map(byId).filter(Boolean).slice(0, 3) };
}

/* ---------- the floating "Help" chat (on every page) ---------- */
const UI = {
  en: { fab: "Help", title: "Help", close: "Close help", intro: "Hi! Ask me about lost and found pets, pet care, adoption, vets or your account.",
    privacy: "Your questions stay on this device: they are not saved or sent anywhere. No AI service is used.",
    ph: "Type your question", ask: "Ask", label: "Your question", related: "Related questions", popular: "Popular questions", you: "You",
    unknown: "I don't know that yet.", contactPre: "You can email the team:", contactNone: "You can reach the team through the email in the Privacy notice.",
    medical: "General information only, not a diagnosis or treatment. Contact a licensed vet.", vetNow: "See a vet now." },
  ar: { fab: "مساعدة", title: "المساعدة", close: "إغلاق المساعدة", intro: "مرحباً! اسألني عن الحيوانات المفقودة والتي وُجدت والرعاية والتبني والأطباء البيطريين أو حسابك.",
    privacy: "أسئلتك تبقى على جهازك: لا تُحفظ ولا تُرسل إلى أي مكان. ولا تُستخدم أي خدمة ذكاء اصطناعي.",
    ph: "اكتب سؤالك", ask: "اسأل", label: "سؤالك", related: "أسئلة ذات صلة", popular: "أسئلة شائعة", you: "أنت",
    unknown: "لا أعرف إجابة هذا بعد.", contactPre: "يمكنك مراسلة الفريق:", contactNone: "يمكنك التواصل مع الفريق عبر البريد في إشعار الخصوصية.",
    medical: "معلومات عامة فقط، وليست تشخيصاً أو علاجاً. تواصل مع طبيب بيطري مرخّص.", vetNow: "اذهب إلى طبيب بيطري الآن." }
};
const POPULAR = ["report-lost", "vets", "adopt"];
const HEALTH = new Set(["heat", "vaccines", "fleas", "poisons", "feeding", "when-vet", "medicine", "emergency"]);
const escH = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ICON = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"/><path d="M9.6 9.3a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.1-2.4 3.8M12 17.2v.01"/></svg>';
const XICON = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18"/></svg>';

// mountHelp({ getLang, cfg }) adds the button and the panel to the page. Returns { refresh, open, ask }.
export function mountHelp({ getLang, cfg }) {
  const L = () => UI[getLang() === "ar" ? "ar" : "en"];
  const fab = document.createElement("button");
  fab.type = "button"; fab.id = "helpFab"; fab.className = "help-fab";
  fab.setAttribute("aria-controls", "helpPanel"); fab.setAttribute("aria-expanded", "false");
  const panel = document.createElement("section");
  panel.id = "helpPanel"; panel.className = "help-panel"; panel.hidden = true;
  panel.setAttribute("role", "dialog"); panel.setAttribute("aria-labelledby", "helpTitle");
  document.body.append(fab, panel);
  // v1.29 (B20261207112014): slide the button away while scrolling down, bring it back on scroll up (phones, via CSS).
  let lastY = scrollY;
  addEventListener("scroll", () => { const y = scrollY; if (Math.abs(y - lastY) > 8) { document.body.classList.toggle("fab-away", y > lastY && y > 120); lastY = y; } }, { passive: true });
  const lang = () => (getLang() === "ar" ? "ar" : "en");
  const btns = (list, cls) => list.map(e => `<button type="button" class="help-q ${cls}" data-hq="${escH(e.id)}">${escH(e.q[lang()])}</button>`).join("");
  function render() {
    const l = L();
    fab.innerHTML = `${ICON}<span class="help-fab-l">${escH(l.fab)}</span>`; fab.setAttribute("aria-label", l.fab);
    panel.innerHTML = `<div class="help-head"><h2 id="helpTitle">${ICON}${escH(l.title)}</h2>
      <button type="button" class="icon-btn" id="helpClose" aria-label="${escH(l.close)}">${XICON}</button></div>
      <p class="help-note" id="helpPrivacy">${escH(l.privacy)}</p>
      <div class="help-log" id="helpLog" aria-live="polite"><div class="help-msg bot"><p>${escH(l.intro)}</p>
        <p class="help-sub">${escH(l.popular)}</p><div class="help-qs">${btns(POPULAR.map(id => HELP.find(x => x.id === id)), "")}</div></div></div>
      <form class="help-form" id="helpForm"><label class="sr-only" for="helpQ">${escH(l.label)}</label>
        <input id="helpQ" type="text" maxlength="200" autocomplete="off" dir="auto" placeholder="${escH(l.ph)}">
        <button class="btn sm primary" type="submit" id="helpAsk">${escH(l.ask)}</button></form>`;
    panel.querySelector("#helpClose").onclick = () => close(true);
    panel.querySelector("#helpForm").onsubmit = ev => { ev.preventDefault(); const i = panel.querySelector("#helpQ"); const q = i.value.trim(); if (q) { ask(q); i.value = ""; } };
    wireQs(panel);
  }
  function wireQs(root) { root.querySelectorAll("[data-hq]").forEach(b => b.onclick = () => { const e = HELP.find(x => x.id === b.dataset.hq); if (e) show(e.q[lang()], { entry: e, emergency: false, related: e.rel.map(id => HELP.find(x => x.id === id)).filter(Boolean) }); }); }
  function show(question, res) {
    const l = L(), log = panel.querySelector("#helpLog"), lg = lang();
    const you = document.createElement("div"); you.className = "help-msg you"; you.innerHTML = `<span class="sr-only">${escH(l.you)}: </span><p dir="auto"></p>`; you.querySelector("p").textContent = question;
    const bot = document.createElement("div"); bot.className = "help-msg bot" + (res.emergency ? " urgent" : "");
    if (res.entry) {
      const e = res.entry;
      bot.innerHTML = `${res.emergency ? `<p class="help-urgent"><b>${escH(l.vetNow)}</b></p>` : ""}<p>${escH(e.a[lg])}</p>
        ${HEALTH.has(e.id) || res.emergency ? `<p class="help-sub medical-note">${escH(l.medical)}</p>` : ""}
        ${e.go.length ? `<div class="help-go">${e.go.map(g => `<a class="btn sm${g[0] === "#emergency" ? " lost" : ""}" href="${escH(g[0])}" data-hgo>${escH(lg === "ar" ? g[2] : g[1])}</a>`).join("")}</div>` : ""}`;
    } else {
      const mail = cfg && cfg.contactEmail ? String(cfg.contactEmail) : "";
      bot.innerHTML = `<p class="help-unknown">${escH(l.unknown)}</p><p>${mail ? `${escH(l.contactPre)} <a href="mailto:${escH(mail)}"><bdi>${escH(mail)}</bdi></a>` : `${escH(l.contactNone)} <a href="#privacy" data-hgo>${escH(UI[lg].title === "Help" ? "Privacy notice" : "إشعار الخصوصية")}</a>`}</p>`;
    }
    if (res.related && res.related.length) bot.insertAdjacentHTML("beforeend", `<p class="help-sub">${escH(l.related)}</p><div class="help-qs">${btns(res.related, "rel")}</div>`);
    log.append(you, bot);
    wireQs(bot);
    bot.querySelectorAll("[data-hgo]").forEach(a => a.addEventListener("click", () => close(false)));
    bot.scrollIntoView({ block: "nearest" }); log.scrollTop = log.scrollHeight;
  }
  function ask(q) { open(); show(q, askHelp(q)); }
  function open() {
    if (!panel.hidden) return;
    panel.hidden = false; fab.setAttribute("aria-expanded", "true"); document.body.classList.add("help-open");
    const i = panel.querySelector("#helpQ"); if (i) i.focus();
  }
  function close(focusBack) {
    panel.hidden = true; fab.setAttribute("aria-expanded", "false"); document.body.classList.remove("help-open");
    if (focusBack) fab.focus();
  }
  fab.onclick = () => (panel.hidden ? open() : close(true));
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !panel.hidden) close(true); });
  render();
  return { refresh: () => { const was = !panel.hidden; render(); if (was) panel.hidden = false; }, open, ask, close };
}
