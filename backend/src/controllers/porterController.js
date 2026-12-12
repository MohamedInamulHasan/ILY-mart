import axios from 'axios';
import PorterRequest from '../models/PorterRequest.js';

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

const sendPorterTelegramAlert = async (booking) => {
    try {
        const token = process.env.TELEGRAM_BOT_TOKEN;
        const chatId = process.env.TELEGRAM_CHAT_ID;
        if (!token || !chatId || token === 'REPLACE_TOKEN' || chatId === 'REPLACE_ID') {
            return;
        }

        const isRide = booking.serviceType === 'book_ride';
        const lines = [
            `🚚 <b>New Porter Request: ${escapeHtml(booking.serviceLabel)}</b>`,
            `👤 <b>${isRide ? 'Customer' : 'Sender'}:</b> ${escapeHtml(booking.senderName)} (${escapeHtml(booking.senderMobile)})`,
            `📍 <b>Pickup:</b> ${escapeHtml(booking.pickupAddress)}`,
            booking.pickupMapUrl ? `🔗 Pickup Pin: ${booking.pickupMapUrl}` : null,
            !isRide ? `📦 <b>Receiver:</b> ${escapeHtml(booking.receiverName)} (${escapeHtml(booking.receiverMobile)})` : null,
            `🏁 <b>Drop:</b> ${escapeHtml(booking.dropAddress)}`,
            booking.dropMapUrl ? `🔗 Drop Pin: ${booking.dropMapUrl}` : null,
            booking.distanceKm != null ? `📏 <b>Distance:</b> ~${booking.distanceKm} km` : null,
            booking.notes ? `📝 <b>Note:</b> ${escapeHtml(booking.notes)}` : null
        ].filter(Boolean);

        await axios.post(`https://api.telegram.org/bot${token}/sendMessage`, {
            chat_id: chatId,
            text: lines.join('\n'),
            parse_mode: 'HTML'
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
            distanceKm: distanceKm != null && !isNaN(Number(distanceKm)) ? Number(distanceKm) : null,
            notes: (notes || '').trim(),
            status: 'Pending'
        });

        sendPorterTelegramAlert(booking);

        res.status(201).json({
            success: true,
            data: booking
        });
    } catch (error) {
        console.error('Error creating Porter request:', error);
        res.status(500).json({ success: false, message: 'Server error creating Porter booking' });
    }
};

// @desc    Get current user's Porter bookings
// @route   GET /api/porter/my
// @access  Private
export const getMyPorterRequests = async (req, res) => {
    try {
        const requests = await PorterRequest.find({ user: req.user._id }).sort({ createdAt: -1 }).lean();
        res.json({ success: true, data: requests });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Server error fetching Porter bookings' });
    }
};

// @desc    Get all Porter bookings (Admin)
// @route   GET /api/porter
// @access  Private/Admin
export const getAllPorterRequests = async (req, res) => {
    try {
        const requests = await PorterRequest.find({})
            .populate('user', 'name email mobile')
            .sort({ createdAt: -1 })
            .lean();
        res.json({ success: true, data: requests });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Server error fetching Porter bookings' });
    }
};

// @desc    Update Porter booking status (Admin)
// @route   PUT /api/porter/:id
// @access  Private/Admin
export const updatePorterRequestStatus = async (req, res) => {
    try {
        const { status } = req.body;
        const allowed = ['Pending', 'Confirmed', 'In Progress', 'Completed', 'Cancelled'];
        if (!allowed.includes(status)) {
            return res.status(400).json({ success: false, message: 'Invalid status value' });
        }

        const updated = await PorterRequest.findByIdAndUpdate(
            req.params.id,
            { status },
            { new: true }
        );

        if (!updated) {
            return res.status(404).json({ success: false, message: 'Porter booking not found' });
        }

        res.json({ success: true, data: updated });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Server error updating Porter booking' });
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
