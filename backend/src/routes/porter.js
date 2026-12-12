import express from 'express';
import {
    createPorterRequest,
    getMyPorterRequests,
    getAllPorterRequests,
    getPorterRequestById,
    updatePorterRequestStatus,
    cancelMyPorterRequest,
    deletePorterRequest
} from '../controllers/porterController.js';
import { protect, optionalAuth, anyAdmin } from '../middleware/authMiddleware.js';

const router = express.Router();

router.route('/')
    .post(optionalAuth, createPorterRequest)
    .get(protect, anyAdmin, getAllPorterRequests);

router.get('/my', protect, getMyPorterRequests);
router.put('/:id/cancel', protect, cancelMyPorterRequest);

router.route('/:id')
    .get(protect, anyAdmin, getPorterRequestById)
    .put(protect, anyAdmin, updatePorterRequestStatus)
    .delete(protect, anyAdmin, deletePorterRequest);

export default router;
