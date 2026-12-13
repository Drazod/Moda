import React, { useState } from "react";
import { useAuth } from '../context/AuthContext';
import { useNavigate } from 'react-router-dom';
import axiosInstance from '../configs/axiosInstance';
import { useLocation } from 'react-router-dom';

export default function OtpVerificationPage() {
  const [otp, setOtp] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [notice, setNotice] = useState('');
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const email = location.state?.email || "";

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setVerifying(true);
    try {
      const res = await axiosInstance.post('/auth/verify-otp', { otp, email });
      if ( res.data.user && res.data.token) {
            login(res.data.user, res.data.token);
            navigate(['ADMIN', 'HOST'].includes(res.data.user.role) ? '/dash-board' : '/', { replace: true });
            return;
      } else if (res.data && res.data.success) {
        setSubmitted(true); // fallback: show verified message if no token/user
      } else {
        setError(res.data?.message || "Invalid OTP. Please try again.");
      }
    } catch (err) {
      setError(err.response?.data?.message || "Invalid OTP. Please try again.");
    } finally { setVerifying(false); }
  };

  const resend = async () => {
    setSending(true); setError(''); setNotice('');
    try {
      const {data} = await axiosInstance.post('/auth/resend-otp', {email}, {timeout:35000});
      setNotice(data.message);
    } catch (err) { setError(err.response?.data?.message || 'Could not send a new code. Try again later.'); }
    finally { setSending(false); }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-[#bfaF92]">
      <div className="w-full max-w-md bg-[#f5f1e8] rounded-lg shadow p-8 text-center">
        <h1 className="text-[3.6rem] leading-none moda-wordmark mb-6">Moda</h1>
        <h2 className="text-2xl font-semibold mb-2">Verify your email</h2>
        <p className="mb-4 text-gray-700">
          Enter the verification code from your email to verify your account.<br />
          If you didn’t receive the code after 10 minutes, please check your spam folder or contact <a href="mailto:customer.help@goldleith.com" className="text-red-500 underline">customer.help@goldleith.com</a>
        </p>
        {location.state?.deliveryFailed && <p role="alert" className="mb-3 text-[#8a2929]">Your account is awaiting verification. Email delivery failed; use Resend verification code to retry.</p>}
        {!email && <p className="mb-3 text-red-800">Open this page from Sign In or Sign Up to verify your email.</p>}
        {notice && <p role="status" className="mb-3 text-green-800">{notice}</p>}
        {submitted ? (
          <div className="text-green-700 font-semibold py-4">Your account has been verified!</div>
        ) : (
          <form onSubmit={handleSubmit}>
            <input
              type="text"
              className="w-full mb-4 p-2 rounded bg-[#efe5d6] border text-center tracking-widest text-lg"
              placeholder="Enter OTP code"
              value={otp}
              onChange={e => setOtp(e.target.value)}
              required
              maxLength={6}
            />
            {error && <div className="text-red-600 mb-2">{error}</div>}
            <button
              type="submit"
              disabled={!email || verifying || sending}
              className="w-full py-2 rounded bg-[#434237] text-white font-semibold hover:bg-[#2f2e25]"
            >
              {verifying ? 'Verifying...' : 'Verify'}
            </button>
            <button type="button" disabled={!email || sending || verifying} onClick={resend}
              className="mt-4 underline text-[#434237] disabled:opacity-50">
              {sending ? 'Sending...' : 'Resend verification code'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
