const dns = require('dns');
const mongoose = require('mongoose');

async function connectDB() {
    // Some networks/routers cannot resolve the SRV records used by mongodb+srv:// URLs.
    // DNS_SERVERS (e.g. "8.8.8.8,1.1.1.1") makes Node use those resolvers instead.
    if (process.env.DNS_SERVERS) {
        dns.setServers(process.env.DNS_SERVERS.split(',').map((s) => s.trim()).filter(Boolean));
    }
    const uri = process.env.MONGODB_URI;
    if (!uri) {
        throw new Error('MONGODB_URI is not set. Copy backend/.env.example to backend/.env and add your connection string.');
    }
    await mongoose.connect(uri, { dbName: process.env.MONGODB_DB || 'adamawa_elegislative' });
    console.log(`Connected to MongoDB database "${mongoose.connection.name}"`);
    return mongoose.connection;
}

module.exports = { connectDB };
