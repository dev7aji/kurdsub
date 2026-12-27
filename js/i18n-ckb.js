/* Optional UI-only localization. English in the Studio remains the source of truth. */
(() => {
  'use strict';

  const storageKey = 'kurdsub_ui_lang';
  const phrases = new Map(`
Turn English audio and video into timed Kurdish Sorani subtitles. Review, edit and export in one place.|دەنگ و ڤیدیۆی ئینگلیزی بگۆڕە بۆ ژێرنووسی کاتبەندکراوی کوردیی سۆرانی. لە هەمان شوێن بیپشکنە، دەستکاری بکە و هەناردەی بکە.
Skip to main content|بڕۆ بۆ ناوەڕۆکی سەرەکی
Sign in to manage your account settings.|بۆ گۆڕینی ڕێکخستنەکانی هەژمارەکەت بچۆ ژوورەوە.
Maintenance mode|چاکسازی
Uploads are paused during maintenance. Please check back shortly.|بارکردن بۆ چاکسازی ڕاگیراوە. کەمێکی تر هەوڵ بدەرەوە.
Confirm Action|پشتڕاستکردنەوە
Are you sure?|دڵنیایت؟
Cancel|پاشگەزبوونەوە
Confirm|پشتڕاستکردنەوە
Delete project|سڕینەوەی پڕۆژە
Permanently remove this saved project?|ئەم پڕۆژەیە بۆ هەمیشە بسڕیتەوە؟
Remove all projects saved in your account?|هەموو پڕۆژە پاشەکەوتکراوەکانی هەژمارەکەت بسڕیتەوە؟
Sign out and clear this browser’s KurdSub preferences? Your projects remain saved to your account.|لە هەژمارەکەت بچیتە دەرەوە و ڕێکخستنەکانی KurdSub لەم وێبگەڕە بسڕیتەوە؟ پڕۆژەکانت لە هەژمارەکەتدا دەمێننەوە.
Delete Segment|سڕینەوەی بەش
Remove this subtitle segment from the timeline?|ئەم بەشەی ژێرنووسەکە بسڕیتەوە؟
Project saved.|پڕۆژەکە پاشەکەوت کرا.
Profile updated.|پرۆفایلەکەت نوێ کرایەوە.
Password updated.|تێپەڕەوشەکەت گۆڕدرا.
Signed out.|لە هەژمارەکەت چوویتە دەرەوە.
Subtitle & RTL preferences saved.|ڕێکخستنەکانی ژێرنووس و ئاراستەی دەق پاشەکەوت کران.
Line added.|دێڕێک زیاد کرا.
Line split.|دێڕەکە دابەش کرا.
Lines joined.|دێڕەکان لە یەک دران.
Line deleted.|دێڕەکە سڕایەوە.
Keep at least one segment in the workspace.|دەبێت لانیکەم یەک بەش بمێنێتەوە.
Invalid timestamp. Use HH:MM:SS.mmm|کاتەکە دروست نییە. بەم شێوەیە بینووسە: HH:MM:SS.mmm
Refine with external AI?|بۆ باشترکردن دەقەکە بۆ خزمەتگوزاریی دەرەکی بنێریت؟
This sends the English and Sorani text of this segment to the configured external provider.|دەقی ئینگلیزی و سۆرانیی ئەم بەشە بۆ دابینکەری دەرەکیی دیاریکراو دەنێردرێت.
Privacy Policy|سیاسەتی تایبەتمەندی
Terms of Service|مەرجەکانی بەکارهێنان
Last updated: December 2026|دوا نوێکردنەوە: کانوونی یەکەمی ٢٠٢٦
Recordings and subtitles|تۆمار و ژێرنووس
Storage and controls|هەڵگرتن و سڕینەوە
Projects and account information are stored on this server. You can delete a project in Saved Projects. Deleting a job in the Admin Panel also removes its original recording. Subtitle preferences stay in your browser.|پڕۆژەکان و زانیاریی هەژمارەکەت لەسەر ئەم ڕاژەکارە هەڵدەگیرێن. دەتوانیت لە «پڕۆژە پاشەکەوتکراوەکان» پڕۆژەیەک بسڕیتەوە. بە سڕینەوەی کارێک لە پانێڵی بەڕێوەبەر، تۆمارە ڕەسەنەکەشی دەسڕدرێتەوە. ڕێکخستنەکانی ژێرنووس لە وێبگەڕەکەتدا دەمێننەوە.
Contact|پەیوەندی
For privacy questions, contact the site operator.|بۆ پرسیار دەربارەی تایبەتمەندی پەیوەندی بە بەڕێوەبەری ماڵپەڕەکەوە بکە.
Acceptance of terms|ڕەزامەندی بە مەرجەکان
By using KurdSub you agree to these Terms of Service. If you do not agree, please do not use the application.|بە بەکارهێنانی KurdSub ڕەزامەندی بەو مەرجانە دەردەبڕیت. ئەگەر ڕازی نیت، بەرنامەکە بەکارمەهێنە.
The service|خزمەتگوزارییەکە
User responsibilities|بەرپرسیارێتیی بەکارهێنەر
Only upload audio or video recordings that you own or have permission to process.|تەنها ئەو تۆمارە دەنگی و ڤیدیۆییانە بار بکە کە هی خۆتن یان مۆڵەتی پرۆسەکردنیانت هەیە.
You are responsible for reviewing and correcting transcriptions and translations before publishing them.|پێش بڵاوکردنەوە، پشکنین و ڕاستکردنەوەی دەق و وەرگێڕان لە ئەستۆی تۆیە.
You must not use the service to create unlawful, harmful, or infringing content.|خزمەتگوزارییەکە بۆ دروستکردنی ناوەڕۆکی نایاسایی، زیانبەخش یان پێشێلکەری مافی کەسانی تر بەکارمەهێنە.
Trials, plans, and availability|تاقیکردنەوە، پلان و بەردەستبوون
Account plans and availability are managed on this server. We aim to keep the service available and accurate but provide it "as is" without warranties of uninterrupted availability or error-free translation quality.|پلانەکانی هەژمار و بەردەستبوونیان لەسەر ئەم ڕاژەکارە بەڕێوە دەبرێن. هەوڵ دەدەین خزمەتگوزارییەکە ورد و بەردەست بێت، بەڵام بە شێوەی ئێستای پێشکەشی دەکەین و گەرەنتیی کارکردنی بەردەوام یان وەرگێڕانی بێ هەڵە نادەین.
Intellectual property|خاوەندارێتیی هزری
You keep all rights to the recordings and subtitle text you create. KurdSub retains ownership of the application interface, branding, and underlying code.|هەموو مافەکانی تۆمار و دەقی ژێرنووسەکانت بۆ خۆت دەمێننەوە. ڕووکار، ناسنامەی بازرگانی و کۆدی بەرنامەکە هی KurdSub ـن.
Limitation of liability|سنووری بەرپرسیارێتی
To the fullest extent permitted by applicable law, KurdSub and its operator are not liable for indirect or consequential damages, including lost recordings, lost subtitles, or publication delays arising from use of the service.|تا ئەو سنوورەی یاسا ڕێگە دەدات، KurdSub و بەڕێوەبەرەکەی بەرپرسی زیانی ناڕاستەوخۆ یان دەرئەنجامی بەکارهێنانی خزمەتگوزارییەکە نین، لەوانە لەدەستدانی تۆمار و ژێرنووس یان دواکەوتنی بڵاوکردنەوە.
Changes and contact|گۆڕانکاری و پەیوەندی
We may revise these terms. The date above shows the latest revision. Contact the site operator with questions.|لەوانەیە ئەم مەرجانە بگۆڕین. بەرواری سەرەوە کاتی دوا گۆڕانکاری پیشان دەدات. بۆ پرسیار پەیوەندی بە بەڕێوەبەری ماڵپەڕەکەوە بکە.
Plans|پلانەکان
New project|پڕۆژەی نوێ
Upload an English recording. Check the Sorani translation alongside the transcript, then download your subtitles.|تۆمارێکی ئینگلیزی بار بکە. وەرگێڕانی سۆرانی لە تەنیشت دەقی ئینگلیزییەکە بپشکنە، پاشان ژێرنووسەکە دابگرە.
View transcript|دەقەکە ببینە
Preview|پێشبینین
Local processing|پرۆسەکردنی ناوخۆیی
Audio stays on this server|دەنگەکە لەسەر ئەم ڕاژەکارە دەمێنێتەوە
Two languages|دوو زمان
English and Sorani side by side|ئینگلیزی و سۆرانی لە تەنیشت یەک
Audio and video|دەنگ و ڤیدیۆ
MP3, WAV, MP4 and more|MP3، WAV، MP4 و فۆرماتی تر
Subtitle files|فایلی ژێرنووس
SRT, VTT, TXT and JSON|SRT، VTT، TXT و JSON
Editing subtitles|دەستکاریکردنی ژێرنووس
Upload a voice note or a video. There’s no need to extract the audio first.|پەیامێکی دەنگی یان ڤیدیۆیەک بار بکە. پێویست ناکات پێشتر دەنگەکە جیا بکەیتەوە.
Find a line|دێڕێک بدۆزەرەوە
Search in either language and replay the part you want to check.|بە هەر یەکێک لە دوو زمانەکە بگەڕێ و ئەو بەشەی دەتەوێت بیپشکنیت دووبارە لێ بدە.
Right-to-left editing|دەستکاریکردن لە ڕاستەوە بۆ چەپ
Edit Sorani from right to left while the English stays left to right.|دەقی سۆرانی لە ڕاستەوە بۆ چەپ دەستکاری بکە. دەقی ئینگلیزی بە ئاراستەی خۆی دەمێنێتەوە.
Timing|کاتبەندی
Change when a line appears, split a long sentence or join two short ones.|کاتی دەرکەوتنی دێڕەکە بگۆڕە، ڕستەیەکی درێژ دابەش بکە یان دوو ڕستەی کورت پێکەوە بلکێنە.
Saved projects|پڕۆژە پاشەکەوتکراوەکان
Reopen a project to pick up where you left off.|پڕۆژەکە بکەرەوە و لەو شوێنەوە بەردەوام بە کە لێی وەستایت.
Export options|هەڵبژاردەکانی هەناردەکردن
Save a subtitle file or download an MP4 with the captions on the video.|فایلی ژێرنووس پاشەکەوت بکە یان ڤیدیۆکە بە ژێرنووسەوە بە فۆرماتی MP4 دابگرە.
How it works|چۆن کار دەکات
1. Choose a file|١. فایلێک هەڵبژێرە
Start with a recording in English.|بە تۆمارێکی ئینگلیزی دەست پێ بکە.
2. Transcribe|٢. گۆڕینی دەنگ بۆ دەق
KurdSub writes out the speech and marks when each line starts and ends.|KurdSub قسەکان دەنووسێتەوە و کاتی سەرەتا و کۆتایی هەر دێڕێک دیاری دەکات.
3. Translate|٣. وەرگێڕان
Each English line gets a Sorani translation with the same timing.|هەر دێڕێکی ئینگلیزی بە هەمان کاتبەندی وەردەگێڕدرێت بۆ سۆرانی.
4. Review and save|٤. پشکنین و پاشەکەوتکردن
Replay the recording, correct names and dates, then export.|تۆمارەکە دووبارە لێ بدە، ناو و بەروارەکان ڕاست بکەرەوە، پاشان هەناردەی بکە.
Where your files go|فایلەکانت لە کوێ هەڵدەگیرێن؟
Recordings|تۆمارەکان
Subtitle text|دەقی ژێرنووس
Compare monthly and yearly prices. The Pro trial lasts 14 days.|نرخی مانگانە و ساڵانە بەراورد بکە. ماوەی تاقیکردنەوەی Pro ١٤ ڕۆژە.
Upload a recording|تۆمارێک بار بکە
For editing your own recordings.|بۆ دەستکاریکردنی تۆمارەکانت.
Local transcription and translation|نووسینەوە و وەرگێڕان لەسەر هەمان ڕاژەکار
Bilingual editor|دەستکاریکەری دووزمانە
Pro Studio|Pro Studio
For publishing subtitles in both languages.|بۆ بڵاوکردنەوەی ژێرنووس بە هەردوو زمان.
5 recordings during the trial|٥ تۆمار لە ماوەی تاقیکردنەوەدا
Bilingual SRT files|فایلی SRT بە هەردوو زمان
Sorani font settings|ڕێکخستنی فۆنتی سۆرانی
Team|تیم
For teams that use a shared glossary.|بۆ ئەو تیمانەی هەمان فەرهەنگ بەکاردەهێنن.
Processing on your server|پرۆسەکردن لەسەر ڕاژەکارەکەت
Shared names and terminology|ناو و زاراوەی هاوبەش
Recordings processed in order|پرۆسەکردنی تۆمارەکان بە نۆرە
Separate projects for each account|پڕۆژەی جیاواز بۆ هەر هەژمارێک
What’s included in the trial?|تاقیکردنەوەی خۆڕایی چی لەخۆ دەگرێت؟
You can use Pro Studio for up to five recordings over 14 days. No card is required. Check your remaining days and uploads in Settings.|لە ماوەی ١٤ ڕۆژدا دەتوانیت بۆ پێنج تۆمار Pro Studio بەکاربهێنیت. پێویستت بە کارتی بانکی نییە. لە ڕێکخستنەکاندا ببینە چەند ڕۆژ و چەند تۆمارت ماوە.
Can I correct a translation?|دەتوانم وەرگێڕانەکە ڕاست بکەمەوە؟
Yes. Select a line in the editor and type your correction. To reuse a spelling in future uploads, add it to your glossary in Settings.|بەڵێ. دێڕەکە هەڵبژێرە و دەقەکە ڕاست بکەرەوە. بۆ ئەوەی هەمان شێوەی نووسین لە تۆمارەکانی داهاتووشدا بەکاربهێنیت، لە ڕێکخستنەکاندا زیادی بکە بۆ فەرهەنگەکەت.
Which file should I download?|کام جۆرە فایل دابگرم؟
Choose SRT for most video players, VTT for the web or TXT for a transcript. JSON includes the text and timing of each line.|بۆ زۆربەی لێدەرەکانی ڤیدیۆ SRT، بۆ وێب VTT و بۆ دەق TXT هەڵبژێرە. فایلی JSON دەق و کاتبەندیی هەر دێڕێک لەخۆ دەگرێت.
How do I keep subtitles visible on a video?|چۆن ژێرنووسەکە هەمیشە لەسەر ڤیدیۆکە دیار بێت؟
Open a video project, adjust the subtitle position and choose MP4 from Export. The subtitles become part of the video and can’t be turned off.|پڕۆژەی ڤیدیۆکە بکەرەوە، شوێنی ژێرنووسەکە ڕێک بخە و لە هەناردەکردندا MP4 هەڵبژێرە. ژێرنووسەکە دەبێتە بەشێک لە ڤیدیۆکە و ناتوانیت بیشاریتەوە.
Start with a recording|بە تۆمارێک دەست پێ بکە
Start free trial|تاقیکردنەوەی خۆڕایی دەست پێ بکە
English to Kurdish Sorani subtitles.|ژێرنووس لە ئینگلیزییەوە بۆ کوردیی سۆرانی.
File formats|فۆرماتی فایل
Audio: MP3, WAV, M4A, AAC, FLAC, OGG|دەنگ: MP3، WAV، M4A، AAC، FLAC، OGG
Video: MP4, MKV, MOV, WEBM|ڤیدیۆ: MP4، MKV، MOV، WEBM
Subtitles: SRT, VTT|ژێرنووس: SRT، VTT
Choose an English audio or video file to translate into Sorani.|فایلێکی دەنگی یان ڤیدیۆی ئینگلیزی هەڵبژێرە بۆ وەرگێڕان بۆ سۆرانی.
Local Open|Local Open
Drop a file here|فایلێک لێرە دابنێ
Up to 500 MB per file|قەبارەی هەر فایلێک تا ٥٠٠ مێگابایت
Choose file|فایل هەڵبژێرە
No project open|هیچ پڕۆژەیەک نەکراوەتەوە
Open a saved project or choose a recording to get started.|پڕۆژەیەکی پاشەکەوتکراو بکەرەوە یان تۆمارێک هەڵبژێرە.
Save project|پڕۆژەکە پاشەکەوت بکە
Drag the subtitles into place. Save the project to keep your changes.|ژێرنووسەکە ڕابکێشە بۆ ئەو شوێنەی دەتەوێت. پڕۆژەکە پاشەکەوت بکە بۆ پاراستنی گۆڕانکارییەکانت.
Refine all|هەموویان باشتر بکە
Add line|دێڕێک زیاد بکە
Manage your account, subtitle settings and glossary.|هەژمار، ڕێکخستنی ژێرنووس و فەرهەنگەکەت بەڕێوە ببە.
Profile|پرۆفایل
Account icon|هێمای هەژمار
Uses the first letter of your name.|پیتی یەکەمی ناوت پیشان دەدات.
You can’t change your username.|ناتوانیت ناوی بەکارهێنەرەکەت بگۆڕیت.
Signs you out and removes preferences from this device. Your projects stay in your account.|لە هەژمارەکەت دەچیتە دەرەوە و ڕێکخستنەکان لەم ئامێرە دەسڕدرێنەوە. پڕۆژەکانت لە هەژمارەکەتدا دەمێننەوە.
Plan and usage|پلان و بەکارهێنان
Try Pro Studio for 14 days without a payment card.|بێ کارتی بانکی بۆ ١٤ ڕۆژ Pro Studio تاقی بکەرەوە.
Compare plans|پلانەکان بەراورد بکە
Subtitles and playback|ژێرنووس و لێدان
Sorani text size|قەبارەی دەقی سۆرانی
Default file format|فۆرماتی سەرەتایی فایل
Show English in the preview|دەقی ئینگلیزی لە پێشبینیندا پیشان بدە
Place English below the Sorani subtitles.|دەقی ئینگلیزی لە خوار ژێرنووسی سۆرانی دابنێ.
Bilingual SRT|فایلی SRT بە دوو زمان
Include both languages in each subtitle.|هەردوو زمان لە هەر ژێرنووسێکدا پیشان بدە.
Pause while editing|لە کاتی دەستکاریکردندا لێدان ڕابگرە
Pause playback when you select a text field.|کاتێک خانەیەکی دەق هەڵدەبژێریت لێدان ڕادەوەستێت.
Save preferences|ڕێکخستنەکان پاشەکەوت بکە
Project storage|هەڵگرتنی پڕۆژەکان
Projects are saved on this server. Subtitle preferences apply to this browser only.|پڕۆژەکان لەسەر ئەم ڕاژەکارە پاشەکەوت دەکرێن. ڕێکخستنەکانی ژێرنووس تەنها بۆ ئەم وێبگەڕەن.
Sign in to open your saved projects.|بچۆ ژوورەوە بۆ کردنەوەی پڕۆژەکانت.
3–24 letters, numbers or underscores|٣ تا ٢٤ پیت، ژمارە یان هێڵی ژێرەوە
This server transcribes and translates your recording. It keeps the original for playback and removes the temporary audio file. If you choose external refinement, the selected English and Sorani text is sent to the configured provider.|ئەم ڕاژەکارە دەنگەکەت دەنووسێتەوە و وەریدەگێڕێت. تۆمارە ڕەسەنەکە بۆ لێدان دەهێڵێتەوە و فایلە کاتییەکە دەسڕێتەوە. ئەگەر باشترکردنی دەرەکی هەڵبژێریت، دەقی ئینگلیزی و سۆرانیی هەڵبژێردراو بۆ دابینکەری دیاریکراو دەنێردرێت.
KurdSub turns English recordings into timed Kurdish Sorani subtitles on this server.|KurdSub لەسەر ئەم ڕاژەکارە تۆماری ئینگلیزی دەگۆڕێت بۆ ژێرنووسی کاتبەندکراوی کوردیی سۆرانی.
The recording stays on this server so you can replay it when you reopen the project.|تۆمارەکە لەسەر ئەم ڕاژەکارە دەمێنێتەوە بۆ ئەوەی کاتێک پڕۆژەکە دەکەیتەوە دووبارە لێی بدەیت.
Translation runs on this server. If you request external refinement, the provider receives the selected text in both languages.|وەرگێڕان لەسەر ئەم ڕاژەکارە ئەنجام دەدرێت. ئەگەر داوای باشترکردنی دەرەکی بکەیت، دەقی هەڵبژێردراو بە هەردوو زمان بۆ دابینکەر دەنێردرێت.
— Video with subtitles|— ڤیدیۆ بە ژێرنووسەوە
— Web subtitles|— ژێرنووس بۆ وێب
— Bilingual transcript|— دەقی دووزمانە
— Text and timing|— دەق و کاتبەندی
— SubRip subtitles|— ژێرنووسی SubRip
Your saved projects will appear here.|پڕۆژە پاشەکەوتکراوەکانت لێرە دەردەکەون.
Choose a username for your account.|ناوێکی بەکارهێنەر بۆ هەژمارەکەت هەڵبژێرە.
Your trial includes bilingual SRT export.|هەناردەکردنی SRT بە هەردوو زمان لە ماوەی تاقیکردنەوەدا بەردەستە.
English transcript|دەقی ئینگلیزی
Refine line|دێڕەکە باشتر بکە
Wait for the current edit to finish.|چاوەڕێ بکە تا دەستکارییەکە تەواو دەبێت.
Choose Local Open|Local Open هەڵبژێرە
Choose Team|پلانی تیم هەڵبژێرە
Search both languages|بە هەردوو زمان بگەڕێ
Username or email|ناوی بەکارهێنەر یان ئیمەیڵ
Karwan Ali|کاروان عەلی
karwan_ali|karwan_ali
Account created.|هەژمارەکەت دروست کرا.
Kurdish Sorani|کوردیی سۆرانی
Open a project|پڕۆژەیەک بکەرەوە
Download|داگرتن
View sample|نموونەکە ببینە
or|یان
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
English audio.|دەنگی ئینگلیزی.
Sorani subtitles.|ژێرنووسی سۆرانی.
Timed English transcript|دەقی ئینگلیزی بە کات‌بەندی
English → Kurdish Sorani|ئینگلیزی ← کوردیی سۆرانی
No matching projects. Try a different search.|هیچ پڕۆژەیەک نەدۆزرایەوە. بە وشەیەکی تر بگەڕێ.
Clear search|سڕینەوەی گەڕان
Podcast|پۆدکاست
Documentary|بەڵگەنامەیی
Show subtitles|ژێرنووس پیشان بدە
Full screen|پڕاوپڕی شاشە
Keynote|وتاری سەرەکی
Interview|چاوپێکەوتن
Transcript|دەق
Play subtitle preview|پێشبینینی ژێرنووس لێبدە
Pause subtitle preview|پێشبینینی ژێرنووس ڕابگرە
Subtitle preview time|کاتی پێشبینینی ژێرنووس
Export to|هەناردە بۆ
Interactive sample subtitle preview|پێشبینینی نموونەی ژێرنووس
Sample recording|تۆماری نموونە
Enter your username or email.|ناوی بەکارهێنەر یان ئیمەیڵ بنووسە.
Enter your password.|تێپەڕەوشە بنووسە.
Password must be at least 8 characters.|تێپەڕەوشە دەبێت لانیکەم ٨ کاراکتەر بێت.
Invalid username/email or password.|ناوی بەکارهێنەر، ئیمەیڵ یان تێپەڕەوشە هەڵەیە.
Open Workspace|شوێنی کار بکەرەوە
See how it works|ببینە چۆن کار دەکات
Subtitle sample|نموونەی ژێرنووس
Recordings stay on this server|تۆمارەکان لەم سێرڤەرە دەمێننەوە
Billing cycle|ماوەی پارەدان
Monthly|مانگانە
Yearly|ساڵانە
Your 14-day Free Trial is active.|تاقیکردنەوە خۆڕاییە ١٤ ڕۆژەکەت چالاکە.
Unavailable|بەردەست نییە
Currently unavailable|لە ئێستادا بەردەست نییە
/ forever|/ هەمیشە
14-Day Free Trial|تاقیکردنەوەی خۆڕایی بۆ ١٤ ڕۆژ
/ month after trial|/ مانگانە دوای تاقیکردنەوە
Everything in Local Open|هەموو تایبەتمەندییەکانی پلانی ناوخۆیی خۆڕایی
/ month|/ مانگانە
Start 14-Day Free Trial|تاقیکردنەوەی خۆڕایی ١٤ ڕۆژە دەست پێ بکە
Start Free Trial|تاقیکردنەوەی خۆڕایی دەست پێ بکە
Trial Active|تاقیکردنەوە چالاکە
Use Free Local Mode|پلانی ناوخۆیی خۆڕایی بەکار بهێنە
Choose Team Plan|پلانی تیم هەڵبژێرە
Trial Active — Upload Audio|تاقیکردنەوە چالاکە؛ دەنگ بار بکە
Select Plan|پلان هەڵبژێرە
Frequently asked questions|پرسیارە باوەکان
and|و
Product|بەرهەم
Pricing|نرخەکان
Security & Privacy|ئاسایش و تایبەتمەندی
Studio|ستۆدیۆ
Workspace Editor|دەستکاریکەری شوێنی کار
Privacy|تایبەتمەندی
Terms|مەرجەکان
Subtitle style and effects|شێواز و کاریگەریی ژێرنووس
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
© 2026 KurdSub. All rights reserved.|© 2026 KurdSub. هەموو مافەکان پارێزراون.
View Plans|بینینی پلانەکان
Upload audio or video file drop zone|شوێنی دانانی فایلی دەنگ یان ڤیدیۆ
Uploads are paused for maintenance.|بارکردنی فایل بۆ چاکسازی ڕاگیراوە.
Plan changes are temporarily paused.|گۆڕینی پلان بۆ ماوەیەک ڕاگیراوە.
Plan changes are temporarily paused|گۆڕینی پلان بۆ ماوەیەک ڕاگیراوە
Uploading…|لە بارکردندایە…
Processing audio...|ئامادە دەکرێت...
Complete|تەواو بوو
Completed|تەواو بوو
Processing failed|پرۆسەکردن سەرکەوتوو نەبوو
Cancelled|هەڵوەشایەوە
Upload Audio or Video|بارکردنی دەنگ یان ڤیدیۆ
Project title|ناونیشانی پڕۆژە
Save Project|پاشەکەوتکردنی پڕۆژە
Export|هەناردەکردن
Back 5 seconds|٥ چرکە بۆ دواوە
Forward 5 seconds|٥ چرکە بۆ پێشەوە
Play or pause|لێدان یان وەستاندن
Speed|خێرایی
English|ئینگلیزی
Show the English line under Sorani in the video preview|دێڕی ئینگلیزی لە ژێر سۆرانی لە پێشبینینی ڤیدیۆ پیشان بدە
Audio timeline scrubber|هێڵی کات بۆ گەڕان بەناو تۆماردا
Filter English or Sorani...|گەڕان لە ئینگلیزی یان سۆرانی…
+ Add Segment|+ زیادکردنی بەش
No matching segments found.|هیچ بەشێکی گونجاو نەدۆزرایەوە.
Segment start time|کاتی دەستپێکی بەش
Segment end time|کاتی کۆتایی بەش
Replay|دووبارە لێدانەوە
Split|دابەشکردن
Merge|یەکخستن
Delete|سڕینەوە
Saved Projects|پڕۆژە پاشەکەوتکراوەکان
Search saved projects...|گەڕان لە پڕۆژە پاشەکەوتکراوەکان…
Open|کردنەوە
Duplicate|لەبەرگرتنەوە
Video|ڤیدیۆ
Audio|دەنگ
Username|ناوی بەکارهێنەر
username|ناوی بەکارهێنەر
Full Name|ناوی تەواو
Email Address|ناونیشانی ئیمەیڵ
Change Password|گۆڕینی تێپەڕەوشە
Change password|گۆڕینی تێپەڕەوشە
Save profile|پاشەکەوتکردنی پرۆفایل
Clear Device Data|پاککردنەوەی داتای ئامێر
Trial usage|بەکارهێنانی تاقیکردنەوە
14-day Free Trial available|تاقیکردنەوەی خۆڕایی ١٤ ڕۆژە بەردەستە
SRT Subtitles (.srt — UTF-8 RTL)|ژێرنووسی SRT (.srt، ڕاست‌بۆچەپ بە UTF-8)
WebVTT (.vtt — Web Players)|WebVTT (.vtt، بۆ لێدەری وێب)
Plain Text Script (.txt)|دەقی سادە (.txt)
Structured JSON (.json)|داتای ڕێکخراوی JSON (.json)
Clear saved projects|سڕینەوەی پڕۆژە پاشەکەوتکراوەکان
Close modal|داخستنی پەنجەرە
Log in to KurdSub|چوونەژوورەوە بۆ KurdSub
Create account|دروستکردنی هەژمار
Create your account|هەژمارەکەت دروست بکە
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

  const uiRoots = '.ut-header-wrap, #main-content, #maintenance-banner, #drop-processing-overlay, #auth-modal, #password-modal, #confirm-modal, #legal-modal, .ut-toasts, .ut-skip-link, head title';
  const excludedCopy = [
    'svg', 'script', 'style', 'textarea', 'pre', 'code', '[data-ui-language]',
    '.ut-caption-source p', '#ws-audio-badge', '.ut-language-pair', '.film-caption', '.ut-preview-row-content', '.ut-preview-translation',
    '#live-sub-en', '#live-sub-ckb', '#video-sub-en', '#video-sub-ckb', '#video-caption',
    '#menu-user-name', '#menu-user-email', '#nav-user-short',
    '#projects-grid h3', '#projects-grid .ut-card:not(.ut-projects-empty) p',
  ].join(', ');
  const ltrContent = [
    '.ut-mono:not(#settings-trial-usage)', 'pre', 'code', '.ut-log-box', '.ut-price-amt',
    '#live-sub-en', '#video-sub-en', '.ut-caption-source p', '.ut-ts-input', '.ut-ts-group', '#scrubber-bars',
    '.ut-seg-grid textarea:not(.sorani-rtl)', '#ws-audio-badge',
    'input[type="url"]', 'input[type="email"]', 'input[autocomplete="username"]',
    'a[href^="http"]', 'input[autocomplete$="-password"]', '#menu-user-email',
  ].join(', ');

  const patterns = [
      [/^Download sample (SRT|VTT|TXT|JSON)$/, (_, format) => `داگرتنی نموونەی ${format}`],
      [/^Signed in as (.+)\.$/, (_, name) => `بە ناوی ${name} چوویتە ژوورەوە.`],
      [/^(\d+) segments?$/, (_, count) => `${count} بەش`],
      [/^(\d+) saved projects?$/, (_, count) => `${count} پڕۆژەی پاشەکەوتکراو`],
      [/^(\d+) \/ (\d+) recordings used$/, (_, used, limit) => `${used} لە ${limit} تۆمار بەکار هاتووە`],
      [/^Current plan: (.+)$/, (_, plan) => `پلانی ئێستا: ${phrases.get(plan) || plan}`],
      [/^(\d+) days remaining in Free Trial$/, (_, days) => `${days} ڕۆژ لە تاقیکردنەوەی خۆڕایی ماوە`],
      [/^Processed on this server · Up to ([\d.]+) MB$/, (_, size) => `لەسەر ئەم سێرڤەرە پرۆسە دەکرێت · تا ${size} مێگابایت`],
      [/^Refined (\d+) of (\d+) subtitles?\. Review the results before saving\.$/, (_, done, total) => `${done} لە ${total} ژێرنووس باشتر کرا. پێش پاشەکەوتکردن ئەنجامەکان بپشکنە.`],
      [/^Refined (\d+) subtitles? before stopping\. Use Undo refinement to revert them\.$/, (_, done) => `${done} ژێرنووس پێش وەستاندن باشتر کرا. بۆ گەڕاندنەوەیان «گەڕاندنەوەی باشترکردن» بەکاربهێنە.`],
      [/^Undid refinement for (\d+) subtitles?\.$/, (_, count) => `باشترکردن بۆ ${count} ژێرنووس گەڕێندرایەوە.`],
      [/^Undid refinement for (\d+) subtitles?; (\d+) edited or removed segments? left unchanged\.$/, (_, done, kept) => `باشترکردن بۆ ${done} ژێرنووس گەڕێندرایەوە؛ ${kept} بەشی دەستکاریکراو یان سڕاوە بەبێ گۆڕان بەجێهێڵدرا.`],
      [/^Subtitle refined\. Review the result before saving\.$/, () => `ژێرنووس باشتر کرا. پێش پاشەکەوتکردن ئەنجامەکە بپشکنە.`],
      [/^Nothing to undo: the refined subtitles were edited or removed\.$/, () => `هیچ شتێک نییە بۆ گەڕاندنەوە: ژێرنووسە باشترکراوەکان دەستکاریکراون یان سڕاون.`],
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
    root.dir = isSorani ? 'rtl' : 'ltr';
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
