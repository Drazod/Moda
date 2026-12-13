import React, { useState } from 'react';
import { FaTimes, FaStar } from 'react-icons/fa';

const CommentModal = ({ transaction, onClose, onSubmit }) => {
  const [formData, setFormData] = useState({
    rating: 5,
    content: '',
    heightCm: '',
    weightKg: ''
  });
  const [photo, setPhoto] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    
    if (!formData.content.trim()) {
      setError('Please enter your review');
      setLoading(false);
      return;
    }
    
    try {
      if (photo?.size > 5 * 1024 * 1024) {
        setError('Choose a review photo up to 5 MB.');
        setLoading(false);
        return;
      }
      const review = new FormData();
      review.set('transactionDetailId', transaction.transactionDetailId || transaction.id);
      review.set('content', formData.content.trim());
      review.set('rating', formData.rating);
      if (typeof transaction.size === 'string') review.set('size', transaction.size);
      review.set('heightCm', formData.heightCm);
      review.set('weightKg', formData.weightKg);
      if (photo) review.set('photo', photo);
      await onSubmit(review);
      // Success handled by parent component (modal will close)
      setLoading(false);
    } catch (error) {
      console.error('Comment submission error:', error);
      setError(error.response?.data?.message || 'Failed to submit review');
      setLoading(false);
    }
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: value
    }));
  };

  const handleStarClick = (rating) => {
    setFormData(prev => ({
      ...prev,
      rating
    }));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50">
      <div className="bg-[#efe5d6] rounded-2xl p-6 sm:p-8 w-full max-w-[640px] max-h-[90dvh] overflow-y-auto dashboard-scroll mx-4">
        <div className="flex justify-between items-center mb-6">
          <h2 className="text-2xl font-semibold text-[#514787]">Write a Review</h2>
          <button
            onClick={onClose}
            className="p-2 hover:bg-[#e6dac4] rounded-full transition-colors"
          >
            <FaTimes size={20} />
          </button>
        </div>
        
        <div className="mb-4 p-4 bg-[#e2d6c2] rounded-lg border border-[#c6b79c]">
          <p className="text-sm text-gray-700">Order: {'#' + String(transaction?.transactionId || transaction?.orderId || '').replace(/^#+/, '')}</p>
          <p className="text-sm text-gray-700">Item: {transaction?.clothesName || transaction?.itemName || transaction?.clothes?.name}</p>
          {transaction?.size && <p className="text-sm text-gray-700">Size: {transaction.size}</p>}
          <p className="text-sm text-gray-700">Quantity: {transaction?.originalQuantity || transaction?.quantity}</p>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-red-100 border border-red-300 rounded-lg text-red-700 text-sm">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-[#434237] mb-2">
              Rating
            </label>
            <div className="flex gap-1">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  aria-label={`Rate ${star} stars`}
                  onClick={() => handleStarClick(star)}
                  className="text-2xl transition-colors hover:scale-110"
                >
                  <FaStar 
                    className={star <= formData.rating ? 'text-yellow-400' : 'text-gray-300'} 
                  />
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-[#434237] mb-2">
              Your Review
            </label>
            <textarea
              aria-label="Your Review"
              maxLength={1024}
              name="content"
              value={formData.content}
              onChange={handleChange}
              rows="5"
              className="w-full p-3 rounded-lg border border-gray-300 bg-white focus:outline-none focus:ring-2 focus:ring-[#434237] resize-none"
              placeholder="Share your experience with this product..."
              required
            />
            <div className="text-xs text-gray-500 mt-1">
              {formData.content.length}/1024 characters
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm">
              Height (cm)
              <input className="mt-1 w-full rounded-lg border p-2" type="number" name="heightCm" min="50" max="250"
                value={formData.heightCm} onChange={handleChange} />
            </label>
            <label className="text-sm">
              Weight (kg)
              <input className="mt-1 w-full rounded-lg border p-2" type="number" name="weightKg" min="15" max="400"
                step="0.1" value={formData.weightKg} onChange={handleChange} />
            </label>
          </div>
          <label className="block text-sm">
            Review photo (optional, up to 5 MB)
            <input className="mt-1 block w-full" type="file" accept="image/jpeg,image/png,image/webp"
              onChange={event => setPhoto(event.target.files?.[0] ?? null)} />
          </label>
          <p className="text-xs text-[#434237]">Measurements and photos are optional and visible with your review.</p>

          <div className="flex gap-3 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-3 px-4 border border-[#434237] text-[#434237] rounded-lg hover:bg-[#434237] hover:text-white transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading || !formData.content.trim()}
              className="flex-1 py-3 px-4 bg-[#514787] text-white rounded-lg hover:bg-[#41386d] transition-colors disabled:opacity-50"
            >
              {loading ? 'Submitting...' : 'Submit Review'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default CommentModal;