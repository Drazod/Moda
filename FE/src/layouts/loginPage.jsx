import React, { useState } from 'react';
import { Formik, Form, Field } from 'formik';
import axiosInstance from '../configs/axiosInstance';
import { useAuth } from '../context/AuthContext';
import { useNavigate, useLocation } from 'react-router-dom';
import Facebook from '../assets/login/Facebook.png';
import Instagram from '../assets/login/Instagram.png';
import YouTube from '../assets/login/YouTube.png';
import TikTok from '../assets/login/TikTok.png';
import ImageBG from '../assets/login/ImageBG.png';
import GroupImg from '../assets/login/GroupImage.png';

const isAdminUser = (profile) =>
  profile?.role === 'ADMIN' ||
  profile?.role === 'HOST' ||
  profile?.roles?.includes?.('ADMIN') ||
  profile?.roles?.includes?.('HOST');

export default function LogInPage() {
  const [submitError, setSubmitError] = useState(() => sessionStorage.getItem("moda_session_expired") ? "Your session has expired. Please sign in again." : null);
  const { login, user } = useAuth();

const navigate = useNavigate();
const location = useLocation();
const rawNext = new URLSearchParams(location.search).get("next") || "/";

// tiny sanitizer so ?next can't send off-site
const safeNext = rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "/";

const onSubmit = async (values, { setSubmitting }) => {
  setSubmitError(null);
  try {
    const payload = {
      email: values.email.trim().toLowerCase(),
      password: values.password,
    };

    // Use the route your API actually provides:
    // const { data } = await axiosInstance.post('/auth/signin', payload);
    const { data } = await axiosInstance.post('/auth/login', payload);

    const token = data?.token;
    let   profile = data?.user;

    if (!token) throw new Error('Login succeeded but no token was returned.');

    // If no user in response, fetch it with the fresh token
    if (!profile) {
      const me = await axiosInstance.get('/auth/me', {
        headers: { Authorization: `Bearer ${token}` },
      });
      profile = me?.data?.user ?? me?.data;
      if (!profile) throw new Error('Unable to fetch user profile after login.');
    }

    // Persist via your AuthContext (stores token in localStorage)
    login(profile, token);

    // Choose destination
    const dest = isAdminUser(profile) ? '/dash-board' : safeNext;
    console.log("Navigating to:", dest);
    navigate(dest, { replace: true });

  } catch (error) {
    if (error?.response?.data?.code === 'EMAIL_VERIFICATION_REQUIRED') {
      navigate('/verify-otp', {state: {email: values.email.trim().toLowerCase()}});
      return;
    }
    const message =
      error?.response?.data?.message ||
      error?.message ||
      'Login failed. Please check your credentials.';
    setSubmitError(message);
  } finally {
    setSubmitting?.(false);
  }
};



  return (
    <div className="bg-[#d6c8a1] flex justify-center items-center min-h-screen relative overflow-hidden">
      <div className="absolute top-0 left-0 h-full w-full bg-[#d6c8a1]">
        {/* Diagonal Lines */}
      <div className="diagonal-line-top"></div>
      <div className="diagonal-line-bottom"></div>
        <div className="flex justify-between items-center h-[65vh] mt-[17.5vh]">
          {/* Left Side (Social Media Logos) */}
          <div className="shrink-0 w-[17.68vh] h-full  flex flex-col items-center  ">
            {/* Middle — vertically centered icons */}
            <div className="flex-1 flex items-center">
              <div className="flex flex-col gap-14 items-center">
                <a href="#"><img src={Facebook} alt="Facebook" className="h-10" /></a>
                <a href="#"><img src={Instagram} alt="Instagram" className="h-10" /></a>
                <a href="#"><img src={YouTube} alt="YouTube" className="h-10" /></a>
                <a href="#"><img src={TikTok} alt="TikTok" className="h-10" /></a>
              </div>
            </div>

            {/* Bottom — sits above the edge */}
            <a href="/home" className="text-lg border-[1px] p-1 -mb-2 border-black hover:text-gray-500 font-bold text-[#5f5f5f] -rotate-45">Home</a>
          </div>


          {/* Right Side (Form) */}
          <div className="flex-1 h-full border-[1px] !border-black flex items-center gap-10 relative">
            {/* LEFT: Moda + illustration */}
            <div className="flex-none w-[20vh] sm:w-[40vh] md:w-[50vh] h-full
                            relative flex flex-col items-center justify-center
                            text-center ">
              <h1 className="absolute top-20 text-[clamp(33.6px,7.2vw,84px)] leading-none moda-wordmark text-black">
                Moda
              </h1>

              <img
                src={ImageBG}
                alt="Moda illustration"
                className="block absolute -bottom-3 w-full max-h-[80%] object-contain select-none pointer-events-none"
              />
            </div>

            {/* RIGHT SIDE */}
            <div className="relative flex-1 h-full grid place-items-center">

              {/* Photos behind the card */}
              <div className="pointer-events-none absolute inset-0 z-0 flex items-center justify-center">
                {/* left tall */}
                <img src={GroupImg} alt="" className="absolute top-2 object-cover" />
              
              </div>

              {/* Hanger pin + strings */}


              <div
                className="relative w-[min(44vw,385px)] z-20"   // cap width, responsive
                style={{ aspectRatio: '4 / 4.8' }}           // 5:4 ratio
              >
                {/* Card fills the 5:4 box */}
                <div className="absolute inset-0 auth-entry-card border-2 border-[#EEEAE3] rounded-md shadow-[0_10px_30px_rgba(0,0,0,.25)]">
                  {/* optional corner tabs */}
                  <span className="pointer-events-none absolute -top-2 left-8 w-4 h-4 rotate-45 border-t-2 border-l-2 border-[#EEEAE3]" />
                  <span className="pointer-events-none absolute -top-2 right-8 w-4 h-4 -rotate-45 border-t-2 border-r-2 border-[#EEEAE3]" />

                  {/* content area */}
                  <div className="h-full px-8 md:px-10 py-6 md:py-8 overflow-auto">
                    <div className="text-center">
                      <h2 className="text-[clamp(26.4px,4.4vw,37.4px)] moda-wordmark leading-tight">
                        Welcome back
                      </h2>
                      <p className="auth-entry-meta -mt-1">
                        don’t have an account ?{' '}
                        <a href="/register" className="font-bold underline underline-offset-4">Register</a>
                      </p>
                    </div>

                    {/* ✅ Formik form hooked to your onSubmit */}
                    <Formik
                      initialValues={{ email: "", password: "" }}
                      validate={(values) => {
                        const errors = {};
                        if (!values.email) errors.email = "Required";
                        if (!values.password) errors.password = "Required";
                        return errors;
                      }}
                      onSubmit={onSubmit}
                    >
                      {({ isSubmitting, errors, touched }) => (
                        <Form className="mt-6 md:mt-7 space-y-8 md:space-y-9">
                          <label className="block">
                            <span className="auth-entry-label tracking-wide">email</span>
                            <Field
                              name="email"
                              type="email"
                              autoComplete="email"
                              placeholder="you@example.com"
                              className="auth-entry-field auth-entry-field-roomy mt-2"
                            />
                            {touched.email && errors.email && (
                              <span className="auth-entry-error text-[0.825rem]">{errors.email}</span>
                            )}
                          </label>

                          <label className="block">
                            <span className="auth-entry-label tracking-wide">password</span>
                            <Field
                              name="password"
                              type="password"
                              autoComplete="current-password"
                              placeholder="••••••••"
                              className="auth-entry-field auth-entry-field-roomy mt-2"
                            />
                            {touched.password && errors.password && (
                              <span className="auth-entry-error text-[0.825rem]">{errors.password}</span>
                            )}
                          </label>

                          <div className="flex items-center justify-between gap-2 auth-entry-label">
                            <a href="/reset-password" className="opacity-90 hover:opacity-100">Forgot password</a>
                            <button
                              type="submit"
                              disabled={isSubmitting}
                              className="text-[clamp(19.8px,3.3vw,30.8px)] moda-wordmark disabled:opacity-60"
                            >
                              {isSubmitting ? "Signing in..." : "Sign In"}
                            </button>
                          </div>

                          {/* Show API error from onSubmit */}
                          {submitError && (
                            <div className="auth-entry-error auth-entry-label pt-2">{submitError}</div>
                          )}
                        </Form>
                      )}
                    </Formik>
                  </div>
                  {/* subtle outline */}
                  <div className="pointer-events-none absolute inset-0 rounded-md ring-1 ring-white/35" />
                </div>
              </div>
            </div>

          </div>
        </div>

        {/* Diagonal Line at Bottom */}
      
      </div>
    </div>
  );
}
