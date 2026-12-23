const express = require('express');
const cors = require('cors');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
require('dotenv').config();

const connectDB = require('./config/db');
const { JWT_SECRET, isDoctorAuthorizedForPatient } = require('./middleware/auth');
const QueueToken = require('./models/QueueToken');
const Patient = require('./models/Patient');

// Route imports
const authRoutes = require('./routes/auth');
const patientRoutes = require('./routes/patients');
const doctorRoutes = require('./routes/doctors');
const adminRoutes = require('./routes/admin');
const clinicalHistoryRoutes = require('./routes/clinicalHistory');
const documentRoutes = require('./routes/documents');
const investigationRoutes = require('./routes/investigations');
const prescriptionRoutes = require('./routes/prescriptions');
const consultationRoutes = require('./routes/consultations');
const notificationRoutes = require('./routes/notifications');
const aiRoutes = require('./routes/ai');
const departmentRoutes = require('./routes/departments');
const opdRoutes = require('./routes/opd');
const consentRoutes = require('./routes/consent');
const pharmacyRoutes = require('./routes/pharmacies');
const queueRoutes = require('./routes/queue');
const clinicalReportsRoutes = require('./routes/clinicalReports');
const qrRoutes = require('./routes/qr');

const app = express();

// Allowed Origins for CORS
const envOrigins = (process.env.CLIENT_URL || '')
  .split(',')
  .map(url => url.trim())
  .filter(Boolean);

const allowedOrigins = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:3001',
  'http://127.0.0.1:3001',
  'https://medikiosk-nn87.vercel.app',
  'https://medikiosk-mauve-tau.vercel.app',
  ...envOrigins
].filter(Boolean);

const corsOptions = {
  origin: function (origin, callback) {
    if (!origin) return callback(null, true);
    if (allowedOrigins.includes(origin) || allowedOrigins.includes('*')) {
      return callback(null, true);
    }
    // Allow any localhost / 127.0.0.1 port in local development
    if (process.env.NODE_ENV !== 'production' && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
      return callback(null, true);
    }
    // Allow Vercel preview and production deployments
    if (/^https:\/\/([a-zA-Z0-9-_]+\.)?vercel\.app$/.test(origin)) {
      return callback(null, true);
    }
    return callback(new Error('Not allowed by CORS'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'X-Requested-With',
    'Accept',
    'Origin',
    'Access-Control-Request-Method',
    'Access-Control-Request-Headers',
    'Access-Control-Request-Private-Network'
  ],
  optionsSuccessStatus: 200
};

// Handle Chromium Private Network Access (PNA) preflights
app.use((req, res, next) => {
  if (req.headers['access-control-request-private-network']) {
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
  }
  next();
});

// Middleware
app.use(cors(corsOptions));
app.options('*', cors(corsOptions));

app.use(express.json({ limit: '20mb' }));
app.use(express.urlencoded({ extended: true, limit: '20mb' }));

// Direct static uploads protected - require authorization via /api/documents/:id/file
app.use('/uploads', (req, res) => {
  return res.status(403).json({
    success: false,
    message: 'Direct file access is disabled. Use authorized endpoint /api/documents/:id/file'
  });
});

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: corsOptions.origin,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE']
  }
});

// Attach Socket.IO to express app
app.set('io', io);

// Socket.IO authentication & room authorization
io.use((socket, next) => {
  const token =
    socket.handshake.auth?.token ||
    (socket.handshake.headers?.authorization?.startsWith('Bearer ')
      ? socket.handshake.headers.authorization.split(' ')[1]
      : null);
  if (token) {
    try {
      socket.user = jwt.verify(token, JWT_SECRET);
    } catch (err) {
      socket.user = null;
    }
  } else {
    socket.user = null;
  }
  next();
});

// Socket.IO connection handling
io.on('connection', (socket) => {
  console.log(`[Socket.IO] Client connected: ${socket.id}`);

  socket.on('join-patient-room', async (patientId) => {
    if (!patientId || !socket.user) {
      return socket.emit('queue-error', { message: 'Authentication required to join patient room' });
    }
    if (socket.user.role === 'PATIENT') {
      const pat = await Patient.findOne({ _id: patientId, userId: socket.user.id }).select('_id');
      if (!pat) return socket.emit('queue-error', { message: 'Unauthorized patient room access' });
    } else if (socket.user.role === 'DOCTOR') {
      const authorized = await isDoctorAuthorizedForPatient(socket.user.id, patientId);
      if (!authorized) return socket.emit('queue-error', { message: 'Unauthorized doctor access to patient room' });
    } else if (socket.user.role !== 'ADMIN') {
      return socket.emit('queue-error', { message: 'Unauthorized role for patient room' });
    }
    socket.join(`patient-${patientId}`);
    socket.emit('room-joined', { room: `patient-${patientId}` });
  });

  socket.on('join-doctor-room', (doctorId) => {
    if (!doctorId || !socket.user) {
      return socket.emit('queue-error', { message: 'Authentication required to join doctor room' });
    }
    if (socket.user.role === 'PATIENT') {
      return socket.emit('queue-error', { message: 'Patients cannot join private doctor rooms' });
    }
    if (socket.user.role === 'DOCTOR' && String(socket.user.id) !== String(doctorId)) {
      return socket.emit('queue-error', { message: 'Unauthorized doctor room access' });
    }
    socket.join(`doctor-${doctorId}`);
    socket.join('doctors-room');
    socket.emit('room-joined', { room: `doctor-${doctorId}` });
  });

  socket.on('join-doctors-room', () => {
    if (!socket.user || !['DOCTOR', 'ADMIN'].includes(socket.user.role)) {
      return socket.emit('queue-error', { message: 'Unauthorized: Doctor or Admin role required' });
    }
    socket.join('doctors-room');
    socket.emit('room-joined', { room: 'doctors-room' });
  });

  socket.on('join-queue-session', async ({ doctorId, sessionId } = {}) => {
    if (!doctorId || !sessionId || !socket.user) {
      return socket.emit('queue-error', { message: 'Authentication and valid session required' });
    }

    const roomName = `queue:${doctorId}:${sessionId}`;
    if (socket.user.role === 'ADMIN') {
      socket.join(roomName);
      return socket.emit('queue-joined', { room: roomName });
    }

    if (socket.user.role === 'DOCTOR') {
      if (String(socket.user.id) !== String(doctorId)) {
        return socket.emit('queue-error', { message: 'Doctors can only join their own queue sessions' });
      }
      socket.join(roomName);
      return socket.emit('queue-joined', { room: roomName });
    }

    if (socket.user.role === 'PATIENT') {
      const hasToken = await QueueToken.findOne({
        queueSessionId: sessionId,
        userId: socket.user.id
      }).select('_id');
      if (!hasToken) {
        return socket.emit('queue-error', { message: 'Unauthorized: You do not have a booking in this queue session' });
      }
      socket.join(roomName);
      return socket.emit('queue-joined', { room: roomName });
    }
  });

  socket.on('leave-queue-session', ({ doctorId, sessionId } = {}) => {
    if (doctorId && sessionId) {
      socket.leave(`queue:${doctorId}:${sessionId}`);
    }
  });

  socket.on('join-admin-queue', () => {
    if (!socket.user || socket.user.role !== 'ADMIN') {
      return socket.emit('queue-error', { message: 'Unauthorized: Admin access required' });
    }
    socket.join('admin-queue-room');
    return socket.emit('queue-joined', { room: 'admin-queue-room' });
  });

  socket.on('disconnect', () => {
    console.log(`[Socket.IO] Client disconnected: ${socket.id}`);
  });
});

// Database Connection (waits for MongoDB before starting server in startServer below)

// API Routes Mounting
app.use('/api/auth', authRoutes);
app.use('/api/patients', patientRoutes);
app.use('/api/doctors', doctorRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/clinical-history', clinicalHistoryRoutes);
app.use('/api/documents', documentRoutes);
app.use('/api/investigations', investigationRoutes);
app.use('/api/prescriptions', prescriptionRoutes);
app.use('/api/consultations', consultationRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/departments', departmentRoutes);
app.use('/api/opd', opdRoutes);
app.use('/api/consent', consentRoutes);
app.use('/api/pharmacies', pharmacyRoutes);
app.use('/api/queue', queueRoutes);
app.use('/api/clinical-reports', clinicalReportsRoutes);
app.use('/api/qr', qrRoutes);

// Health check endpoints (distinguishing server health from database health)
app.get('/api/health', (req, res) => {
  const dbStatus = connectDB.getDBStatus();
  res.json({
    success: true,
    status: 'Healthy',
    server: 'up',
    database: dbStatus,
    timestamp: new Date().toISOString(),
    service: 'MediKiosk Clinical Intake Backend'
  });
});

app.get('/api/health/db', (req, res) => {
  const dbStatus = connectDB.getDBStatus();
  res.status(dbStatus.connected ? 200 : 503).json({
    success: dbStatus.connected,
    status: dbStatus.connected ? 'Connected' : 'Disconnected',
    database: dbStatus,
    timestamp: new Date().toISOString()
  });
});

// Global Error Handler
app.use((err, req, res, next) => {
  console.error('Unhandled Error:', err);
  res.status(err.status || 500).json({
    success: false,
    message: err.message || 'Internal Server Error'
  });
});

const PORT = process.env.PORT || 5000;
const startServer = async () => {
  await connectDB();
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[MediKiosk] Server listening on port ${PORT}`);
  });
};

if (process.env.NODE_ENV !== 'test') {
  startServer();
}

module.exports = { app, server };
