const fs = require('fs');
const db = require('./database');

// আপনার পুরনো JSON ফাইলের নাম এখানে দিন (যেমন: 'data.json')
const jsonFilePath = './data.json';

if (fs.existsSync(jsonFilePath)) {
  const rawData = fs.readFileSync(jsonFilePath, 'utf-8');
  const data = JSON.parse(rawData);

  // প্রোডাক্ট মাইগ্রেশন উদাহরণ
  if (data.products && Array.isArray(data.products)) {
    const insertProduct = db.prepare(`
      INSERT INTO products (name, category, buy_price, sell_price, stock)
      VALUES (@name, @category, @buy_price, @sell_price, @stock)
    `);

    const migrateMany = db.transaction((products) => {
      for (const item of products) {
        insertProduct.run({
          name: item.name || 'Unknown',
          category: item.category || 'General',
          buy_price: item.buyPrice || item.buy_price || 0,
          sell_price: item.sellPrice || item.price || 0,
          stock: item.stock || item.quantity || 0
        });
      }
    });

    migrateMany(data.products);
    console.log(`${data.products.length}টি প্রোডাক্ট সফলভাবে SQLite-এ মাইগ্রেট হয়েছে!`);
  }
} else {
  console.log('কোনো পুরনো JSON ফাইল পাওয়া যায়নি।');
}