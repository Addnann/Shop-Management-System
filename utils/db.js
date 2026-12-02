
const fs = require('fs');
const path = require('path');

const DATA_DIR = process.env.SHOP_DATA_DIR ||
    path.join(__dirname, '..', 'data');

const DB_FILE = path.join(DATA_DIR, 'database.json');

const DEFAULT_DATA = {
    name: '',
    products: [],
    sales: [],
    customers: []
};

// Create database if it does not exist
function ensureDbExists() {
    fs.mkdirSync(DATA_DIR, { recursive: true });

    if (!fs.existsSync(DB_FILE)) {
        fs.writeFileSync(
            DB_FILE,
            JSON.stringify(DEFAULT_DATA, null, 2),
            {
                encoding: 'utf8',
                flag: 'wx'
            }
        );
    }
}

// Read database
function readDb() {
    ensureDbExists();

    let parsed;

    try {
        parsed = JSON.parse(
            fs.readFileSync(DB_FILE, 'utf8')
        );
    } catch (err) {
        throw new Error(
            `ডেটাবেস ফাইল পড়া যাচ্ছে না (${DB_FILE}): ${err.message}`
        );
    }

    if (
        !parsed ||
        typeof parsed !== 'object' ||
        !Array.isArray(parsed.products) ||
        !Array.isArray(parsed.sales) ||
        !Array.isArray(parsed.customers)
    ) {
        throw new Error(
            'ডেটাবেসের গঠন সঠিক নয়। মূল ফাইলটি ব্যাকআপ নিয়ে পরীক্ষা করুন।'
        );
    }

    return {
        ...DEFAULT_DATA,
        ...parsed
    };
}

// Write database safely
function writeDb(data) {
    ensureDbExists();

    const tempFile = `${DB_FILE}.${process.pid}.tmp`;

    try {
        fs.writeFileSync(
            tempFile,
            JSON.stringify(data, null, 2),
            'utf8'
        );

        fs.renameSync(tempFile, DB_FILE);

    } catch (err) {

        if (fs.existsSync(tempFile)) {
            fs.unlinkSync(tempFile);
        }

        throw err;
    }
}

module.exports = {
    readDb,
    writeDb
};
