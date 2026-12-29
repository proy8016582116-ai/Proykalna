# 🔒 পাবলিক GitHub রিপো সিকিউরিটি সেটআপ গাইড (PR TET Studio v40)

আপনার রিপোজিটরি GitHub-এ **Public** থাকলেও এই গাইড অনুযায়ী সেটআপ করলে কোড, প্রশ্নভাণ্ডার ও ইউজার ডেটা সুরক্ষিত থাকবে:

## ১. অ্যাপে যা ইতিমধ্যেই সুরক্ষিত করা আছে
- **১৪টি JSON প্রশ্নব্যাংক ও নোটস প্যাক এনক্রিপ্টেড (`PR_TET_ENC_V1`):** কেউ GitHub থেকে সরাসরি `ptet_41_50.json` বা `master_book_maha_qb.json` খুললেও সাধারণ বাংলা প্রশ্ন-উত্তর দেখতে পাবে না—শুধুমাত্র এনক্রিপ্টেড পেলোড ও SHA-256 হ্যাশ দেখাবে।
- **Content Shield (`enterprise/content_shield.js`):** কপি, রাইট-ক্লিক, ড্র্যাগ, Ctrl+U/S/C, F12 সুরক্ষা (ইনপুট বক্সে টাইপিং অক্ষত রেখে), হালকা ডায়াগোনাল ওয়াটারমার্ক এবং Anti-Iframe ক্লিকজ্যাকিং প্রোটেকশন চালু আছে।
- **PBKDF2 PIN লক ও AES-256-GCM ব্যাকআপ (`enterprise/security.js`):** Settings-এর ভেতর থেকেই ৪–৮ সংখ্যার পিন লক এবং পাসওয়ার্ড-এনক্রিপ্টেড ব্যাকআপ চালু করা যাবে।
- **স্বয়ংক্রিয় GitHub Actions সিকিউরিটি চেক:** প্রতিবার commit/push করলে `.github/workflows/security-check.yml` অটোমেটিক API Key লিক, JS সিনট্যাক্স এবং এনক্রিপ্টেড ডেটা চেক করবে।

## ২. GitHub রিপোজিটরিতে করণীয় (২ মিনিটের সেটআপ)
1. **Secret Scanning ও Push Protection চালু করুন:** `Repo → Settings → Code security and analysis → Secret scanning + Push protection → Enable`।
2. **Branch Protection (`main`):** `Repo → Settings → Branches → Add branch protection rule` → `main` সিলেক্ট করে `Require status checks to pass` থেকে `security-audit` চালু করুন।
3. **ঐচ্ছিক Domain Lock:** আপনি যদি চান অ্যাপটি কেবল আপনার GitHub Pages ডোমেইনেই চলুক, তবে `enterprise/content_shield.js`-এর `ALLOWED_HOSTS = []` লাইনটিতে আপনার ডোমেইন বসান, যেমন: `const ALLOWED_HOSTS = ['your-username.github.io'];`।
4. **AI ফিচারে API Key ব্যবহার করলে:** কখনোই `index.html` বা `app.js`-এ সরাসরি API Key লিখবেন না; `security_templates/cloudflare_gemini_proxy.mjs` ব্যবহার করুন।
