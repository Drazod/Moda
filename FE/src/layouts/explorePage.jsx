import { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import SideNav from '../components/SideNav';
import CartModal from './cart';
import { showCartNotice } from '../context/CartContext';
import axiosInstance from '../configs/axiosInstance';
import { useAuth } from '../context/AuthContext';
import toast from 'react-hot-toast';
import {
  IoHeartOutline,
  IoHeart,
  IoChatbubbleOutline,
  IoBookmarkOutline,
  IoBookmark,
  IoPaperPlaneOutline,
  IoClose,
  IoChevronBack,
  IoChevronForward,
  IoAddCircle,
  IoImageOutline,
  IoLocationOutline,
  IoCloudUploadOutline
} from 'react-icons/io5';

const ExplorePage = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [scope, setScope] = useState('friends');
  const [feedRevision, setFeedRevision] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [cartOpen, setCartOpen] = useState(false);
  const [selectedPost, setSelectedPost] = useState(null);
  const [currentImageIndex, setCurrentImageIndex] = useState(0);
  const [comment, setComment] = useState('');
  const [comments, setComments] = useState([]);
  const [showCreatePost, setShowCreatePost] = useState(false);
  const [newPost, setNewPost] = useState({
    caption: '',
    location: ''
  });
  const [uploadedImages, setUploadedImages] = useState([]);
  const [imageFiles, setImageFiles] = useState([]);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef();
  const observerRef = useRef();
  const lastPostRef = useRef();

  useEffect(() => {
    const refresh = () => {
      setPage(1);
      setFeedRevision(value => value + 1);
    };
    window.addEventListener('style-feed-refresh', refresh);
    return () => window.removeEventListener('style-feed-refresh', refresh);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void fetchPosts(controller.signal);
    return () => controller.abort();
  }, [page, scope, feedRevision]);

  useEffect(() => {
    // Intersection Observer for infinite scroll
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && hasMore && !loading) {
          setPage((prev) => prev + 1);
        }
      },
      { threshold: 0.5 }
    );

    if (lastPostRef.current) {
      observer.observe(lastPostRef.current);
    }

    observerRef.current = observer;

    return () => {
      if (observerRef.current) {
        observerRef.current.disconnect();
      }
    };
  }, [hasMore, loading]);

  const fetchPosts = async signal => {
    setLoading(true);
    try {
      const response = await axiosInstance.get('/posts/feed', {
        params: { page, limit: 20, scope }, signal
      });
      
      if (signal.aborted) return;
      const newPosts = response.data.posts || [];
      
      if (page === 1) {
        setPosts(newPosts);
      } else {
        setPosts((prev) => [...prev, ...newPosts]);
      }
      
      setHasMore(newPosts.length === 20);
    } catch (error) {
      if (signal.aborted) return;
      console.error('Error fetching posts:', error);
      toast.error('Failed to load posts');
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  };

  const fetchComments = async (postId) => {
    try {
      const response = await axiosInstance.get(`/posts/${postId}/comments`);
      setComments(response.data.comments || []);
    } catch (error) {
      console.error('Error fetching comments:', error);
    }
  };

  const handlePostClick = (post) => {
    // Normalize post data to have imageUrls array
    const normalizedPost = {
      ...post,
      imageUrls: post.images?.map(img => img.imageUrl) || post.imageUrls || [],
      likesCount: post._count?.likes ?? post.likesCount ?? 0,
      commentsCount: post._count?.comments ?? post.commentsCount ?? 0
    };
    setSelectedPost(normalizedPost);
    setCurrentImageIndex(0);
    fetchComments(post.id);
  };

  const closeModal = () => {
    setSelectedPost(null);
    setCurrentImageIndex(0);
    setComments([]);
    setComment('');
  };

  const handleLike = async (postId, e) => {
    e.stopPropagation();
    try {
      const post = posts.find(p => p.id === postId);
      const isLiked = post?.isLiked;

      if (isLiked) {
        await axiosInstance.delete(`/posts/${postId}/like`);
      } else {
        await axiosInstance.post(`/posts/${postId}/like`);
      }

      // Update local state
      setPosts(prev =>
        prev.map(p => {
          if (p.id === postId) {
            const currentLikes = p._count?.likes ?? p.likesCount ?? 0;
            return {
              ...p,
              isLiked: !isLiked,
              likesCount: isLiked ? currentLikes - 1 : currentLikes + 1,
              _count: p._count ? { ...p._count, likes: isLiked ? currentLikes - 1 : currentLikes + 1 } : undefined
            };
          }
          return p;
        })
      );

      if (selectedPost?.id === postId) {
        setSelectedPost(prev => ({
          ...prev,
          isLiked: !isLiked,
          likesCount: isLiked ? prev.likesCount - 1 : prev.likesCount + 1
        }));
      }
    } catch (error) {
      toast.error('Failed to update like');
    }
  };

  const handleComment = async (e) => {
    e.preventDefault();
    if (!comment.trim() || !selectedPost) return;

    try {
      const response = await axiosInstance.post(`/posts/${selectedPost.id}/comments`, {
        content: comment.trim()
      });

      const newComment = response.data.comment || response.data;
      setComments(prev => [...prev, newComment]);
      setComment('');
      
      // Update comment count
      setPosts(prev =>
        prev.map(p => {
          if (p.id === selectedPost.id) {
            const currentComments = p._count?.comments ?? p.commentsCount ?? 0;
            return {
              ...p,
              commentsCount: currentComments + 1,
              _count: p._count ? { ...p._count, comments: currentComments + 1 } : undefined
            };
          }
          return p;
        })
      );
      
      setSelectedPost(prev => ({
        ...prev,
        commentsCount: (prev.commentsCount || 0) + 1
      }));
    } catch (error) {
      toast.error('Failed to post comment');
    }
  };

  const nextImage = (e) => {
    e.stopPropagation();
    if (currentImageIndex < selectedPost.imageUrls.length - 1) {
      setCurrentImageIndex(prev => prev + 1);
    }
  };

  const prevImage = (e) => {
    e.stopPropagation();
    if (currentImageIndex > 0) {
      setCurrentImageIndex(prev => prev - 1);
    }
  };

  const formatTime = (dateString) => {
    const date = new Date(dateString);
    const now = new Date();
    const diff = Math.floor((now - date) / 1000);

    if (diff < 60) return `${diff}s`;
    if (diff < 3600) return `${Math.floor(diff / 60)}m`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h`;
    if (diff < 604800) return `${Math.floor(diff / 86400)}d`;
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  };

  const handleImageUpload = (e) => {
    const files = Array.from(e.target.files);
    if (files.length === 0) return;

    if (uploadedImages.length + files.length > 10) {
      e.target.value = '';
      showCartNotice({ name: 'Style Feed' }, 'Maximum 10 images allowed');
      return;
    }

    // Create preview URLs
    const newPreviews = files.map(file => URL.createObjectURL(file));
    setUploadedImages(prev => [...prev, ...newPreviews]);
    setImageFiles(prev => [...prev, ...files]);
    
    e.target.value = '';
    showCartNotice({ name: 'Style Feed' }, `${files.length} image${files.length > 1 ? 's' : ''} added`);
  };

  const removeImage = (index) => {
    // Revoke the object URL to free memory
    URL.revokeObjectURL(uploadedImages[index]);
    
    setUploadedImages(prev => prev.filter((_, i) => i !== index));
    setImageFiles(prev => prev.filter((_, i) => i !== index));
    showCartNotice({ name: 'Style Feed' }, 'Image removed');
  };

  const handleCreatePost = async (e) => {
    e.preventDefault();
    
    if (imageFiles.length === 0) {
      toast.error('Please upload at least one image');
      return;
    }

    setUploading(true);
    try {
      // Create FormData and append all fields
      const formData = new FormData();
      formData.append('caption', newPost.caption);
      if (newPost.location) {
        formData.append('location', newPost.location);
      }
      
      // Append all image files
      imageFiles.forEach((file) => {
        formData.append('images', file);
      });

      await axiosInstance.post('/posts', formData, {
        headers: {
          'Content-Type': 'multipart/form-data'
        }
      });

      setScope('mine');
      setPage(1);
      setFeedRevision(value => value + 1);
      
      // Clean up object URLs
      uploadedImages.forEach(url => URL.revokeObjectURL(url));
      
      // Reset form
      setNewPost({ caption: '', location: '' });
      setUploadedImages([]);
      setImageFiles([]);
      setShowCreatePost(false);
      
      showCartNotice({ name: 'Style Feed' }, 'Post created successfully');
    } catch (error) {
      console.error('Error creating post:', error);
      toast.error(error.response?.data?.message || 'Failed to create post');
    } finally {
      setUploading(false);
    }
  };

  const closeCreatePost = () => {
    // Clean up object URLs
    uploadedImages.forEach(url => URL.revokeObjectURL(url));
    
    setShowCreatePost(false);
    setNewPost({ caption: '', location: '' });
    setUploadedImages([]);
    setImageFiles([]);
  };

  const productLink = selectedPost?.caption?.match(/(?:^|\n)(\/product\?id=[1-9]\d*)$/)?.[1];
  const postCaption = productLink
    ? selectedPost.caption.slice(0, -productLink.length).trim()
    : selectedPost?.caption;

  return (
    <div className="flex h-screen bg-[#F5F1E8] font-Jsans text-[#434237]">
      <SideNav onCartOpen={() => setCartOpen(true)} />

      <div className="min-w-0 flex-1 overflow-y-auto p-2 sm:p-6">
        <div className="mx-auto max-w-6xl rounded-2xl border border-[#D9CCB3] bg-[#FAF5EA] p-3 sm:p-6">
          <h1 className="mb-5 text-2xl font-semibold">Style Feed</h1>

          <div className="mb-5 flex flex-wrap gap-2" aria-label="Feed source">
            {[['friends', 'Friends feed'], ['mine', 'My feed']].map(([value, label]) => (
              <button key={value} type="button" aria-pressed={scope === value}
                onClick={() => {
                  if (scope === value) return;
                  setPosts([]);
                  setLoading(true);
                  setPage(1);
                  setScope(value);
                }}
                className={`rounded-xl border border-[#d9ccb3] px-4 py-2 text-sm font-semibold ${scope === value ? 'bg-[#434237] text-white' : 'bg-[#fffaf1]'}`}>
                {label}
              </button>
            ))}
          </div>
          {/* Grid Layout */}
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-3 sm:gap-3">
            {posts.map((post, index) => {
              const isLastPost = index === posts.length - 1;
              
              return (
                <div
                  key={post.id}
                  ref={isLastPost ? lastPostRef : null}
                  onClick={() => handlePostClick(post)}
                  className="relative aspect-square overflow-hidden rounded-xl border border-[#D9CCB3] bg-[#F5F1E8] cursor-pointer group"
                >
                  <img
                    src={post.images?.[0]?.imageUrl || post.imageUrls?.[0]}
                    alt={post.caption || 'Post'}
                    className="w-full h-full object-cover"
                  />
                  
                  {/* Overlay on hover */}
                  <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-6">
                    <div className="flex items-center gap-2 text-white font-semibold">
                      <IoHeart className="text-2xl" />
                      <span>{post._count?.likes ?? post.likesCount ?? 0}</span>
                    </div>
                    <div className="flex items-center gap-2 text-white font-semibold">
                      <IoChatbubbleOutline className="text-2xl" />
                      <span>{post._count?.comments ?? post.commentsCount ?? 0}</span>
                    </div>
                  </div>

                  {/* Multiple images indicator */}
                  {(post.images?.length > 1 || post.imageUrls?.length > 1) && (
                    <div className="absolute top-3 right-3">
                      <div className="w-6 h-6 bg-black/60 rounded-full flex items-center justify-center">
                        <span className="text-white text-xs">📷</span>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {!loading && posts.length === 0 && <p className="py-12 text-center text-sm text-[#686050]">No posts yet</p>}

          {loading && (
            <div className="text-center py-8">
              <div className="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-[#BFAF92]"></div>
            </div>
          )}
        </div>
      </div>

      {/* Floating Action Button */}
      <button
        onClick={() => setShowCreatePost(true)}
        className="fixed bottom-5 right-5 w-12 h-12 bg-[#434237] hover:bg-[#5a594f] text-white rounded-full shadow-2xl flex items-center justify-center transition-all duration-300 hover:scale-110 z-40"
        title="Create Post" aria-label="Create Post"
      >
        <IoAddCircle className="text-4xl" />
      </button>

      {/* Create Post Modal */}
      {showCreatePost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#434237]/35 p-2 backdrop-blur-sm sm:p-4" onClick={closeCreatePost}>
          <div role="dialog" aria-modal="true" aria-labelledby="create-post-heading"
            className="flex max-h-[calc(var(--modattach-viewport)-2rem)] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#D9CCB3] bg-[#F5F1E8] shadow-xl"
            onClick={(e) => e.stopPropagation()}>
            {/* Header */}
            <div className="flex items-center justify-between p-4 border-b">
              <h2 id="create-post-heading" className="text-xl font-semibold">Create New Post</h2>
              <button onClick={closeCreatePost} aria-label="Close" className="p-2 hover:bg-gray-100 rounded-full">
                <IoClose className="text-2xl" />
              </button>
            </div>

            {/* Form */}
            <form onSubmit={handleCreatePost} className="flex min-h-0 flex-col">
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3 sm:p-6">
                {/* Image Upload Section */}
                <div className="space-y-3">
                  <label className="block text-sm font-semibold text-gray-700">
                    Images {uploadedImages.length > 0 && `(${uploadedImages.length}/10)`}
                  </label>
                  
                  {uploadedImages.length === 0 ? (
                    <div
                      onClick={() => fileInputRef.current?.click()}
                      className="border-2 border-dashed border-gray-300 rounded-xl p-4 sm:p-8 flex flex-col items-center justify-center cursor-pointer hover:border-[#BFAF92] hover:bg-gray-50 transition"
                    >
                      <IoCloudUploadOutline className="text-6xl text-gray-400 mb-3" />
                      <p className="text-gray-600 font-medium mb-1">Click to upload images</p>
                      <p className="text-sm text-gray-500">Maximum 10 images (JPG, PNG)</p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="grid grid-cols-3 gap-3">
                        {uploadedImages.map((img, index) => (
                          <div key={index} className="relative aspect-square group">
                            <img
                              src={img}
                              alt={`Upload ${index + 1}`}
                              className="w-full h-full object-cover rounded-lg"
                            />
                            <button
                              type="button"
                              onClick={() => removeImage(index)}
                              aria-label={`Remove image ${index + 1}`}
                              className="absolute top-1 right-1 flex h-7 w-7 items-center justify-center rounded-full bg-[#434237] text-white shadow ring-2 ring-[#F5F1E8] hover:bg-[#5a594f]"
                            >
                              <IoClose className="text-white text-lg" />
                            </button>
                          </div>
                        ))}
                      </div>
                      
                      {uploadedImages.length < 10 && (
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="w-full py-3 border-2 border-dashed border-gray-300 rounded-lg text-gray-600 hover:border-[#BFAF92] hover:bg-gray-50 transition flex items-center justify-center gap-2"
                        >
                          <IoImageOutline className="text-xl" />
                          <span>Add More Images</span>
                        </button>
                      )}
                    </div>
                  )}
                  
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={handleImageUpload}
                    className="hidden"
                  />
                </div>

                {/* Caption */}
                <div className="space-y-2">
                  <label className="block text-sm font-semibold text-gray-700">
                    Caption
                  </label>
                  <textarea
                    value={newPost.caption}
                    onChange={(e) => setNewPost(prev => ({ ...prev, caption: e.target.value }))}
                    placeholder="Write a caption..."
                    rows={4}
                    className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#BFAF92] resize-none"
                  />
                </div>

                {/* Location */}
                <div className="space-y-2">
                  <label className="block text-sm font-semibold text-gray-700">
                    Location (Optional)
                  </label>
                  <div className="relative">
                    <IoLocationOutline className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-xl" />
                    <input
                      type="text"
                      value={newPost.location}
                      onChange={(e) => setNewPost(prev => ({ ...prev, location: e.target.value }))}
                      placeholder="Add location"
                      className="w-full pl-10 pr-4 py-3 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#BFAF92]"
                    />
                  </div>
                </div>
              </div>

              {/* Footer */}
              <div className="flex shrink-0 gap-2 border-t border-[#D9CCB3] bg-[#EEE3CE] p-2 sm:p-4">
                <button
                  type="button"
                  onClick={closeCreatePost}
                  className="flex-1 px-2 py-3 sm:px-6 border border-gray-300 rounded-lg font-semibold hover:bg-gray-100 transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={uploading || uploadedImages.length === 0}
                  className="flex-1 px-2 py-3 sm:px-6 bg-[#434237] hover:bg-[#5a594f] text-white rounded-lg font-semibold disabled:opacity-50 disabled:cursor-not-allowed transition"
                >
                  {uploading ? 'Posting...' : 'Share Post'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Post Detail Modal */}
      {selectedPost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#29251e]/55 p-2 backdrop-blur-sm sm:p-4" onClick={closeModal}>
          <div role="dialog" aria-modal="true" aria-label="Post details"
            className="flex max-h-[calc(var(--modattach-viewport)-2rem)] max-w-full flex-col overflow-y-auto rounded-2xl border border-[#D9CCB3] bg-[#F5F1E8] shadow-2xl md:flex-row"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => { if (e.key === 'Escape') closeModal(); }}>
            {/* Left - Image */}
            <div className="relative flex shrink-0 items-center justify-center bg-[#E6DAC4]">
              <img
                src={selectedPost.imageUrls?.[currentImageIndex] || selectedPost.images?.[currentImageIndex]?.imageUrl}
                alt={selectedPost.caption || 'Post'}
                className="block h-auto w-auto max-h-[calc(var(--modattach-viewport)*.38)] max-w-full object-contain md:max-h-[calc(var(--modattach-viewport)*.72)] md:max-w-[min(45vw,30rem)]"
              />

              {/* Image Navigation */}
              {selectedPost.imageUrls?.length > 1 && (
                <>
                  {currentImageIndex > 0 && (
                    <button
                      onClick={prevImage}
                      className="absolute left-4 top-1/2 -translate-y-1/2 w-10 h-10 bg-white/90 rounded-full flex items-center justify-center hover:bg-white"
                    >
                      <IoChevronBack className="text-xl" />
                    </button>
                  )}
                  {currentImageIndex < selectedPost.imageUrls.length - 1 && (
                    <button
                      onClick={nextImage}
                      className="absolute right-4 top-1/2 -translate-y-1/2 w-10 h-10 bg-white/90 rounded-full flex items-center justify-center hover:bg-white"
                    >
                      <IoChevronForward className="text-xl" />
                    </button>
                  )}
                  
                  {/* Image Indicators */}
                  <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex gap-1">
                    {selectedPost.imageUrls.map((_, idx) => (
                      <div
                        key={idx}
                        className={`w-2 h-2 rounded-full ${
                          idx === currentImageIndex ? 'bg-white' : 'bg-white/50'
                        }`}
                      />
                    ))}
                  </div>
                </>
              )}
            </div>

            {/* Right - Details */}
            <div className="flex min-w-0 max-w-full flex-col bg-[#F5F1E8] text-[1.05rem] md:w-80">
              {/* Header */}
              <div className="p-4 border-b flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-gray-300 flex items-center justify-center">
                  {selectedPost.user?.avatar?.url ? (
                    <img
                      src={selectedPost.user.avatar.url}
                      alt={selectedPost.user.name}
                      className="w-full h-full rounded-full object-cover"
                    />
                  ) : (
                    <span className="font-semibold">{selectedPost.user?.name?.charAt(0).toUpperCase()}</span>
                  )}
                </div>
                <div className="min-w-0 flex-1 break-words">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                    <h3 className="font-semibold">{selectedPost.user?.name}</h3>
                    <time dateTime={selectedPost.createdAt} className="text-[0.9rem] text-gray-600">{formatTime(selectedPost.createdAt)}</time>
                    {selectedPost.location && <span className="text-[0.9rem] text-gray-600">· {selectedPost.location}</span>}
                  </div>
                </div>
                <button type="button" onClick={closeModal} aria-label="Close post"
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#434237] text-xl text-white shadow hover:bg-[#5a594f]">
                  <IoClose />
                </button>
              </div>

              {/* Caption & Comments */}
              <div className="max-h-48 flex-1 space-y-4 overflow-y-auto break-words p-4 md:max-h-64">
                {(postCaption || productLink) && (
                  <div>
                    {postCaption && <p className="whitespace-pre-wrap">{postCaption}</p>}
                    {productLink && <Link to={productLink} className="mt-1 block font-semibold underline">View product</Link>}
                  </div>
                )}

                <div className="border-t border-[#d9ccb3] pt-3 text-sm font-semibold">Comments</div>
                {/* Comments */}
                {comments.map((comment) => (
                  <div key={comment.id} className="flex gap-3">
                    <div className="w-8 h-8 rounded-full bg-gray-300 flex items-center justify-center flex-shrink-0">
                      {comment.user?.avatar?.url ? (
                        <img
                          src={comment.user.avatar.url}
                          alt={comment.user.name}
                          className="w-full h-full rounded-full object-cover"
                        />
                      ) : (
                        <span className="text-xs font-semibold">{comment.user?.name?.charAt(0).toUpperCase()}</span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <span className="font-semibold">{comment.user?.name}</span>
                        <time dateTime={comment.createdAt} className="text-[0.9rem] text-gray-600">{formatTime(comment.createdAt)}</time>
                      </div>
                      <p className="mt-1 whitespace-pre-wrap">{comment.content}</p>
                    </div>
                  </div>
                ))}
              </div>

              {/* Actions */}
              <div className="border-t">
                <div className="flex items-center justify-between p-3">
                  <div className="flex gap-4">
                    <button onClick={(e) => handleLike(selectedPost.id, e)}>
                      {selectedPost.isLiked ? (
                        <IoHeart className="text-2xl text-red-500" />
                      ) : (
                        <IoHeartOutline className="text-2xl" />
                      )}
                    </button>
                    <button>
                      <IoChatbubbleOutline className="text-2xl" />
                    </button>
                    <button>
                      <IoPaperPlaneOutline className="text-2xl" />
                    </button>
                  </div>
                  <button>
                    <IoBookmarkOutline className="text-2xl" />
                  </button>
                </div>

                <div className="px-3 pb-2">
                  <p className="font-semibold">{selectedPost.likesCount || 0} likes</p>
                </div>

                {/* Comment Input */}
                <form onSubmit={handleComment} className="border-t p-3 flex items-center gap-3">
                  <input
                    type="text"
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    placeholder="Add a comment..."
                    className="min-w-0 flex-1 bg-transparent outline-none"
                  />
                  <button type="submit" disabled={!comment.trim()}
                    className="rounded-lg bg-[#434237] px-3 py-2 font-semibold text-white hover:bg-[#5a594f] disabled:opacity-40">
                    Post
                  </button>
                </form>
              </div>
            </div>
          </div>
        </div>
      )}

      <CartModal open={cartOpen} onClose={() => setCartOpen(false)} />
    </div>
  );
};

export default ExplorePage;
