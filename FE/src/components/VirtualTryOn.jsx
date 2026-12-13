import React, { useState, useRef, useEffect } from 'react';
import { IoClose, IoCamera, IoCloudUpload, IoDownload, IoRefresh } from 'react-icons/io5';
import {HiSparkles} from 'react-icons/hi2';
import { showCartNotice } from '../context/CartContext';
import { AUTH_USER_KEY } from '../utils/authSession';
import axiosInstance from '../configs/axiosInstance';

export const tryOnNotice = message => showCartNotice({ name: 'Virtual Try-On' }, message);

export function tryOnHistoryOwner() {
  try {
    return String(JSON.parse(localStorage.getItem(AUTH_USER_KEY) || 'null')?.id ?? 'guest');
  } catch {
    return 'guest';
  }
}

function openTryOnHistory() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('moda-try-on', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('images', { keyPath: 'id' })
      .createIndex('group', 'group');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function historyTransaction(kind, owner, entry, removeId) {
  const db = await openTryOnHistory();
  try {
    return await new Promise((resolve, reject) => {
      const group = `${owner}:${kind}`;
      const transaction = db.transaction('images', entry || removeId ? 'readwrite' : 'readonly');
      const items = transaction.objectStore('images');
      let rows = [];
      if (entry) items.put({ ...entry, id: crypto.randomUUID(), group, createdAt: Date.now() });
      const request = items.index('group').getAll(group);
      request.onsuccess = () => {
        if (removeId && request.result.some(item => item.id === removeId)) items.delete(removeId);
        rows = request.result.filter(item => item.id !== removeId).sort((a, b) => b.createdAt - a.createdAt);
        if (entry) for (const old of rows.slice(10)) items.delete(old.id);
      };
      transaction.oncomplete = () => resolve(rows.slice(0, 10));
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

export const readTryOnHistory = kind => historyTransaction(kind, tryOnHistoryOwner());

export const deleteTryOnHistory = (kind, id) => historyTransaction(kind, tryOnHistoryOwner(), null, id);

export async function rememberTryOn(kind, source, photoMode) {
  const owner = tryOnHistoryOwner();
  try {
    const blob = typeof source === 'string' ? await (await fetch(source)).blob() : source;
    if (!/^image\//.test(blob.type) || blob.size > 10 * 1024 * 1024) throw new Error('Invalid image');
    await historyTransaction(kind, owner, { blob, photoMode });
  } catch {
    tryOnNotice('This image could not be saved to your history.');
  }
}

export function downloadTryOnBlob(blob, label) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  const extension = blob.type === 'image/png' ? 'png' : blob.type === 'image/webp' ? 'webp' : 'jpg';
  link.download = `${label}.${extension}`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const VirtualTryOn = ({ product, onClose }) => {
  const [userImage, setUserImage] = useState(null);
  const [photoSource, setPhotoSource] = useState('upload');
  const [userImageBlob, setUserImageBlob] = useState(null); // Store blob for upload
  const [processedImage, setProcessedImage] = useState(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [useCamera, setUseCamera] = useState(false);
  const [stream, setStream] = useState(null);
  
  const fileInputRef = useRef(null);
  const videoRef = useRef(null);
  const canvasRef = useRef(null);

  // Start camera
  const startCamera = async () => {
    try {
      const mediaStream = await navigator.mediaDevices.getUserMedia({ 
        video: { 
          width: 1280, 
          height: 720,
          facingMode: 'user' 
        } 
      });
      setStream(mediaStream);
      setUseCamera(true);
    } catch (error) {
      tryOnNotice('Failed to access camera. Please check permissions.');
      console.error('Camera error:', error);
    }
  };

  // Update video element when stream changes
  useEffect(() => {
    if (stream && videoRef.current && useCamera) {
      videoRef.current.srcObject = stream;
      // Ensure video plays
      videoRef.current.play().catch(err => {
        console.error('Error playing video:', err);
      });
    }
  }, [stream, useCamera]);

  // Stop camera
  const stopCamera = () => {
    if (stream) {
      stream.getTracks().forEach(track => track.stop());
      setStream(null);
    }
    setUseCamera(false);
  };

  // Capture photo from camera
  const capturePhoto = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    
    if (!video || !canvas) {
      tryOnNotice('Camera not ready');
      return;
    }
    
    // Check if video is ready
    if (video.videoWidth === 0 || video.videoHeight === 0) {
      tryOnNotice('Please wait for camera to initialize');
      return;
    }
    
    // Set canvas dimensions to match video
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    
    // Draw video frame to canvas
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    
    // Convert canvas to blob and create file
    canvas.toBlob((blob) => {
      if (!blob) {
        tryOnNotice('Failed to capture photo');
        return;
      }
      
      const url = URL.createObjectURL(blob);
      setUserImage(url);
      setPhotoSource('camera');
      setUserImageBlob(blob); // Store blob for API upload
      stopCamera();
      void rememberTryOn('photos', blob, 'upper');
      tryOnNotice('Photo captured!');
    }, 'image/jpeg', 0.95);
  };

  // Handle file upload
  const handleFileSelect = (e) => {
    const file = e.target.files[0];
    if (file) {
      if (!file.type.startsWith('image/')) {
        tryOnNotice('Please select an image file');
        return;
      }
      // Store both the file and the preview URL
      setPhotoSource('upload');
      setUserImageBlob(file);
      handleImageUpload(file);
      void rememberTryOn('photos', file, 'outfit');
      tryOnNotice('Photo uploaded.');
    }
  };

  // Process uploaded image
  const handleImageUpload = (file) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      setUserImage(e.target.result);
    };
    reader.readAsDataURL(file);
  };

  // Virtual try-on processing
  const processVirtualTryOn = async () => {
    if (!userImage || !product) {
      tryOnNotice('Please upload your photo first');
      return;
    }

    if (!userImageBlob) {
      tryOnNotice('Image data not available');
      return;
    }

    if (!product.mainImg?.url) {
      tryOnNotice('Product image not available');
      return;
    }

    setIsProcessing(true);
    tryOnNotice("Generating your preview…");
    
    try {
      const formData = new FormData();
      formData.append('humanImage', userImageBlob, 'photo.jpg');
      formData.append('mode', photoSource === 'camera' ? 'upper' : 'single');
      formData.append('productIds', JSON.stringify([product.id]));
      const { data } = await axiosInstance.post('/virtual-tryon', formData, { headers: { "Content-Type": "multipart/form-data" }, timeout: 140000 });
      setProcessedImage(data.resultImageUrl);
      void rememberTryOn('results', data.resultImageUrl);
      
      tryOnNotice('Virtual try-on complete! 🎉');
    } catch (error) {
      tryOnNotice(error.response?.status === 401 ? "Sign in to try on products." :
        error.response?.data?.error || "No result was confirmed. Check before retrying.");
    } finally {
      setIsProcessing(false);
    }
  };

  // Download result
  const downloadResult = () => {
    if (!processedImage) return;
    const link = document.createElement('a');
    link.href = processedImage;
    link.download = `virtual-tryon-${product?.name || 'result'}.jpg`;
    link.click();
    tryOnNotice('Image downloaded!');
  };

  // Reset
  const reset = () => {
    setUserImage(null);
    setUserImageBlob(null);
    setProcessedImage(null);
    stopCamera();
  };

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div className="bg-[#F5F3EF] rounded-3xl max-w-6xl w-full max-h-[90vh] overflow-y-auto shadow-2xl text-[1.1rem]">
        {/* Header */}
        <div className="sticky top-0 bg-[#F5F3EF] border-b border-[#BFAF92] p-6 flex items-center justify-between z-10">
          <div>
            <h2 className="text-[1.65rem] font-bold text-[#1D1A05]">Virtual Try-On</h2>
            {product && (
              <p className="text-[0.9625rem] text-gray-600 mt-1">Try on: {product.name}. Your photo is sent for preview generation.</p>
            )}
          </div>
          <button
            onClick={onClose}
            className="p-2 hover:bg-[#E8E4DC] rounded-full transition"
          >
            <IoClose className="text-[1.65rem]" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6">
          {!userImage && !useCamera ? (
            // Upload/Camera Selection
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Upload Option */}
              <div
                onClick={() => fileInputRef.current?.click()}
                className="border-2 border-dashed border-[#BFAF92] rounded-2xl p-12 flex flex-col items-center justify-center cursor-pointer hover:bg-[#E8E4DC] transition"
              >
                <IoCloudUpload className="text-6xl text-[#BFAF92] mb-4" />
                <h3 className="text-[1.375rem] font-semibold mb-2">Upload Photo</h3>
                <p className="text-[0.9625rem] text-gray-600 text-center">
                  Click to select a photo from your device
                </p>
                <p className="text-[0.825rem] text-gray-500 mt-2">
                  Supported: JPG, PNG (Max 10MB)
                </p>
              </div>

              {/* Camera Option */}
              <div
                onClick={startCamera}
                className="border-2 border-dashed border-[#BFAF92] rounded-2xl p-12 flex flex-col items-center justify-center cursor-pointer hover:bg-[#E8E4DC] transition"
              >
                <IoCamera className="text-6xl text-[#BFAF92] mb-4" />
                <h3 className="text-[1.375rem] font-semibold mb-2">Take Photo</h3>
                <p className="text-[0.9625rem] text-gray-600 text-center">
                  Use your camera to take a photo
                </p>
                <p className="text-[0.825rem] text-gray-500 mt-2">
                  Stand in good lighting for best results
                </p>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileSelect}
                className="hidden"
              />
            </div>
          ) : useCamera ? (
            // Camera View
            <div className="space-y-6">
              <div className="relative bg-black rounded-2xl overflow-hidden aspect-video">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover"
                />
                <canvas ref={canvasRef} className="hidden" />
              </div>
              
              <div className="flex gap-4 justify-center">
                <button
                  onClick={capturePhoto}
                  className="px-8 py-3 bg-[#BFAF92] text-white rounded-full hover:bg-[#a89d7e] transition font-semibold"
                >
                  <IoCamera className="inline mr-2" />
                  Capture Photo
                </button>
                <button
                  onClick={stopCamera}
                  className="px-8 py-3 bg-gray-400 text-white rounded-full hover:bg-gray-500 transition font-semibold"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            // Try-On Processing View
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Original Photo */}
              <div className="space-y-4">
                <h3 className="text-[1.2375rem] font-semibold">Your Photo</h3>
                <div className="relative bg-black rounded-2xl overflow-hidden">
                  <img
                    src={userImage}
                    alt="Your photo"
                    className="w-full h-auto"
                  />
                </div>
              </div>

              {/* Result or Product Preview */}
              <div className="space-y-4">
                <h3 className="text-[1.2375rem] font-semibold">
                  {processedImage ? 'Try-On Result' : 'Product'}
                </h3>
                <div className="relative bg-black rounded-2xl overflow-hidden">
                  {processedImage ? (
                    <img
                      src={processedImage}
                      alt="Try-on result"
                      className="w-full h-auto"
                    />
                  ) : (
                    <div className="aspect-square flex items-center justify-center">
                      {product?.mainImg?.url ? (
                        <img
                          src={product.mainImg.url}
                          alt={product.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="text-white text-center p-8">
                          <p>Product image will appear here</p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Action Buttons */}
          {userImage && !useCamera && (
            <div className="mt-8 flex flex-wrap gap-4 justify-center">
              {!processedImage ? (
                <>
                  <button
                    onClick={reset}
                    className="px-8 py-3 bg-gray-400 text-white rounded-full hover:bg-gray-500 transition font-semibold"
                  >
                    <IoRefresh className="inline mr-2" />
                    Upload New Photo
                  </button>
                  <button
                    onClick={processVirtualTryOn}
                    disabled={isProcessing}
                    className="px-8 py-3 bg-[#BFAF92] text-white rounded-full hover:bg-[#a89d7e] transition font-semibold disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                  >
                    {isProcessing ? (
                      <>
                        <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        Processing...
                      </>
                    ) : (
                      <>
                        <HiSparkles className="text-[1.375rem]" />
                        Try On This Product
                      </>
                    )}
                  </button>
                </>
              ) : (
                <>
                  <button
                    onClick={reset}
                    className="px-8 py-3 bg-gray-400 text-white rounded-full hover:bg-gray-500 transition font-semibold"
                  >
                    <IoRefresh className="inline mr-2" />
                    Try Again
                  </button>
                  <button
                    onClick={downloadResult}
                    className="px-8 py-3 bg-[#BFAF92] text-white rounded-full hover:bg-[#a89d7e] transition font-semibold"
                  >
                    <IoDownload className="inline mr-2" />
                    Download Result
                  </button>
                </>
              )}
            </div>
          )}

          {/* Tips */}
          <div className="mt-8 bg-[#E8E4DC] rounded-2xl p-6">
            <h4 className="font-semibold mb-3 text-[#1D1A05]">Tips for Best Results:</h4>
            <ul className="space-y-2 text-[0.9625rem] text-gray-700">
              <li>• Stand against a plain background</li>
              <li>• Ensure good lighting (natural light works best)</li>
              <li>• Face the camera directly with arms at your sides</li>
              <li>• Wear fitted clothing for more accurate results</li>
              <li>• Full body photos work better than close-ups</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
};

export default VirtualTryOn;
