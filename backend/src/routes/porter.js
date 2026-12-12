import express from 'express';
import {
    createPorterRequest,
    getMyPorterRequests,
    getAllPorterRequests,
    updatePorterRequestStatus,
    deletePorterRequest
} from '../controllers/porterController.js';
import { protect, optionalAuth, anyAdmin } from '../middleware/authMiddleware.js';

const router = express.Router();

router.route('/')
    .post(optionalAuth, createPorterRequest)
    .get(protect, anyAdmin, getAllPorterRequests);

router.get('/my', protect, getMyPorterRequests);

router.route('/:id')
    .put(protect, anyAdmin, updatePorterRequestStatus)
    .delete(protect, anyAdmin, deletePorterRequest);

export default router;
