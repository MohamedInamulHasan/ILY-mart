import express from 'express';
import { protect, adminOnly as admin } from '../middleware/authMiddleware.js';
import { exportData } from '../controllers/exportController.js';
import {
    getPushBroadcastStats,
    broadcastPushNotification
} from '../controllers/adminPushController.js';

const router = express.Router();

router.get('/export-data', protect, admin, exportData);
router.get('/push-broadcast/stats', protect, admin, getPushBroadcastStats);
router.post('/push-broadcast', protect, admin, broadcastPushNotification);

export default router;
