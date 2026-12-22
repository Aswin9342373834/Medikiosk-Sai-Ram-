const dns = require('dns');
const mongoose = require('mongoose');

const READY_STATES = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

const redactMongoUri = (message = '') =>
  String(message).replace(/(mongodb(?:\+srv)?:\/\/)([^:@\s]+):([^@\s]+)@/gi, '$1***:***@');

const ensureSrvDnsServers = (uri) => {
  if (!uri || !uri.startsWith('mongodb+srv://')) return;
  const currentServers = dns.getServers();
  const onlyLoopback =
    currentServers.length === 0 ||
    currentServers.every((s) => s === '127.0.0.1' || s === '::1');
  if (onlyLoopback) {
    dns.setServers(['8.8.8.8', '1.1.1.1']);
    console.log('[MongoDB] Loopback-only DNS detected; using public DNS servers for SRV lookup');
  }
};

const getDBStatus = () => {
  const readyState = mongoose.connection.readyState;
  return {
    connected: readyState === 1,
    readyState,
    state: READY_STATES[readyState] || 'unknown',
    name: mongoose.connection.name || null,
  };
};

const connectDB = async (retries = 3, delayMs = 3000) => {
  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/medikiosk';
  ensureSrvDnsServers(uri);

  const options = {
    serverSelectionTimeoutMS: 10000,
    socketTimeoutMS: 45000,
    maxPoolSize: 10,
  };

  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const conn = await mongoose.connect(uri, options);
      console.log(`MongoDB Connected: ${conn.connection.host} (db: ${conn.connection.name})`);
      return conn;
    } catch (error) {
      const safeMessage = redactMongoUri(error.message);
      console.error(`MongoDB Connection Error (attempt ${attempt}/${retries}): ${safeMessage}`);

      if (/querySrv\s+ECONNREFUSED/i.test(error.message)) {
        dns.setServers(['8.8.8.8', '1.1.1.1']);
      }

      if (attempt < retries && process.env.NODE_ENV !== 'test') {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      } else if (process.env.NODE_ENV !== 'test') {
        process.exit(1);
      }
    }
  }
};

connectDB.getDBStatus = getDBStatus;

module.exports = connectDB;
