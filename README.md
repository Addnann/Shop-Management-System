# Shop Management System (দোকান হিসাব)

Electron + Express + SQLite (better-sqlite3) দিয়ে তৈরি দোকানের হিসাব-নিকাশের অ্যাপ।

## চালানো
```bash
npm install
npm start          # Electron অ্যাপ হিসেবে
npm run server     # শুধু ব্রাউজারে: http://localhost:3000
npm test           # অটোমেটিক টেস্ট
npm run build-exe  # Windows portable .exe
```

## ডেটা কোথায় থাকে
`shop.db` ফাইলে। portable `.exe` চালালে `.exe`-র পাশেই `shop.db` তৈরি হয় — এই ফাইলটাই ব্যাকআপ নিন।

## পুরনো JSON ডেটা আনা
`node migrate.js path/to/data.json`