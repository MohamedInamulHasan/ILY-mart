import mongoose from 'mongoose';

const porterRequestSchema = new mongoose.Schema({
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: false
    },
    serviceType: {
        type: String,
        enum: ['parcel', 'pickup_drop', 'book_ride', 'shop_delivery'],
        required: true
    },
    serviceLabel: {
        type: String,
        default: ''
    },
    senderName: {
        type: String,
        required: true,
        trim: true
    },
    senderMobile: {
        type: String,
        required: true,
        trim: true
    },
    pickupAddress: {
        type: String,
        required: true,
        trim: true
    },
    pickupCoordinates: {
        lat: { type: Number, default: null },
        lng: { type: Number, default: null }
    },
    pickupMapUrl: {
        type: String,
        default: ''
    },
    receiverName: {
        type: String,
        default: '',
        trim: true
    },
    receiverMobile: {
        type: String,
        default: '',
        trim: true
    },
    dropAddress: {
        type: String,
        required: true,
        trim: true
    },
    dropCoordinates: {
        lat: { type: Number, default: null },
        lng: { type: Number, default: null }
    },
    dropMapUrl: {
        type: String,
        default: ''
    },
    distanceKm: {
        type: Number,
        default: null
    },
    billedDistanceKm: {
        type: Number,
        default: null
    },
    deliveryCharge: {
        type: Number,
        default: 20
    },
    notes: {
        type: String,
        default: '',
        trim: true
    },
    status: {
        type: String,
        enum: ['Pending', 'Confirmed', 'In Progress', 'Completed', 'Cancelled'],
        default: 'Pending'
    },
    deliveredBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: false
    },
    acceptedAt: {
        type: Date,
        default: null
    },
    completedAt: {
        type: Date,
        default: null
    }
}, {
    timestamps: true
});

porterRequestSchema.index({ createdAt: -1 });
porterRequestSchema.index({ user: 1, createdAt: -1 });

const PorterRequest = mongoose.model('PorterRequest', porterRequestSchema);
export default PorterRequest;
