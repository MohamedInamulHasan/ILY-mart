import axios from 'axios';
import PorterRequest from '../models/PorterRequest.js';
import { getIO } from '../socket.js';
import { sendPorterNtfyAlert } from '../services/ntfyService.js';
import { sendStaffNewPorterNotification, sendStaffPorterStatusNotification } from '../services/fcmService.js';

const SERVICE_LABELS = {
    parcel: 'Send a Parcel',
    pickup_drop: 'Pickup & Drop',
    book_ride: 'Book a Ride',
    shop_delivery: 'Shop Delivery'
};

const escapeHtml = (text) => {
    if (!text) return '';
    return String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
};

const buildMapUrl = (coords) => {
    if (!coords || coords.lat == null || coords.lng == null) return '';
    return `https://www.google.com/maps?q=${coords.lat},${coords.lng}`;
};

export const calculatePorterCharge = (distanceKm) => {
    const km = Number(distanceKm);
    if (!km || isNaN(km) || km <= 0) {
        return { billedDistanceKm: 0, deliveryCharge: 20 };
    }
    const billedDistanceKm = Number((km * 2).toFixed(2));
    const deliveryCharge = Math.max(20, Math.round(km * 10));
    return { billedDistanceKm, deliveryCharge };
};

const sendPorterTelegramAlert = async (booking) => {
    try {
        const token = process.env.TELEGRAM_BOT_TOKEN;
        const chatId = process.env.TELEGRAM_CHAT_ID;
        if (!token || !chatId || token === 'REPLACE_TOKEN' || chatId === 'REPLACE_ID') {
            return;
        }

        const isRide = booking.serviceType === 'book_ride';
        const lines = [
            `🚚 <b>NEW PARCEL &amp; RIDE BOOKING</b>`,
            `📦 <b>Method:</b> ${escapeHtml(booking.serviceLabel || booking.serviceType)}`,
            `━━━━━━━━━━━━━━━`,
            `👤 <b>${isRide ? 'Customer' : 'Sender'} Name:</b> ${escapeHtml(booking.senderName)}`,
            `📞 <b>${isRide ? 'Customer' : 'Sender'} Mobile:</b> ${escapeHtml(booking.senderMobile)}`,
            `📍 <b>Pickup Address:</b> ${escapeHtml(booking.pickupAddress)}`,
            booking.pickupMapUrl ? `🗺️ <b>Pickup Map Pin:</b> ${booking.pickupMapUrl}` : null,
            `━━━━━━━━━━━━━━━`,
            !isRide ? `👤 <b>Receiver Name:</b> ${escapeHtml(booking.receiverName)}` : null,
            !isRide ? `📞 <b>Receiver Mobile:</b> ${escapeHtml(booking.receiverMobile)}` : null,
            `🏁 <b>${isRide ? 'Drop' : 'Receiver'} Address:</b> ${escapeHtml(booking.dropAddress)}`,
            booking.dropMapUrl ? `🗺️ <b>Drop Map Pin:</b> ${booking.dropMapUrl}` : null,
            `━━━━━━━━━━━━━━━`,
            booking.distanceKm != null ? `📏 <b>Distance:</b> ${booking.distanceKm} km` : null,
            `💰 <b>Delivery Charge:</b> ₹${booking.deliveryCharge ?? 20}`,
            booking.notes ? `📝 <b>Note:</b> ${escapeHtml(booking.notes)}` : null
        ].filter(Boolean);

        await axios.post(`https://api.telegram.org/bot${token}/sendMessage`, {
            chat_id: chatId,
            text: lines.join('\n'),
            parse_mode: 'HTML',
            disable_web_page_preview: true
        });
    } catch (err) {
        console.warn('Porter Telegram notification warning:', err.message);
    }
};

// @desc    Create a new Porter booking
// @route   POST /api/porter
// @access  Public (optionalAuth attaches user if logged in)
export const createPorterRequest = async (req, res) => {
    try {
        const {
            serviceType,
            senderName,
            senderMobile,
            pickupAddress,
            pickupCoordinates,
            receiverName,
            receiverMobile,
            dropAddress,
            dropCoordinates,
            distanceKm,
            deliveryCharge: clientDeliveryCharge,
            notes
        } = req.body;

        if (!serviceType || !SERVICE_LABELS[serviceType]) {
            return res.status(400).json({ success: false, message: 'Invalid Porter service type' });
        }

        const isRide = serviceType === 'book_ride';
        if (!senderName?.trim() || !senderMobile?.trim() || !pickupAddress?.trim() || !dropAddress?.trim()) {
            return res.status(400).json({ success: false, message: 'Please fill all required pickup and drop details' });
        }

        if (!isRide && (!receiverName?.trim() || !receiverMobile?.trim())) {
            return res.status(400).json({ success: false, message: 'Please fill receiver name and mobile number' });
        }

        const pickupCoords = (pickupCoordinates && pickupCoordinates.lat != null && pickupCoordinates.lng != null)
            ? { lat: Number(pickupCoordinates.lat), lng: Number(pickupCoordinates.lng) }
            : { lat: null, lng: null };
        const dropCoords = (dropCoordinates && dropCoordinates.lat != null && dropCoordinates.lng != null)
            ? { lat: Number(dropCoordinates.lat), lng: Number(dropCoordinates.lng) }
            : { lat: null, lng: null };

        const parsedDistance = distanceKm != null && !isNaN(Number(distanceKm)) ? Number(distanceKm) : null;
        const { billedDistanceKm, deliveryCharge } = parsedDistance != null
            ? calculatePorterCharge(parsedDistance)
            : {
                billedDistanceKm: null,
                deliveryCharge: (clientDeliveryCharge != null && !isNaN(Number(clientDeliveryCharge)))
                    ? Math.max(20, Number(clientDeliveryCharge))
                    : 20
            };

        const booking = await PorterRequest.create({
            user: req.user?._id || undefined,
            serviceType,
            serviceLabel: SERVICE_LABELS[serviceType],
            senderName: senderName.trim(),
            senderMobile: senderMobile.trim(),
            pickupAddress: pickupAddress.trim(),
            pickupCoordinates: pickupCoords,
            pickupMapUrl: buildMapUrl(pickupCoords),
            receiverName: isRide ? '' : (receiverName || '').trim(),
            receiverMobile: isRide ? '' : (receiverMobile || '').trim(),
            dropAddress: dropAddress.trim(),
            dropCoordinates: dropCoords,
            dropMapUrl: buildMapUrl(dropCoords),
            distanceKm: parsedDistance,
            billedDistanceKm,
            deliveryCharge,
            notes: (notes || '').trim(),
            status: 'Pending'
        });

        sendPorterTelegramAlert(booking);
        sendPorterNtfyAlert(booking).catch(() => {});
        sendStaffNewPorterNotification(booking).catch(() => {});

        try {
            getIO().emit('porter:created', booking);
        } catch (socketErr) {
            console.warn('Porter socket emit warning:', socketErr.message);
        }

        res.status(201).json({
            success: true,
            data: booking
        });
    } catch (error) {
        console.error('Error creating Porter request:', error);
        res.status(500).json({ success: false, message: 'Server error creating Porter booking' });
    }
};

// @desc    Get current user's Porter bookings (strictly scoped to Sender's active mobile or user)
// @route   GET /api/porter/my
// @access  Private
export const getMyPorterRequests = async (req, res) => {
    try {
        const rawPhone = (req.query.mobile || req.user?.mobile || req.user?.phone || '').toString().replace(/\D/g, '');
        const phone10 = rawPhone.slice(-10);

        let query = { _id: null };
        if (phone10) {
            const phoneNum = Number(phone10);
            const phoneRegex = new RegExp(`${phone10}$`);
            query = {
                $or: [
                    { senderMobile: phoneRegex },
                    { senderMobile: phone10 },
                    { senderMobile: '91' + phone10 },
                    { senderMobile: '+91' + phone10 },
                    ...(Number.isNaN(phoneNum) ? [] : [{ senderMobile: phoneNum }])
                ]
            };
        } else if (req.user?._id) {
            query = { user: req.user._id };
        }

        const requests = await PorterRequest.find(query).sort({ createdAt: -1 }).lean();
        res.json({ success: true, data: requests });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Server error fetching Porter bookings' });
    }
};

// @desc    Get all Porter bookings (Admin & Delivery)
// @route   GET /api/porter
// @access  Private/AdminOrDelivery
export const getAllPorterRequests = async (req, res) => {
    try {
        const requests = await PorterRequest.find({})
            .populate('user', 'name email mobile')
            .populate('deliveredBy', 'name mobile')
            .sort({ createdAt: -1 })
            .lean();
        res.json({ success: true, data: requests });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Server error fetching Porter bookings' });
    }
};

// @desc    Get single Porter booking by ID
// @route   GET /api/porter/:id
// @access  Private/AdminOrDelivery
export const getPorterRequestById = async (req, res) => {
    try {
        const booking = await PorterRequest.findById(req.params.id)
            .populate('user', 'name email mobile')
            .populate('deliveredBy', 'name mobile')
            .lean();
        if (!booking) {
            return res.status(404).json({ success: false, message: 'Porter booking not found' });
        }
        res.json({ success: true, data: booking });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Server error fetching Porter booking' });
    }
};

// @desc    Update Porter booking status (Admin & Delivery)
// @route   PUT /api/porter/:id
// @access  Private/AdminOrDelivery
export const updatePorterRequestStatus = async (req, res) => {
    try {
        const { status, deliveredBy } = req.body;
        const allowed = ['Pending', 'Confirmed', 'In Progress', 'Completed', 'Cancelled'];
        if (!allowed.includes(status)) {
            return res.status(400).json({ success: false, message: 'Invalid status value' });
        }

        const updateFields = { status };
        if (deliveredBy || req.user?._id) {
            if (status === 'In Progress' || status === 'Confirmed' || status === 'Completed') {
                updateFields.deliveredBy = deliveredBy || req.user._id;
            }
        }
        if (status === 'In Progress' || status === 'Confirmed') {
            updateFields.acceptedAt = new Date();
        }
        if (status === 'Completed') {
            updateFields.completedAt = new Date();
        }

        const updated = await PorterRequest.findByIdAndUpdate(
            req.params.id,
            updateFields,
            { new: true }
        ).populate('deliveredBy', 'name mobile');

        if (!updated) {
            return res.status(404).json({ success: false, message: 'Porter booking not found' });
        }

        try {
            getIO().emit('porter:updated', updated);
        } catch (socketErr) {
            console.warn('Porter socket emit warning:', socketErr.message);
        }

        if (['Confirmed', 'In Progress', 'Completed', 'Cancelled'].includes(status)) {
            sendStaffPorterStatusNotification(updated, status).catch(() => {});
        }

        res.json({ success: true, data: updated });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Server error updating Porter booking' });
    }
};

// @desc    Cancel user's own pending Parcel & Ride booking
// @route   PUT /api/porter/:id/cancel
// @access  Private
export const cancelMyPorterRequest = async (req, res) => {
    try {
        const booking = await PorterRequest.findById(req.params.id);
        if (!booking) {
            return res.status(404).json({ success: false, message: 'Booking not found' });
        }

        const userRoles = Array.isArray(req.user?.role) ? req.user.role : [req.user?.role];
        const isAdminUser = userRoles.includes('admin') || (Array.isArray(req.user?.roles) && req.user.roles.includes('admin'));
        const isOwnerUser = booking.user && req.user?._id && String(booking.user) === String(req.user._id);
        const bookingPhone10 = String(booking.senderMobile || '').replace(/\D/g, '').slice(-10);
        const candidateUserPhones = [
            req.user?.mobile,
            req.user?.phone,
            req.user?.address?.mobile,
            req.user?.address?.phone,
            req.user?.shippingAddress?.mobile,
            ...(Array.isArray(req.user?.addresses) ? req.user.addresses.map(a => a?.mobile || a?.phone) : [])
        ]
            .map(p => String(p || '').replace(/\D/g, '').slice(-10))
            .filter(Boolean);
        const isOwnerMobile = Boolean(bookingPhone10 && candidateUserPhones.includes(bookingPhone10));

        if (!isAdminUser && !isOwnerUser && !isOwnerMobile) {
            return res.status(403).json({ success: false, message: 'Not authorized to cancel this booking' });
        }

        if (booking.status !== 'Pending') {
            return res.status(400).json({ success: false, message: 'Booking can no longer be cancelled' });
        }

        booking.status = 'Cancelled';
        await booking.save();

        try {
            getIO().emit('porter:updated', booking);
        } catch (socketErr) {
            console.warn('Porter socket emit warning:', socketErr.message);
        }

        sendStaffPorterStatusNotification(booking, 'Cancelled').catch(() => {});

        res.json({ success: true, data: booking });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Server error cancelling booking' });
    }
};

// @desc    Delete a Porter booking (Admin)
// @route   DELETE /api/porter/:id
// @access  Private/Admin
export const deletePorterRequest = async (req, res) => {
    try {
        const deleted = await PorterRequest.findByIdAndDelete(req.params.id);
        if (!deleted) {
            return res.status(404).json({ success: false, message: 'Porter booking not found' });
        }
        res.json({ success: true, message: 'Porter booking removed' });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Server error deleting Porter booking' });
    }
};
