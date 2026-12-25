/* Optional UI-only localization. English in the Studio remains the source of truth. */
(() => {
  'use strict';

  const storageKey = 'kurdsub_ui_lang';
  const phrases = new Map(`
Home|سەرەکی
Features|تایبەتمەندییەکان
Free Trial|پلانەکان
Free Trial & Plans|تاقیکردنەوەی خۆڕایی و پلانەکان
Upload|بارکردن
Upload Audio|بارکردن
Workspace|شوێنی کار
Projects|پڕۆژەکان
Settings|ڕێکخستنەکان
Account|ڕێکخستنەکان
Account & Settings|هەژمار و ڕێکخستنەکان
Log in|چوونەژوورەوە
Start free|دەستپێبکە
Sign up|خۆت تۆمار بکە
Sign out|چوونەدەرەوە
FAQ|پرسیارە باوەکان
Primary navigation|ڕێنیشاندەری سەرەکی
KurdSub Home|پەڕەی سەرەکیی KurdSub
Toggle Menu|کردنەوە یان داخستنی پێڕست
Skip to content|بڕۆ بۆ ناوەڕۆک
Kurdish Sorani subtitles for your recordings.|ژێرنووسی کوردیی سۆرانی بۆ تۆمارەکانت.
Transcribe and subtitle English audio or video on your own server.|دەنگ و ڤیدیۆی ئینگلیزی لەسەر سێرڤەری خۆت بکە بە دەق و ژێرنووس.
Upload a recording|تۆمارێک بار بکە
Open Workspace|شوێنی کار بکەرەوە
See how it works|ببینە چۆن کار دەکات
Subtitle sample|نموونەی ژێرنووس
Self-hosted privacy|پاراستنی تایبەتمەندی لە سێرڤەری خۆت
Runs on the server's CPU|لەسەر CPUـی سێرڤەرەکەت کار دەکات
Third-party AI services|خزمەتگوزاریی زیرەکیی دەستکردی دەرەکی
Recordings stay on this server|تۆمارەکان لەم سێرڤەرە دەمێننەوە
Audio & video formats|فۆرماتی دەنگ و ڤیدیۆ
Full Pro Free Trial|تاقیکردنەوەی خۆڕایی پلانی Pro
14 days|١٤ ڕۆژ
No credit card required|کارتی بانکی پێویست نییە
Built for Kurdish Sorani subtitles|تایبەت بە ژێرنووسی کوردیی سۆرانی
Every stage from raw audio normalization to right-to-left timestamp editing runs on the server's CPU.|هەموو هەنگاوەکان، لە ئامادەکردنی دەنگەوە تا دەستکاریکردنی کاتی ژێرنووسی ڕاست‌بۆچەپ، لەسەر CPUـی سێرڤەرەکەت جێبەجێ دەکرێن.
FFmpeg Chunked Processing|پرۆسەکردنی بەش‌بەش بە FFmpeg
Normalizes MP3, WAV, M4A, AAC, FLAC, OGG, and MP4/MKV/MOV/WEBM video tracks cleanly and extracts audio with FFmpeg while keeping timestamps intact.|دەنگی MP3، WAV، M4A، AAC، FLAC و OGG ئامادە دەکات و بە FFmpeg دەنگ لە ڤیدیۆی MP4، MKV، MOV و WEBM دەردەهێنێت، بەبێ گۆڕینی کاتەکان.
faster-whisper English STT|گۆڕینی دەنگی ئینگلیزی بۆ دەق بە faster-whisper
The base model transcribes English on CPU with INT8 weights and voice activity detection.|مۆدێلی base دەنگی ئینگلیزی دەکات بە دەق لەسەر CPU، بە کێشی INT8 و دۆزینەوەی بەشەکانی قسەکردن.
NLLB-200 Sorani Translation|وەرگێڕانی سۆرانی بە NLLB-200
Uses INT8 quantized NLLB-200 Distilled 600M targeting|مۆدێلی NLLB-200 Distilled 600M بە INT8 بەکار دەهێنێت بۆ
Arabic-script Kurdish Sorani.|، واتە کوردیی سۆرانی بە نووسینی عەرەبی.
Synchronized Timeline Editor|دەستکاریکەری هێڵی کاتی هاوکات
Edit English and RTL Sorani inline, fine-tune timestamps, split or merge lines, and replay individual segments.|دەقی ئینگلیزی و سۆرانی لە هەمان شوێندا دەستکاری بکە، کاتەکان ڕێک بخە، دێڕەکان دابەش یان یەک بخە و هەر بەشێک دووبارە لێ بدەوە.
Private project storage|هەڵگرتنی تایبەتیی پڕۆژەکان
Open your saved recording and subtitles from your account.|تۆمار و ژێرنووسە پاشەکەوتکراوەکانت لە هەژمارەکەت بکەرەوە.
UTF-8 RTL Exports|هەناردەی ڕاست‌بۆچەپ بە UTF-8
Export clean SRT, VTT, TXT, and JSON files with UTF-8 BOM and RTL isolation marks ready for Premiere or VLC.|فایلی SRT، VTT، TXT و JSON بە UTF-8 BOM و نیشانەکانی ڕاست‌بۆچەپ هەناردە بکە، ئامادە بۆ Premiere یان VLC.
From recording to subtitles in four steps|لە تۆمارەوە بۆ ژێرنووس بە چوار هەنگاو
1. Upload a recording|١. تۆمارێک بار بکە
2. Prepare and transcribe|٢. ئامادەکردن و گۆڕین بۆ دەق
3. Translate to Sorani|٣. وەرگێڕان بۆ سۆرانی
4. Review and export|٤. پێداچوونەوە و هەناردەکردن
Drop MP3, WAV, M4A, AAC, FLAC, OGG, or video (MP4, MKV, MOV, WEBM) files into the uploader.|فایلی MP3، WAV، M4A، AAC، FLAC، OGG یان ڤیدیۆی MP4، MKV، MOV و WEBM بار بکە.
FFmpeg normalizes audio while faster-whisper creates timed English text.|FFmpeg دەنگەکە ئامادە دەکات و faster-whisper دەقی ئینگلیزی بە کاتەکانیەوە دروست دەکات.
NLLB-200 INT8 converts lines into natural|مۆدێلی NLLB-200 INT8 دێڕەکان وەردەگێڕێت بۆ
Edit side by side, replay lines, preview video with live Sorani overlays, and download SRT, VTT, TXT, JSON, or burned-in MP4.|دەقەکان لە تەنیشت یەک دەستکاری بکە، بەشەکان دووبارە لێ بدەوە، ڤیدیۆکە بە ژێرنووسی سۆرانی ببینە و SRT، VTT، TXT، JSON یان MP4 بە ژێرنووسی جێگیر دابگرە.
Why translate locally?|بۆچی لە سێرڤەری خۆت وەرگێڕان بکەیت؟
Keep private interviews, podcasts, and lectures completely under your control.|چاوپێکەوتن، پۆدکاست و وانە تایبەتییەکانت لە ژێر دەسەڵاتی خۆتدا بهێڵەوە.
Typical Cloud Tools|ئامرازە باوەکانی هەور
Uploads private recordings to third-party servers|تۆمارە تایبەتییەکان دەنێرێت بۆ سێرڤەری دەرەکی
Requires paid API keys and per-minute billing|کلیلی APIـی بەرامبەر پارە و پارەدان بەپێی خولەک دەوێت
Often mixes Sorani with Kurmanji or Arabic|زۆرجار سۆرانی لەگەڵ کورمانجی یان عەرەبی تێکەڵ دەکات
Broken RTL cursor and Unicode subtitle exports|کێشە لە نیشاندەری ڕاست‌بۆچەپ و هەناردەی ژێرنووسی Unicode
KurdSub Local Sorani Studio|ستۆدیۆی سۆرانیی KurdSub لە سێرڤەری خۆت
Audio stays on your own server and is never sent to third-party AI services|دەنگ لە سێرڤەری خۆت دەمێنێتەوە و بۆ خزمەتگوزاریی دەرەکی نانێردرێت
Zero API keys required for faster-whisper & NLLB-200|بۆ faster-whisper و NLLB-200 کلیلی API پێویست نییە
Targets|ئامانجی وەرگێڕان
Arabic-script Kurdish Sorani|، کوردیی سۆرانی بە نووسینی عەرەبی
UTF-8 BOM + RTL-isolated SRT, VTT, TXT & JSON exports|هەناردەی SRT، VTT، TXT و JSON بە UTF-8 BOM و نیشانەکانی ڕاست‌بۆچەپ
Plans and free trial|پلانەکان و تاقیکردنەوەی خۆڕایی
Try every Pro Studio preset free for 14 days — no credit card required. Run local models free forever.|هەموو تایبەتمەندییەکانی Pro Studio بۆ ١٤ ڕۆژ بە خۆڕایی تاقی بکەرەوە. کارتی بانکی پێویست نییە. مۆدێلە ناوخۆییەکان هەمیشە خۆڕایین.
Billing cycle|ماوەی پارەدان
Monthly|مانگانە
Yearly|ساڵانە
Your 14-day Free Trial is active.|تاقیکردنەوە خۆڕاییە ١٤ ڕۆژەکەت چالاکە.
Upload Audio Now|ئێستا دەنگ بار بکە
Unavailable|بەردەست نییە
Currently unavailable|لە ئێستادا بەردەست نییە
Local Open|پلانی ناوخۆیی خۆڕایی
/ forever|/ هەمیشە
Run faster-whisper base & NLLB-200 INT8 on CPU with zero fees.|مۆدێلەکانی faster-whisper base و NLLB-200 INT8 بە خۆڕایی لەسەر CPU بەکار بهێنە.
100% local CPU inference|هەموو پرۆسەکردنەکە لەسەر CPUـی سێرڤەری خۆتە
Side-by-side EN & Sorani RTL editor|دەستکاریی دەقی ئینگلیزی و سۆرانیی ڕاست‌بۆچەپ لە تەنیشت یەک
UTF-8 SRT, VTT, TXT & JSON export|هەناردەی SRT، VTT، TXT و JSON بە UTF-8
Account-based saved projects|پاشەکەوتکردنی پڕۆژە لە هەژمارەکەت
Pro Studio • Trial|تاقیکردنەوەی Pro Studio
14-Day Free Trial|تاقیکردنەوەی خۆڕایی بۆ ١٤ ڕۆژ
/ month after trial|/ مانگانە دوای تاقیکردنەوە
Full studio presets with bilingual SRT export, Sorani font controls, and saved projects.|تایبەتمەندییە تەواوەکانی ستۆدیۆ، لەگەڵ هەناردەی SRTـی دووزمانە، ڕێکخستنی فۆنتی سۆرانی و پاشەکەوتکردنی پڕۆژە.
Everything in Local Open|هەموو تایبەتمەندییەکانی پلانی ناوخۆیی خۆڕایی
5 full trial recordings included right away|لە سەرەتاوە ٥ تۆماری تەواو بۆ تاقیکردنەوە
Bilingual SRT & custom Sorani font controls|SRTـی دووزمانە و ڕێکخستنی فۆنتی سۆرانی
SRT, VTT, TXT & JSON export presets|ڕێکخستنە ئامادەکانی هەناردەی SRT، VTT، TXT و JSON
No credit card needed to start|بۆ دەستپێکردن کارتی بانکی پێویست نییە
Team / Media House|تیم / دامەزراوەی میدیایی
/ month|/ مانگانە
Built for podcasts, newsrooms, and translation teams sharing Kurdish glossaries.|بۆ پۆدکاست، ژووری هەواڵ و تیمەکانی وەرگێڕان کە فەرهەنگی کوردی هاوبەش دەکەن.
Self-hosted Node.js and local CPU worker|Node.js و پرۆسەکردن بە CPU لە سێرڤەری خۆت
Custom technical terms & name glossary|فەرهەنگی تایبەتی بۆ زاراوە و ناوەکان
Single-job FIFO queue for long MP4 files|ڕیزی چاوەڕوانی بۆ MP4ـی درێژ؛ هەر جارە و یەک کار
Account-scoped saved projects & media|پاشەکەوتکردنی پڕۆژە و میدیا لە هەژمارەکەت
Start 14-Day Free Trial|تاقیکردنەوەی خۆڕایی ١٤ ڕۆژە دەست پێ بکە
Start Free Trial|تاقیکردنەوەی خۆڕایی دەست پێ بکە
Trial Active|تاقیکردنەوە چالاکە
Use Free Local Mode|پلانی ناوخۆیی خۆڕایی بەکار بهێنە
Choose Team Plan|پلانی تیم هەڵبژێرە
Trial Active — Upload Audio|تاقیکردنەوە چالاکە؛ دەنگ بار بکە
Select Plan|پلان هەڵبژێرە
Frequently asked questions|پرسیارە باوەکان
Short, straight answers about local models, Sorani quality, and the Free Trial.|وەڵامی کورت دەربارەی مۆدێلە ناوخۆییەکان، کوالێتیی سۆرانی و تاقیکردنەوەی خۆڕایی.
How does the 14-day Free Trial work?|تاقیکردنەوە خۆڕاییە ١٤ ڕۆژەکە چۆن کار دەکات؟
Click|کرتە بکە لە
to unlock all Pro Studio presets and bilingual export presets on your account — no credit card required. You can inspect your current plan, remaining days, and recordings used in|بۆ بەکارهێنانی هەموو تایبەتمەندییەکانی Pro Studio و هەناردەی دووزمانە لە هەژمارەکەت. کارتی بانکی پێویست نییە. پلانی ئێستا، ڕۆژە ماوەکان و ژمارەی تۆمارەکانت ببینە لە
. Trial usage resets are handled by an administrator in the Admin Panel.|. بەڕێوەبەر دەتوانێت ژمارەی تۆمارەکانی تاقیکردنەوە لە پانێڵی بەڕێوەبەری سفر بکاتەوە.
Which models does KurdSub use?|KurdSub چ مۆدێلێک بەکار دەهێنێت؟
English audio is transcribed by|دەنگی ئینگلیزی دەکرێت بە دەق لەلایەن
on CPU with INT8 weights and voice activity detection, then translated to Arabic-script Sorani (|لەسەر CPU بە کێشی INT8 و دۆزینەوەی بەشەکانی قسەکردن. پاشان وەردەگێڕدرێت بۆ سۆرانی بە نووسینی عەرەبی (
) using|) بە مۆدێلی
. The models are installed on the server and run fully offline once set up.|. مۆدێلەکان لەسەر سێرڤەر دادەمەزرێن و دوای ئامادەکردن بەبێ ئینتەرنێت کار دەکەن.
Does it need a GPU or cloud AI service?|GPU یان خزمەتگوزاریی زیرەکیی دەستکردی هەوری پێویستە؟
No. Quantized INT8 CPU models (|نەخێر. مۆدێلەکانی CPU بە INT8 (
and|و
) run on the server without a GPU or paid APIs.|) لەسەر سێرڤەر کار دەکەن، بەبێ GPU یان APIـی پارەدار.
Will Kurdish Sorani subtitles display properly in Premiere or VLC?|ژێرنووسی کوردیی سۆرانی لە Premiere یان VLC بە دروستی پیشان دەدرێت؟
Yes. All SRT, VTT, TXT, and JSON exports use UTF-8 encoding (with BOM for subtitle players) and RTL isolation characters so Kurdish Sorani letters connect accurately.|بەڵێ. هەموو هەناردەکانی SRT، VTT، TXT و JSON بە UTF-8 (لەگەڵ BOM بۆ پلەیەرەکان) و نیشانەکانی ڕاست‌بۆچەپ دەنووسرێن تا پیتەکانی سۆرانی بە دروستی بە یەکەوە بلکێن.
Subtitle your next recording|ژێرنووس بۆ تۆماری داهاتووت دروست بکە
Your 14-day Free Trial includes full Pro presets. Set up in two minutes and translate your next recording on your own server.|تاقیکردنەوە خۆڕاییە ١٤ ڕۆژەکەت هەموو تایبەتمەندییەکانی Pro لەخۆ دەگرێت. لە دوو خولەکدا ئامادەی بکە و تۆماری داهاتووت لە سێرڤەری خۆت وەربگێڕە.
Product|بەرهەم
How it works|چۆن کار دەکات
Pricing|نرخەکان
Security & Privacy|ئاسایش و تایبەتمەندی
Studio|ستۆدیۆ
Workspace Editor|دەستکاریکەری شوێنی کار
Pipeline|هەنگاوەکانی پرۆسەکردن
Privacy|تایبەتمەندی
Terms|مەرجەکان
Subtitle style and effects|شێواز و کاریگەریی ژێرنووس
Drag the subtitle on the video, or enter X and Y coordinates. Save the project to keep your design.|ژێرنووسەکە لەسەر ڤیدیۆ ڕابکێشە، یان شوێنی X و Y بنووسە. پڕۆژەکە پاشەکەوت بکە بۆ هێشتنەوەی دیزاینەکەت.
Top|سەرەوە
Center|ناوەڕاست
Bottom|خوارەوە
Reset style|گەڕاندنەوەی شێوازی بنەڕەتی
X position (%)|شوێنی X (%)
Y position (%)|شوێنی Y (%)
Font family|جۆری فۆنت
Font size|قەبارەی فۆنت
Font weight|ئەستووریی فۆنت
Letter spacing|بۆشایی نێوان پیتەکان
Line height|بەرزیی دێڕ
Text color|ڕەنگی دەق
Highlight color|ڕەنگی دیاریکردن
Background box|چوارچێوەی پاشبنەما
Background color|ڕەنگی پاشبنەما
Box opacity (%)|تۆخیی پاشبنەما (%)
Corner radius|خاڵە بازنەییەکان
Box padding|بۆشایی ناو چوارچێوە
Outline width|ئەستووریی هێڵی دەوروبەر
Outline color|ڕەنگی هێڵی دەوروبەر
Shadow distance|دووریی سێبەر
Shadow color|ڕەنگی سێبەر
Shadow blur|ناڕوونیی سێبەر
Subtitle languages|زمانەکانی ژێرنووس
Subtitle effect|کاریگەریی ژێرنووس
Regular|ئاسایی
Bold|ئەستوور
Sorani only|تەنها سۆرانی
English only|تەنها ئینگلیزی
Both (stacked)|هەردووکیان (دێڕ بە دێڕ)
None|هیچ
Fade in / out|دەرکەوتن و ونبوونی هێواش
Pop / zoom in|گەورەبوونەوە
Typewriter / word reveal|پیشاندانی وشە بە وشە
Slide up|جوڵان بۆ سەرەوە
Karaoke highlight|دیاریکردنی وشەکان هاوکات لەگەڵ دەنگ
Refine with AI|باشترکردن بە زیرەکیی دەستکرد
Refine All Subtitles|باشترکردنی هەموو ژێرنووسەکان
Undo refinement|گەڕاندنەوەی باشترکردن
Refining subtitles…|ژێرنووسەکان باشتر دەکرێن…
Refinement complete|باشترکردن تەواو بوو
Refinement stopped|باشترکردن ڕاگیرا
Refine all subtitles with external AI?|هەموو ژێرنووسەکان بە زیرەکیی دەستکردی دەرەکی باشتر بکرێن؟
This sends the English and Sorani text of all eligible segments to the configured external provider, one at a time. You can undo the changes afterward.|ئەمە دەقی ئینگلیزی و سۆرانیی هەموو بەشە گونجاوەکان یەک بە یەک بۆ خزمەتگوزاریی دەرەکیی ڕێکخراو دەنێرێت. دواتریش دەتوانیت گۆڕانکارییەکان بگەڕێنیتەوە.
Refine all progress|پێشکەوتنی باشترکردنی هەموو
Wait for Refine All Subtitles to finish.|چاوەڕێ بکە تا باشترکردنی هەموو ژێرنووسەکان تەواو دەبێت.
External subtitle refinement is disabled.|باشترکردنی دەرەکیی ژێرنووس ناچالاکە.
No English subtitle segments to refine.|هیچ بەشێکی ژێرنووسی ئینگلیزی نییە بۆ باشترکردن.
Translation glossary|فەرهەنگی وەرگێڕان
One entry per line: English = Kurdish Sorani|لە هەر دێڕێک: ئینگلیزی = کوردیی سۆرانی
Your entries override matching admin terms on new uploads.|زاراوەکانت جێی زاراوە هاوتاکانی بەڕێوەبەر دەگرنەوە لە بارکردنە نوێیەکاندا.
Save glossary|پاشەکەوتکردنی فەرهەنگ
FFmpeg Normalization|ئامادەکردنی دەنگ بە FFmpeg
faster-whisper (EN STT)|گۆڕینی دەنگی ئینگلیزی بۆ دەق بە faster-whisper
© 2026 KurdSub. All rights reserved.|© 2026 KurdSub. هەموو مافەکان پارێزراون.
Upload English Audio or Video|بارکردنی دەنگ یان ڤیدیۆی ئینگلیزی
Drop an audio or video file to create timed Kurdish Sorani subtitles, then review and export your project.|فایلێکی دەنگ یان ڤیدیۆ دابنێ بۆ دروستکردنی ژێرنووسی کوردیی سۆرانیی کات‌بەندکراو، پاشان پڕۆژەکەت بپشکنە و هەناردەی بکە.
View Plans|بینینی پلانەکان
Drop your audio or video file here, or click to browse|فایلی دەنگ یان ڤیدیۆکەت لێرە دابنێ، یان کرتە بکە بۆ هەڵبژاردن
Choose Audio or Video File|فایلی دەنگ یان ڤیدیۆ هەڵبژێرە
Upload audio or video file drop zone|شوێنی دانانی فایلی دەنگ یان ڤیدیۆ
Uploads are processed by your local CPU worker. Max file size: 500 MB.|فایلەکان لەسەر CPUـی سێرڤەری خۆت پرۆسە دەکرێن. زۆرترین قەبارە: 500 MB.
Uploads are paused for maintenance.|بارکردنی فایل بۆ چاکسازی ڕاگیراوە.
Plan changes are temporarily paused.|گۆڕینی پلان بۆ ماوەیەک ڕاگیراوە.
Plan changes are temporarily paused|گۆڕینی پلان بۆ ماوەیەک ڕاگیراوە
Pro Studio / 14-Day Trial • Plan changes are temporarily paused.|تاقیکردنەوەی ١٤ ڕۆژەی Pro Studio: گۆڕینی پلان بۆ ماوەیەک ڕاگیراوە.
Preparing local pipeline...|ئامادەکردنی پرۆسەکردنی ناوخۆیی…
Uploading…|لە بارکردندایە…
Processing...|ئامادە دەکرێت...
Complete|تەواو بوو
Waiting in the CPU queue|لە ڕیزی چاوەڕوانیی CPUـدایە
Normalizing audio with FFmpeg (16 kHz mono PCM WAV)|ئامادەکردنی دەنگ بە FFmpeg (16 kHz mono PCM WAV)
Transcribing English speech with faster-whisper (CPU INT8)|گۆڕینی دەنگی ئینگلیزی بۆ دەق بە faster-whisper (CPU INT8)
Translating into Kurdish Sorani (ckb_Arab) with NLLB-200|وەرگێڕان بۆ کوردیی سۆرانی (ckb_Arab) بە NLLB-200
Building synchronized Sorani segments and RTL-safe exports|ئامادەکردنی بەشە هاوکاتەکانی سۆرانی و هەناردەی ڕاست‌بۆچەپ
Completed|تەواو بوو
Processing failed|پرۆسەکردن سەرکەوتوو نەبوو
Cancelled|هەڵوەشایەوە
No recording open|هیچ تۆمارێک کراوە نییە
Upload an English audio or video file, or open a saved project, to edit subtitles.|دەنگ یان ڤیدیۆی ئینگلیزی بار بکە، یان پڕۆژەیەکی پاشەکەوتکراو بکەرەوە تا ژێرنووسەکان دەستکاری بکەیت.
Upload Audio or Video|بارکردنی دەنگ یان ڤیدیۆ
Project title|ناونیشانی پڕۆژە
Save Project|پاشەکەوتکردنی پڕۆژە
Export|هەناردەکردن
— SubRip (UTF-8 RTL)|— SubRip (ڕاست‌بۆچەپ بە UTF-8)
— WebVTT Player|— WebVTT بۆ لێدەری وێب
— Bilingual Script|— دەقی دووزمانە
— Timed Segments|— بەشە کات‌بەندکراوەکان
— Video with Kurdish Subtitles (Hardcoded / Burned-in)|— ڤیدیۆ بە ژێرنووسی کوردیی جێگیر
Back 5 seconds|٥ چرکە بۆ دواوە
Forward 5 seconds|٥ چرکە بۆ پێشەوە
Play or pause|لێدان یان وەستاندن
Speed|خێرایی
English|ئینگلیزی
Show the English line under Sorani in the video preview|دێڕی ئینگلیزی لە ژێر سۆرانی لە پێشبینینی ڤیدیۆ پیشان بدە
Audio timeline scrubber|هێڵی کات بۆ گەڕان بەناو تۆماردا
Filter English or Sorani...|گەڕان لە ئینگلیزی یان سۆرانی…
+ Add Segment|+ زیادکردنی بەش
Upload New Audio or Video|بارکردنی دەنگ یان ڤیدیۆی نوێ
No matching segments found.|هیچ بەشێکی گونجاو نەدۆزرایەوە.
Segment start time|کاتی دەستپێکی بەش
Segment end time|کاتی کۆتایی بەش
Replay|دووبارە لێدانەوە
Split|دابەشکردن
Merge|یەکخستن
Delete|سڕینەوە
English Transcript (LTR)|دەقی ئینگلیزی (چەپ‌بۆڕاست)
Kurdish Sorani (|وەرگێڕان (
Saved Projects|پڕۆژە پاشەکەوتکراوەکان
Projects are saved to your KurdSub account.|پڕۆژەکان لە هەژمارەکەت لە KurdSub پاشەکەوت دەکرێن.
+ New Translation|+ وەرگێڕانی نوێ
Search saved projects...|گەڕان لە پڕۆژە پاشەکەوتکراوەکان…
No saved projects yet. Upload an audio or video file to create one.|هێشتا پڕۆژەیەک پاشەکەوت نەکراوە. فایلێکی دەنگ یان ڤیدیۆ بار بکە بۆ دروستکردنی پڕۆژە.
Open|کردنەوە
Duplicate|لەبەرگرتنەوە
Video|ڤیدیۆ
Audio|دەنگ
Manage your profile, Free Trial, and subtitle display preferences. AI models, API endpoints, and system controls are managed by administrators.|پرۆفایل، تاقیکردنەوەی خۆڕایی و شێوازی پیشاندانی ژێرنووس ڕێک بخە. مۆدێلەکان، خاڵەکانی API و ڕێکخستنەکانی سیستەم بەڕێوەبەر بەڕێوەیان دەبات.
Profile & Account|پرۆفایل و هەژمار
Avatar initial|پیتی یەکەمی ناو
Generated from your full name and shown in the navigation bar.|لە ناوی تەواوت وەردەگیرێت و لە شریتی ڕێنیشاندەردا پیشان دەدرێت.
Username|ناوی بەکارهێنەر
username|ناوی بەکارهێنەر
Usernames are permanent and can be used to log in.|ناوی بەکارهێنەر ناگۆڕدرێت و دەتوانیت پێی بچیتە ژوورەوە.
Full Name|ناوی تەواو
Email Address|ناونیشانی ئیمەیڵ
Your account is synced with the KurdSub server. Subtitle preferences stay on this device.|هەژمارەکەت لەگەڵ سێرڤەری KurdSub هاوکات دەکرێت. ڕێکخستنەکانی ژێرنووس لەسەر ئەم ئامێرە دەمێننەوە.
Change Password|گۆڕینی تێپەڕەوشە
Change password|گۆڕینی تێپەڕەوشە
Save profile|پاشەکەوتکردنی پرۆفایل
Clear Device Data|پاککردنەوەی داتای ئامێر
Sign out and clear local preferences on this device. Your saved projects remain in your account.|بچۆ دەرەوە و ڕێکخستنەکانی ئەم ئامێرە پاک بکەرەوە. پڕۆژە پاشەکەوتکراوەکانت لە هەژمارەکەت دەمێننەوە.
Plan & Free Trial Status|دۆخی پلان و تاقیکردنەوەی خۆڕایی
Start your 14-day Free Trial to unlock Pro Studio presets with zero credit card.|تاقیکردنەوەی خۆڕایی ١٤ ڕۆژە دەست پێ بکە بۆ بەکارهێنانی Pro Studio، بەبێ کارتی بانکی.
Upgrade / Compare Plans|بەرزکردنەوە / بەراوردی پلانەکان
Trial usage|بەکارهێنانی تاقیکردنەوە
14-day Free Trial available|تاقیکردنەوەی خۆڕایی ١٤ ڕۆژە بەردەستە
Pro Studio trial presets are unlocked for this session, including bilingual SRT exports and Pro Studio presets.|تایبەتمەندییەکانی تاقیکردنەوەی Pro Studio بۆ ئەم دانیشتنە بەردەستن، لەوانە هەناردەی SRTـی دووزمانە.
Subtitle & RTL Display Preferences|ڕێکخستنەکانی ژێرنووس و پیشاندانی ڕاست‌بۆچەپ
Sorani Editor Font Size|قەبارەی فۆنتی دەستکاریکەری سۆرانی
Default Export Format|فۆرماتی بنەڕەتیی هەناردە
SRT Subtitles (.srt — UTF-8 RTL)|ژێرنووسی SRT (.srt، ڕاست‌بۆچەپ بە UTF-8)
WebVTT (.vtt — Web Players)|WebVTT (.vtt، بۆ لێدەری وێب)
Plain Text Script (.txt)|دەقی سادە (.txt)
Structured JSON (.json)|داتای ڕێکخراوی JSON (.json)
Bilingual Video Preview (Sorani + English)|پێشبینینی دووزمانەی ڤیدیۆ (سۆرانی + ئینگلیزی)
Show the English transcript underneath the live Kurdish Sorani subtitle while previewing a video.|لە کاتی پێشبینینی ڤیدیۆدا دەقی ئینگلیزی لە ژێر ژێرنووسی سۆرانی پیشان بدە.
Bilingual SRT Export (Sorani + English)|هەناردەی SRTـی دووزمانە (سۆرانی + ئینگلیزی)
Include the English text underneath each Sorani subtitle in exported SRT files.|لە فایلە هەناردەکراوەکانی SRTـدا دەقی ئینگلیزی لە ژێر هەر ژێرنووسێکی سۆرانی دابنێ.
Auto-Pause Audio While Editing|وەستاندنی خۆکاری دەنگ لە کاتی دەستکاریدا
Pause playback automatically when you click inside an English or Sorani textarea.|کاتێک کرتە لە خانەی دەقی ئینگلیزی یان سۆرانی دەکەیت، لێدان خۆکارانە ڕابگرە.
Save Preferences|پاشەکەوتکردنی ڕێکخستنەکان
Privacy & Local Data|تایبەتمەندی و داتای ناوخۆیی
KurdSub is self-hosted. Projects are saved to your account on this server. Subtitle preferences stay in this browser.|KurdSub لەسەر سێرڤەری خۆتە. پڕۆژەکان لە هەژمارەکەت لەم سێرڤەرە پاشەکەوت دەکرێن و ڕێکخستنەکانی ژێرنووس لەم وێبگەڕە دەمێننەوە.
Clear saved projects|سڕینەوەی پڕۆژە پاشەکەوتکراوەکان
Close modal|داخستنی پەنجەرە
Log in to KurdSub|چوونەژوورەوە بۆ KurdSub
Use your username or email and password to access your studio.|بە ناوی بەکارهێنەر یان ئیمەیڵ و تێپەڕەوشە بچۆ ژوورەوە بۆ ستۆدیۆکەت.
Create account|دروستکردنی هەژمار
Create your account|هەژمارەکەت دروست بکە
Create your account with a unique username. No credit card required.|هەژمارەکەت بە ناوی بەکارهێنەرێکی تایبەت دروست بکە. کارتی بانکی پێویست نییە.
Username or Email|ناوی بەکارهێنەر یان ئیمەیڵ
karwan_ali or you@example.com|karwan_ali یان you@example.com
e.g. karwan_ali|بۆ نموونە: karwan_ali
e.g. Karwan Ali|بۆ نموونە: کاروان عەلی
3–24 chars, letters, numbers, or _|٣ تا ٢٤ کاراکتەر: پیت، ژمارە یان _
Password|تێپەڕەوشە
Show|پیشاندان
Hide|شاردنەوە
At least 8 characters|لانیکەم ٨ کاراکتەر
At least 8 characters.|لانیکەم ٨ کاراکتەر.
Logging in…|لە چوونەژوورەوەدایە…
Creating account…|هەژمار دروست دەکرێت…
Username must be 3–24 characters using only letters, numbers, and underscores.|ناوی بەکارهێنەر دەبێت ٣ تا ٢٤ کاراکتەر بێت و تەنها پیت، ژمارە و _ لەخۆ بگرێت.
Enter your full name.|ناوی تەواوت بنووسە.
Enter a valid email address.|ناونیشانێکی دروستی ئیمەیڵ بنووسە.
Current password|تێپەڕەوشەی ئێستا
New password|تێپەڕەوشەی نوێ
Confirm new password|پشتڕاستکردنەوەی تێپەڕەوشەی نوێ
Repeat new password|تێپەڕەوشەی نوێ دووبارە بنووسە
Update password|نوێکردنەوەی تێپەڕەوشە
Updating…|لە نوێکردنەوەدایە…
KurdSub | English Audio to Kurdish Sorani Translator|KurdSub، وەرگێڕانی دەنگی ئینگلیزی بۆ کوردیی سۆرانی
Account & Settings | KurdSub|هەژمار و ڕێکخستنەکان · KurdSub
`.trim().split('\n').map(line => {
    const separator = line.lastIndexOf('|');
    return [line.slice(0, separator), line.slice(separator + 1)];
  }));

  const uiRoots = '.ut-header-wrap, #main-content, #drop-processing-overlay, #auth-modal, #password-modal, .ut-skip-link, head title';
  const excludedCopy = [
    'svg', 'script', 'style', 'textarea', 'pre', 'code', '[data-ui-language]',
    '.ut-caption-source p', '#ws-audio-badge',
    '#live-sub-en', '#live-sub-ckb', '#video-sub-en', '#video-sub-ckb', '#video-caption',
    '#menu-user-name', '#menu-user-email', '#nav-user-short',
    '#projects-grid h3', '#projects-grid p:not(:only-child)',
  ].join(', ');
  const ltrContent = [
    '.ut-mono:not(#settings-trial-usage)', 'pre', 'code', '.ut-log-box', '.ut-price-amt',
    '#live-sub-en', '#video-sub-en', '.ut-caption-source p', '.ut-ts-input', '.ut-ts-group', '#scrubber-bars',
    '.ut-seg-grid textarea:not(.sorani-rtl)', '#ws-audio-badge',
    'input[type="url"]', 'input[type="email"]', 'input[autocomplete="username"]',
    'a[href^="http"]', 'input[autocomplete$="-password"]', '#menu-user-email',
  ].join(', ');

  const patterns = [
      [/^(\d+) segments?$/, (_, count) => `${count} بەش`],
      [/^(\d+) saved projects?$/, (_, count) => `${count} پڕۆژەی پاشەکەوتکراو`],
      [/^(\d+) \/ (\d+) recordings used$/, (_, used, limit) => `${used} لە ${limit} تۆمار بەکار هاتووە`],
      [/^Current plan: (.+)$/, (_, plan) => `پلانی ئێستا: ${phrases.get(plan) || plan}`],
      [/^(\d+) days remaining in Free Trial$/, (_, days) => `${days} ڕۆژ لە تاقیکردنەوەی خۆڕایی ماوە`],
      [/^Your local CPU worker processes this audio or video file\. Limit: (\d+) MB\.$/, (_, size) => `ئەم فایلە لەسەر CPUـی سێرڤەری خۆت پرۆسە دەکرێت. زۆرترین قەبارە: ${size} MB.`],
      [/^14-Day Free Trial active — (\d+) days left \((\d+) trial uploads remaining\)\.$/, (_, days, uploads) => `تاقیکردنەوەی خۆڕایی چالاکە؛ ${days} ڕۆژ و ${uploads} بارکردن ماوە.`],
      [/^Free Trial Active • (\d+) days left • (\d+)\/(\d+) recordings used$/, (_, days, used, limit) => `تاقیکردنەوەی خۆڕایی چالاکە؛ ${days} ڕۆژ ماوە. ${used} لە ${limit} تۆمار بەکار هاتووە.`],
      [/^Refined (\d+) of (\d+) subtitles?\. Review the results before saving\.$/, (_, done, total) => `${done} لە ${total} ژێرنووس باشتر کرا. پێش پاشەکەوتکردن ئەنجامەکان بپشکنە.`],
      [/^Refined (\d+) subtitles? before stopping\. Use Undo refinement to revert them\.$/, (_, done) => `${done} ژێرنووس پێش وەستاندن باشتر کرا. بۆ گەڕاندنەوەیان «گەڕاندنەوەی باشترکردن» بەکاربهێنە.`],
      [/^Undid refinement for (\d+) subtitles?\.$/, (_, count) => `باشترکردن بۆ ${count} ژێرنووس گەڕێندرایەوە.`],
      [/^Undid refinement for (\d+) subtitles?; (\d+) edited or removed segments? left unchanged\.$/, (_, done, kept) => `باشترکردن بۆ ${done} ژێرنووس گەڕێندرایەوە؛ ${kept} بەشی دەستکاریکراو یان سڕاوە بەبێ گۆڕان بەجێهێڵدرا.`],
      [/^Subtitle refined\. Review the result before saving\.$/, () => `ژێرنووس باشتر کرا. پێش پاشەکەوتکردن ئەنجامەکە بپشکنە.`],
      [/^Nothing to undo: the refined subtitles were edited or removed\.$/, () => `هیچ شتێک نییە بۆ گەڕاندنەوە: ژێرنووسە باشترکراوەکان دەستکاریکراون یان سڕاون.`],
      [/^(.+) • Start your 14-day Free Trial anytime for Pro presets\.$/, (_, plan) => `${phrases.get(plan) || plan}؛ هەر کاتێک دەتوانیت تاقیکردنەوەی خۆڕایی ١٤ ڕۆژەی Pro دەست پێ بکەیت.`],
  ];

  function localize(key) {
    if (phrases.has(key)) return phrases.get(key);
    for (const [pattern, translate] of patterns) {
      if (pattern.test(key)) return key.replace(pattern, translate);
    }
    return key;
  }

  const originals = new WeakMap();
  const labels = ['aria-label', 'placeholder', 'title'];
  const root = document.documentElement;
  const originalLanguage = root.getAttribute('lang');
  let language = 'en';

  function translateValue(node, field, read, write) {
    const current = read();
    const fields = originals.get(node);
    const previous = fields?.get(field);
    if (language === 'en') {
      if (previous && previous.translation === current) write(previous.source);
      fields?.delete(field);
      return;
    }
    if (!current || previous?.translation === current) return;
    const key = current.trim().replace(/\s+/g, ' ');
    const translated = localize(key);
    fields?.delete(field);
    if (translated === key) return;
    const translation = current.replace(current.trim(), () => translated);
    const record = fields || new Map();
    record.set(field, { source: current, translation });
    originals.set(node, record);
    write(translation);
  }

  const directions = new WeakMap();
  function updateNode(node) {
    const element = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    if (!element?.closest(uiRoots)) return;
    if (node === element && element.matches(ltrContent)) {
      if (language === 'ckb' && !directions.has(element)) {
        directions.set(element, element.getAttribute('dir'));
        element.setAttribute('dir', 'ltr');
      } else if (language === 'en' && directions.has(element)) {
        const original = directions.get(element);
        if (original === null) element.removeAttribute('dir');
        else element.setAttribute('dir', original);
        directions.delete(element);
      }
    }
    if (element.closest(excludedCopy)) return;
    if (node !== element) {
      translateValue(node, 'text', () => node.data, value => { node.data = value; });
      return;
    }
    for (const label of labels) {
      if (element.hasAttribute(label)) {
        translateValue(element, label, () => element.getAttribute(label), value => element.setAttribute(label, value));
      }
    }
  }

  function scan(node) {
    if (!node?.isConnected || (node.nodeType !== Node.ELEMENT_NODE && node.nodeType !== Node.TEXT_NODE)) return;
    updateNode(node);
    if (node.nodeType === Node.TEXT_NODE) return;
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) updateNode(walker.currentNode);
  }

  const observer = new MutationObserver(records => {
    observer.disconnect();
    for (const record of records) {
      if (record.type === 'childList') {
        for (const node of record.addedNodes) scan(node);
      } else if (record.target.isConnected) {
        updateNode(record.target);
      }
    }
    observe();
  });

  function observe() {
    observer.observe(root, { subtree: true, childList: true, characterData: true, attributeFilter: labels });
  }

  const switches = [];
  function setLanguage(next, persist = true) {
    observer.disconnect();
    language = next;
    const isSorani = next === 'ckb';
    document.body.classList.toggle('lang-ckb', isSorani);
    if (isSorani) root.setAttribute('lang', 'ckb');
    else if (originalLanguage === null) root.removeAttribute('lang');
    else root.setAttribute('lang', originalLanguage);
    scan(document.body);
    scan(document.querySelector('head title'));
    for (const button of switches) {
      button.setAttribute('aria-pressed', String(button.lang === next));
    }
    if (isSorani) observe();
    if (persist) {
      try { localStorage.setItem(storageKey, next); } catch { /* The current page still switches. */ }
    }
  }

  function addSwitcher(container, mobile = false) {
    if (!container) return;
    const group = document.createElement('div');
    group.dataset.uiLanguage = '';
    group.className = 'ut-language-switch';
    group.dir = 'ltr';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'UI language');
    for (const [code, label, accessibleName] of [
      ['en', 'EN', 'English'],
      ['ckb', 'کوردی', 'کوردیی سۆرانی'],
    ]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.lang = code;
      button.textContent = label;
      button.setAttribute('aria-label', accessibleName);
      button.addEventListener('click', () => {
        if (language !== code) setLanguage(code);
      });
      group.append(button);
      switches.push(button);
    }
    if (mobile) {
      group.classList.add('ut-language-switch-mobile');
      container.after(group);
    } else {
      const compact = window.matchMedia('(max-width: 359px)');
      const resize = () => group.classList.toggle('ut-hidden', compact.matches);
      compact.addEventListener('change', resize);
      resize();
      container.prepend(group);
    }
  }

  window.addEventListener('DOMContentLoaded', () => {
    addSwitcher(document.querySelector('.ut-nav-actions'));
    addSwitcher(document.querySelector('.ut-mobile-auth'), true);
    let saved;
    try { saved = localStorage.getItem(storageKey); } catch { /* English is the default. */ }
    setLanguage(saved === 'ckb' ? 'ckb' : 'en', false);
  }, { once: true });
})();
