import { useState, useRef, useEffect } from 'react';
import { IoClose, IoCamera, IoCloudUpload, IoDownload, IoRefresh, IoInformationCircleOutline, IoTimeOutline } from 'react-icons/io5';
import Header from '../components/header';
import Footer from '../components/footer';
import {HiSparkles} from 'react-icons/hi2';
import { TradeSelect } from './c2c/tradeTheme';
import { deleteTryOnHistory, downloadTryOnBlob, readTryOnHistory, rememberTryOn, tryOnNotice } from '../components/VirtualTryOn';
import axiosInstance from '../configs/axiosInstance';
import featurepic from "../assets/homepage/featurepic.png";
import banner from  "../assets/tryon/tryonBanner.png";

const heroClothingStrips = [
    { animation: "animate-scroll-up", images: ["08129_00_pink", "11412_00_white", "99003_00_black", "03527_00_red", "09915_00_blue"] },
    { animation: "animate-scroll-down", images: ["02304_00_purple", "02253_00_blue", "14531_00_black", "99008_00_green", "00291_00_green"] },
    { animation: "animate-scroll-up-slow", images: ["11050_00_brown", "08129_00_black", "11412_00_blue", "99003_00_white", "03527_00_black"] },
];

function HistoryImage({ item, disabled, onUse, onDelete }) {
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [preview, setPreview] = useState("");
    useEffect(() => {
        const url = URL.createObjectURL(item.blob);
        setPreview(url);
        return () => URL.revokeObjectURL(url);
    }, [item.blob]);
    return (
        <article className="rounded-lg border border-[#BFAF92] p-2 text-[0.9625rem]">
            <img src={preview || undefined} alt="Saved try-on image" className="h-[clamp(2rem,18dvh,10rem)] w-full rounded object-contain" />
            <p>{item.photoMode === "upper" ? "Camera" : item.photoMode === "outfit" ? "Upload" : "Result"}</p>
            <time dateTime={new Date(item.createdAt).toISOString()} className="block text-[0.825rem]">
                {new Date(item.createdAt).toLocaleString()}
            </time>
            <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" className="rounded bg-[#E6DAC4] px-2 py-1"
                    onClick={() => downloadTryOnBlob(item.blob, "moda-try-on")}>Download</button>
                <button type="button" className="rounded bg-[#434237] px-2 py-1 text-white disabled:opacity-50"
                    disabled={disabled} onClick={onUse}>{item.photoMode ? "Reuse" : "View result"}</button>
                {confirmDelete ? (
                    <>
                        <button type="button" className="rounded bg-[#E6DAC4] px-2 py-1" onClick={() => setConfirmDelete(false)}>Cancel</button>
                        <button type="button" className="rounded bg-[#434237] px-2 py-1 text-white" onClick={onDelete}>Confirm delete</button>
                    </>
                ) : <button type="button" className="rounded border border-[#BFAF92] px-2 py-1" onClick={() => setConfirmDelete(true)}>Delete</button>}
            </div>
        </article>
    );
}

const FittingRoom = () => {
    const [userImage, setUserImage] = useState(null);
    const [userImageBlob, setUserImageBlob] = useState(null); // Store blob for upload
    const [processedImage, setProcessedImage] = useState(null);
    const [isProcessing, setIsProcessing] = useState(false);
    const [useCamera, setUseCamera] = useState(false);
    const [stream, setStream] = useState(null);
    const [products, setProducts] = useState([]);
    const [selectedProduct, setSelectedProduct] = useState(null);
    const [selectedBottom, setSelectedBottom] = useState(null);
    const [photoMode, setPhotoMode] = useState("outfit");
    const [preference, setPreference] = useState("everyday");
    const [audience, setAudience] = useState("all");
    const isBottom = product => ["Pants", "Shorts"].includes(product.category?.name);
    const selectedItems = [selectedProduct, selectedBottom].filter(Boolean);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [showGuide, setShowGuide] = useState(false);
    const [history, setHistory] = useState([]);
    const [historyPage, setHistoryPage] = useState(0);
    const historyPageSize = 4;
    const historyPageCount = Math.max(1, Math.ceil(history.length / historyPageSize));
    const historyDialog = useRef(null);
    const [historyKind, setHistoryKind] = useState("photos");
    const tryOnSectionRef = useRef(null);
    const uploadRef = useRef(null);
    const productListRef = useRef(null);
    const actionButtonsRef = useRef(null);

    const openHistory = async kind => {
        try {
            const rows = await readTryOnHistory(kind);
            setHistoryKind(kind);
            setHistoryPage(0);
            setHistory(rows);
            historyDialog.current?.showModal();
        } catch {
            tryOnNotice("Image history is unavailable.");
        }
    };

    const fileInputRef = useRef(null);
    const videoRef = useRef(null);
    const canvasRef = useRef(null);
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

const handleProductClick = product => {
    if (isBottom(product)) setSelectedBottom(product);
    else setSelectedProduct(product);
    setProcessedImage(null);
    tryOnNotice(`${product.name} selected.`);
};

useEffect(() => {
    setProducts([]);
    setSelectedProduct(null);
    setSelectedBottom(null);
    setProcessedImage(null);
    setError("");
    if (!userImageBlob) { setLoading(false); return; }
    const controller = new AbortController();
    const form = new FormData();
    form.append("humanImage", userImageBlob, "photo.jpg");
    form.append("mode", photoMode);
    form.append("preference", preference);
    form.append("audience", audience);
    setLoading(true);
    axiosInstance.post("/virtual-tryon/stylist", form, { headers: { "Content-Type": "multipart/form-data" }, signal: controller.signal, timeout: 60000 })
        .then(response => setProducts(response.data))
        .catch(error => {
            if (!controller.signal.aborted) setError(error.response?.data?.error || "Stylist is unavailable.");
        }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
}, [userImageBlob, photoMode, preference, audience]);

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
    setPhotoMode("upper");
    setUserImageBlob(blob); // Store blob for API upload
    stopCamera();
    void rememberTryOn('photos', blob, 'upper');
    tryOnNotice('Photo captured!');
    }, 'image/jpeg', 0.95);
};

// Handle file upload
const handleFileSelect = (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (file) {
    if (!['image/jpeg', 'image/png'].includes(file.type) || file.size > 10 * 1024 * 1024) {
        tryOnNotice('Choose a JPG or PNG no larger than 10 MB.');
        return;
    }
    // Store both the file and the preview URL
    setPhotoMode("outfit");
        setUserImageBlob(file);
    handleImageUpload(file);
    void rememberTryOn("photos", file, "outfit");
    tryOnNotice("Photo uploaded.");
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
    if (isProcessing || !userImageBlob || !selectedProduct || (photoMode === "outfit" && !selectedBottom)) return;
    setIsProcessing(true);
    tryOnNotice("Generating your preview…");
    try {
        const form = new FormData();
        form.append("humanImage", userImageBlob, "photo.jpg");
        form.append("mode", photoMode);
        form.append("productIds", JSON.stringify(selectedItems.map(item => item.id)));
        const { data } = await axiosInstance.post("/virtual-tryon", form, { headers: { "Content-Type": "multipart/form-data" }, timeout: 140000 });
        setProcessedImage(data.resultImageUrl);
        void rememberTryOn("results", data.resultImageUrl);
        tryOnNotice("Virtual try-on complete");
    } catch (error) {
        tryOnNotice(error.response?.status === 401 ? "Sign in to try on products." :
            error.response?.data?.error || "No result was confirmed. Check before retrying.");
    } finally {
        setIsProcessing(false);
    }
};

// Download result
const downloadResult = async () => {
    if (!processedImage) return;
    try {
        const response = await fetch(processedImage);
        if (!response.ok) throw new Error("Image unavailable");
        downloadTryOnBlob(await response.blob(), "virtual-try-on");
        tryOnNotice("Image downloaded.");
    } catch {
        tryOnNotice("The image could not be downloaded.");
    }
};

// Reset
const reset = () => {
    if (isProcessing) return;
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
    <div className="relative-container noise-overlay min-h-screen flex flex-col text-[1.1rem]">
        <Header/>
        {/* Hero Section */}
        <section className="relative mt-16 grid grid-cols-1 gap-6 px-4 py-8 md:grid-cols-3 bg-[#E8DCC4] min-h-[90vh]  items-center justify-center overflow-hidden">
            {/* Background Images */}
            <div className="hidden max-h-[80vh] z-10 md:block">
                <img
                    src={banner}
                    alt="Fashion model left"
                    className="w-full h-auto object-cover grayscale"
                />
            </div>


            {/* Center Content */}
            <div className="relative z-20 mx-auto min-w-0 text-center px-4 max-w-2xl">
                {/* Top Small Image Group */}
                <div className="mb-6 flex justify-center">
                    <img
                        src={featurepic}
                        alt="Fashion group"
                        className="w-80 h-32 object-cover rounded-sm shadow-lg"
                    />
                </div>

                {/* Main Title */}
                <h1 className="mb-8 text-[clamp(2.25rem,4.3vw,4.95rem)] font-bold text-[#434237]">
                    <span className="mb-2 block tracking-tight">STYLE YOUR</span>{" "}
                    <span className="block tracking-widest" style={{
                        WebkitTextStroke: '2px #434237',
                        WebkitTextFillColor: 'transparent'
                    }}>FIT</span>
                </h1>

                {/* Subtitle */}
                <p className="text-[1.2375rem] text-[#434237] mb-8 tracking-wide">
                    Explore the magic of Fashion
                </p>

                {/* CTA Button */}
                <button
                    onClick={() => {
                        tryOnSectionRef.current?.scrollIntoView({ behavior: 'smooth' });
                    }}
                    className="bg-[#bfaf92] text-[#1d1a05] px-12 py-4 rounded-full text-[1.2375rem] font-semibold hover:bg-[#ab9b7e] transition-all duration-300 shadow-lg"
                >
                    TRY NOW
                </button>

                {/* Bottom Small Image */}
                <div className="mt-8 flex justify-center">
                    <img
                        src={featurepic}
                        alt="Fashion duo"
                        className="w-64 h-40 object-cover rounded-sm shadow-lg bg-[#FFB5B5]"
                    />
                </div>
            </div>
            <div aria-hidden="true" className="grid h-[15rem] min-w-0 grid-cols-3 gap-3 overflow-hidden md:h-[80vh]">
                {heroClothingStrips.map(({ animation, images }) => (
                    <div key={animation} className={`fitroom-hero-strip ${animation} h-max`}>
                        {[0, 1].map(copy => (
                            <div key={copy} className="flex flex-col gap-3 pb-3">
                                {images.map(sku => (
                                    <img key={sku} src={`/demo-catalog-v2/variants/${sku}.jpg`} alt=""
                                        className="aspect-square w-full rounded-sm bg-[#e8e4dc] object-cover" />
                                ))}
                            </div>
                        ))}
                    </div>
                ))}
            </div>
        </section>
            
        <div  ref={tryOnSectionRef} className="grid grid-cols-1 items-start gap-4 px-4 py-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,7fr)_minmax(0,6fr)]">
            <div className="min-w-0 gap-6 border-t border-[#434237] pt-4 px-2">
                <div className="flex items-center gap-2 mb-2">
                    <h3 className="text-[1.375rem] font-semibold text-[#434237]">1. Upload Your Photo</h3>
                    <div className="relative" onKeyDown={event => {
                        if (event.key === "Escape") setShowGuide(false);
                    }}>
                        <button type="button" aria-label="Show guide" aria-expanded={showGuide}
                            onClick={() => setShowGuide(open => !open)} className="rounded-full p-1 hover:bg-[#BFAF92]/20">
                            <IoInformationCircleOutline className="text-[1.65rem] text-[#434237]" />
                        </button>
                        {showGuide && (
                            <div className="absolute left-0 top-10 z-50 w-80 max-w-[75vw] rounded-2xl border border-[#BFAF92] bg-[#fffaf1] p-4 shadow-xl">
                                <h4 className="mb-2 font-semibold">Tips for Best Results:</h4>
                                <ul className="list-disc space-y-1 pl-4 text-[0.9625rem] text-[#434237]">
                                    <li>Use a plain background and good lighting.</li>
                                    <li>Face the camera with your arms at your sides.</li>
                                    <li>Wear fitted clothing for a clearer preview.</li>
                                    <li>Use a full-body photo for an outfit.</li>
                                </ul>
                            </div>
                        )}
                    </div>
                    <button type="button" aria-label="Photo history" onClick={() => openHistory("photos")}
                        className="rounded-full p-1 text-[#434237] hover:bg-[#BFAF92]/20">
                        <IoTimeOutline className="text-[1.65rem]" />
                    </button>
                </div>
                
                {!userImage && !useCamera ? (
                // Upload/Camera Selection
                <div ref={uploadRef} className="grid gap-6">
                    {/* Upload Option */}
                    <div className=" grid grid-cols-2 gap-6">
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
                </div>

                ) : useCamera ? (
                // Camera View
                <div className="space-y-6">
                    <div className="relative rounded-2xl overflow-hidden">
                        <video
                            ref={videoRef}
                            autoPlay
                            playsInline
                            muted
                            className="block h-auto w-full object-contain"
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
                <div className="space-y-3">
                    {/* Original Photo */}
                    <div>
                        <h3 className="text-[1.2375rem] font-semibold mb-2">Your Photo</h3>
                        <div className="rounded-2xl overflow-hidden">
                            <img
                            src={userImage}
                            alt="Your photo"
                            className="block h-auto w-full object-contain"
                            />
                        </div>
                    </div>
                </div>
                )}
            </div>

            

            <div className="min-w-0 border-t border-[#434237] pt-4 px-2">
                <div className="flex items-center gap-2 mb-4">
                    <h3 className="text-[1.375rem] font-semibold text-[#434237]">4. Result</h3>
                    <button type="button" aria-label="Result history" onClick={() => openHistory("results")}
                        className="rounded-full p-1 text-[#434237] hover:bg-[#BFAF92]/20">
                        <IoTimeOutline className="text-[1.65rem]" />
                    </button>
                </div>
                <div className="relative bg-[#e5e4e1] rounded-2xl overflow-hidden">
                    {processedImage ? (
                    <figure>
                    <img
                        src={processedImage}
                        alt="Try-on result"
                        className="block h-auto w-full object-contain"
                    />
                    </figure>
                    
                    ) : (
                    <div className="border-2  border-dashed border-[#BFAF92] rounded-2xl p-12 flex flex-col items-center justify-center hover:bg-[#E8E4DC] transition">
                        <p className="text-[#434237]">No result yet</p>
                    </div>
                    )}
                </div>
            </div>
            
            <div  ref={productListRef} className="min-w-0 text-right border-t border-[#434237] pt-4 px-2">
                {/* Section Title */}
                <div className="flex justify-end items-center gap-2 mb-4">
                    <h3 className="text-[1.375rem] font-semibold text-[#434237]">2. Select Product</h3>
                    </div>
                {userImageBlob ? (
                    <>
                        <div role="group" aria-label="Product preview" className="mb-4 rounded-xl border border-[#BFAF92] bg-[#F5F1E8] p-3">
                            <h4 className="mb-2 font-semibold">Product preview</h4>
                            {selectedItems.length ? (
                                <div className="grid grid-cols-2 gap-2">
                                    {selectedItems.map(item => (
                                        <figure key={item.id}>
                                            <img src={item.mainImg.url} alt="" className="aspect-square w-full rounded-md object-contain" />
                                            <figcaption className="text-[0.9625rem]">{item.name}</figcaption>
                                        </figure>
                                    ))}
                                </div>
                            ) : <p className="text-[0.9625rem]">Select a product to preview it here.</p>}
                        </div>
                        <div className="mb-3 space-y-1 [&_details]:text-[0.9625rem] [&_button[aria-pressed=true]]:bg-[#D9CCB3] [&_button[aria-pressed=true]]:font-semibold">
                            <p>Style preference</p>
                            <TradeSelect label="Style preference" value={preference} options={[
                                ["everyday", "Everyday"], ["going-out", "Going out"], ["work", "Work"],
                                ["relax", "Relax"], ["beach", "Beach"],
                            ]} onChange={value => { if (!isProcessing) setPreference(value); }} />
                        </div>
                        <div className="mb-3 space-y-1 [&_details]:text-[0.9625rem] [&_button[aria-pressed=true]]:bg-[#D9CCB3] [&_button[aria-pressed=true]]:font-semibold">
                            <p>Gender preference</p>
                            <TradeSelect label="Gender preference" value={audience} options={[
                                ["all", "All"], ["men", "Men"], ["women", "Women"],
                            ]} onChange={value => { if (!isProcessing) setAudience(value); }} />
                        </div>
                        {photoMode === "outfit" && (
                            <button type="button" disabled={isProcessing} onClick={() => setPhotoMode("upper")}
                                className="mx-auto mb-3 block rounded-md bg-[#E6DAC4] px-3 py-2 text-[0.9625rem] font-bold text-[#434237] underline">ONLY TRY A TOP</button>
                        )}
                        <p role="status" className="mb-3 text-[0.9625rem] font-bold text-[#434237]">
                            {loading ? "Finding Shop suggestions…" : error || (products.length ?
                                (photoMode === "outfit" ? "Select one top and one pair of trousers or shorts." : "Select one top.") :
                                "No matching Shop items.")}
                        </p>
                        <div className="grid grid-cols-2 gap-3">
                            {products.map(product => (
                                <button key={product.id} type="button" disabled={isProcessing}
                                    aria-pressed={selectedItems.includes(product)} onClick={() => handleProductClick(product)}
                                    className={`rounded-lg border p-2 text-right ${selectedItems.includes(product)
                                        ? "border-[#434237] bg-[#D9CCB3]" : "border-[#BFAF92] bg-[#fffaf1]"}`}>
                                    <img src={product.mainImg.url} alt="" className="aspect-square w-full rounded object-cover" />
                                    <span className="text-[0.9625rem]">{product.name}</span>
                                </button>
                            ))}
                        </div>
                    </>
                ) : <p className="text-[0.9625rem]">Upload or take a photo to see Shop suggestions.</p>}
            </div>
        </div>
            
        {/* Action Buttons */}
        <div className="mt-6 px-4 pb-8">
            {/* Section Title */}
            <div className="flex items-center justify-center gap-2 mb-4">
                <h3 className="text-[1.375rem] font-semibold text-[#434237]">3. Try It On</h3>
            </div>
            <div ref={actionButtonsRef} className="flex gap-4 justify-center">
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
                    disabled={isProcessing || loading || !selectedProduct || !userImageBlob || (photoMode === "outfit" && !selectedBottom)}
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
                        Try On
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
        </div>
            
        <dialog ref={historyDialog} aria-labelledby="try-on-history-title"
            className="m-auto w-[min(94vw,52rem)] overflow-visible rounded-2xl border border-[#BFAF92] bg-[#fffaf1] p-5 text-[#434237] shadow-xl backdrop:bg-[#434237]/40"
            onClose={() => setHistory([])}>
            <div className="mb-3 flex items-center justify-between gap-3">
                <h2 id="try-on-history-title" className="text-[1.2375rem] font-semibold">
                    {historyKind === "photos" ? "Photo history" : "Result history"}
                </h2>
                <button type="button" aria-label="Close history" onClick={() => historyDialog.current.close()}><IoClose /></button>
            </div>
            {!history.length && <p className="text-[0.9625rem]">No saved images on this browser yet.</p>}
            <div className="grid auto-rows-fr grid-cols-2 gap-3 sm:grid-cols-4">
                {history.slice(historyPage * historyPageSize, (historyPage + 1) * historyPageSize).map(item => (
                    <HistoryImage key={item.id} item={item} disabled={isProcessing} onDelete={async () => {
                        try {
                            const remaining = await deleteTryOnHistory(historyKind, item.id);
                            setHistory(remaining);
                            setHistoryPage(page => Math.min(page, Math.max(0, Math.ceil(remaining.length / historyPageSize) - 1)));
                            tryOnNotice("Image removed from history.");
                        } catch {
                            tryOnNotice("The image could not be deleted.");
                        }
                    }} onUse={() => {
                        if (historyKind === "photos") {
                            stopCamera();
                            setPhotoMode(item.photoMode);
                            setUserImageBlob(item.blob.slice());
                            handleImageUpload(item.blob);
                        } else {
                            // The row unloads when the dialog closes, so keep a separate preview.
                            const reader = new FileReader();
                            reader.onload = () => setProcessedImage(reader.result);
                            reader.readAsDataURL(item.blob);
                        }
                        historyDialog.current.close();
                        tryOnNotice(historyKind === "photos" ? "Photo reused." : "Saved result restored.");
                    }} />
                ))}
            </div>
            {historyPageCount > 1 && (
                <nav aria-label="History pages" className="mt-4 flex items-center justify-between gap-2 text-[0.9625rem]">
                    <button type="button" disabled={historyPage === 0} onClick={() => setHistoryPage(page => page - 1)}
                        className="rounded-md border border-[#BFAF92] px-3 py-1 disabled:opacity-40">Previous</button>
                    <span aria-live="polite">Page {historyPage + 1} / {historyPageCount}</span>
                    <button type="button" disabled={historyPage + 1 === historyPageCount} onClick={() => setHistoryPage(page => page + 1)}
                        className="rounded-md border border-[#BFAF92] px-3 py-1 disabled:opacity-40">Next</button>
                </nav>
            )}
        </dialog>
        <Footer/>
    </div>

);
};

export default FittingRoom;
