import {
    getBroadcastPushStats,
    sendBroadcastPushNotification
} from '../services/fcmService.js';

// @desc    Get saved vs updated FCM token counts for broadcast targeting
// @route   GET /api/admin/push-broadcast/stats
// @access  Private/Admin
export const getPushBroadcastStats = async (req, res, next) => {
    try {
        const stats = await getBroadcastPushStats();
        res.status(200).json({ success: true, data: stats });
    } catch (error) {
        next(error);
    }
};

// @desc    Send broadcast push notification (old app tokens only or all tokens)
// @route   POST /api/admin/push-broadcast
// @access  Private/Admin
export const broadcastPushNotification = async (req, res, next) => {
    try {
        const { title, body, target } = req.body || {};
        if (!title || !title.trim() || !body || !body.trim()) {
            return res.status(400).json({
                success: false,
                message: 'Title and message are required'
            });
        }

        const safeTarget = target === 'all' ? 'all' : 'old_only';
        const result = await sendBroadcastPushNotification({
            title: title.trim(),
            body: body.trim(),
            target: safeTarget
        });

        res.status(200).json({
            success: true,
            data: result
        });
    } catch (error) {
        next(error);
    }
};
