const dotenv = require('dotenv');
dotenv.config();
const bcrypt = require('bcryptjs');
const { connectToDatabase } = require('../utils/db');
const { User } = require('../models/User');

async function main() {
  await connectToDatabase();
  const email = process.env.SEED_OFFICER_EMAIL;
  const password = process.env.SEED_OFFICER_PASSWORD;
  if (!email || !password) {
    console.error('Missing SEED_OFFICER_EMAIL or SEED_OFFICER_PASSWORD environment variables.');
    process.exit(1);
  }
  const existing = await User.findOne({ email });
  if (existing) {
    console.log('Officer already exists:', email);
    process.exit(0);
  }
  const passwordHash = await bcrypt.hash(password, 10);
  await User.create({ name: 'Officer', email, passwordHash, role: 'officer', isVerified: true });
  console.log('Created officer user:', email);
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });


