# GitHub Public Repository Security Setup Guide (বাংলা গাইড)

এই `v25 Enterprise Shielded` প্যাকেজটি GitHub Pages-এ পাবলিক রিপো হিসেবে আপলোড করার পর নিচের ৫টি ধাপ অন করে নিন:

## ১. GitHub Pages-এ HTTPS বাধ্যতামূলক করুন
1. আপনার রিপোর **Settings → Pages**-এ যান।
2. নিচে **Enforce HTTPS** অপশনটিতে টিক (✓) দিন।

## ২. Secret Scanning ও Push Protection চালু করুন
1. **Settings → Code security** (বা *Security & analysis*)-এ যান।
2. **Secret scanning** এবং **Push protection** — দুটিই **Enable** করুন।
3. **Private vulnerability reporting** চালু করে রাখুন (যাতে `SECURITY.md` কাজ করে)।

## ৩. GitHub অ্যাকাউন্ট ও `main` ব্রাঞ্চ লক করুন
1. আপনার GitHub প্রোফাইলে **Two-Factor Authentication (2FA)** চালু রাখুন।
2. রিপোর **Settings → Branches → Add branch protection rule**-এ গিয়ে `main` ব্রাঞ্চের জন্য **Allow force pushes** বন্ধ রাখুন।

## ৪. Firebase Cloud Sync সুরক্ষিত করুন (যদি ব্যবহার করেন)
1. Firebase Console → **Realtime Database → Rules** ট্যাবে যান।
2. এই প্যাকেজের `security_templates/firebase_database.rules.json` ফাইলের কোডটি কপি করে পেস্ট করে **Publish** করুন।
3. এতে গ্লোবাল `.read`/`.write` বন্ধ থাকবে এবং শুধুমাত্র শক্তিশালী (৮–৬৪ অক্ষরের) Sync PIN ছাড়া কেউ ডেটা অ্যাক্সেস করতে পারবে না।

## ৫. পাবলিক ইউজারদের জন্য AI ফিচার দিতে চাইলে (ঐচ্ছিক)
- নিজের Gemini API Key কখনোই GitHub-এ দেবেন না।
- `security_templates/cloudflare_gemini_proxy.mjs` ফাইলটি ফ্রি Cloudflare Worker-এ ডিপ্লয় করে আপনার `GEMINI_API_KEY` সেখানে Secret হিসেবে সেভ রাখুন।

## অটোমেটেড সিকিউরিটি অডিট (GitHub Actions)
- এই প্যাকেজে `.github/workflows/security-check.yml` যুক্ত করা আছে। প্রতিবার আপনি GitHub-এ কোড পুশ করলে এটি নিজে থেকেই চেক করবে:
  - কোনো API Key বা সিক্রেট ভুল করে কোডে ঢুকেছে কি না
  - `index.html`-এর CSP ও `rel="noopener noreferrer"` ঠিক আছে কি না
  - সব জাভাস্ক্রিপ্ট সিনট্যাক্স ও ৩২টি Node.js সিকিউরিটি/ই-বুক/E2E টেস্ট পাস করছে কি না
